import { getQueueToken } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { ListingsService } from '../src/listings/listings.service';
import { EMAIL_PROVIDER } from '../src/notifications/providers/email.provider';
import { PUSH_PROVIDER } from '../src/notifications/providers/push.provider';
import { MaintenanceScheduler } from '../src/queue/maintenance.processor';
import { MaintenanceService, SCHEDULES } from '../src/queue/maintenance.service';
import { MAINTENANCE_QUEUE } from '../src/queue/queues';
import { SettingsService } from '../src/settings/settings.service';
import { bearer, createTestApp, liveListing, resetState, seedCatalog, signup, sleep, TestCtx, until } from './helpers';

type User = Awaited<ReturnType<typeof signup>>;

const pushes: { tokens: string[]; title: string; body: string; data: Record<string, string> }[] = [];
const emails: { to: string; subject: string; html: string }[] = [];
let pushBehaviour: (tokens: string[]) => { invalidTokens: string[] } | Error = () => ({ invalidTokens: [] });
const fakePush = { send: async (tokens: string[], m: { title: string; body: string; data: Record<string, string> }) => {
  const r = pushBehaviour(tokens);
  if (r instanceof Error) throw r;
  pushes.push({ tokens, ...m });
  return r;
} };
const fakeEmail = { send: async (m: { to: string; subject: string; html: string }) => { emails.push(m); } };

const TOKEN_A = 'fcm-token-aaaaaaaaaaaaaaaa';
const TOKEN_B = 'fcm-token-bbbbbbbbbbbbbbbb';
const TOKEN_C = 'fcm-token-cccccccccccccccc';

describe('Notifications (e2e)', () => {
  let ctx: TestCtx;
  let cat: Awaited<ReturnType<typeof seedCatalog>>;
  let seller: User, buyer: User, admin: User;

  beforeAll(async () => {
    ctx = await createTestApp((b) => b.overrideProvider(PUSH_PROVIDER).useValue(fakePush).overrideProvider(EMAIL_PROVIDER).useValue(fakeEmail));
  });
  beforeEach(async () => {
    await resetState(ctx);
    ctx.app.get(SettingsService).invalidate();
    pushes.length = 0; emails.length = 0;
    pushBehaviour = () => ({ invalidTokens: [] });
    cat = await seedCatalog(ctx);
    seller = await signup(ctx, { name: 'Seller' });
    buyer = await signup(ctx, { name: 'Buyer' });
    admin = await signup(ctx, { role: 'ADMIN', name: 'Admin' });
  });
  afterAll(() => ctx.app.close());

  const setting = async (key: string, value: unknown) => {
    await ctx.prisma.platformSetting.upsert({ where: { key }, update: { value: value as any }, create: { key, value: value as any } });
    ctx.app.get(SettingsService).invalidate();
  };
  const listing = (body: object = {}, patch: Record<string, unknown> = {}) => liveListing(ctx, cat, seller, body, patch);
  const device = (who: User, token = TOKEN_A, extra: object = {}) => ctx.http().post('/api/v1/devices').set(bearer(who.token)).send({ token, platform: 'ANDROID', ...extra });
  const notes = (who: User, qs = '') => ctx.http().get(`/api/v1/notifications${qs}`).set(bearer(who.token));
  const rows = (userId: string, type?: string) => ctx.prisma.notification.findMany({ where: { userId, ...(type && { type: type as any }) }, orderBy: { createdAt: 'asc' } });
  const fav = (who: User, id: string) => ctx.http().post(`/api/v1/favorites/${id}`).set(bearer(who.token)).expect(200);
  const pending = async (title: string) => ctx.prisma.listing.update({ where: { id: (await listing({ title })).id }, data: { status: 'PENDING_REVIEW' } });
  const staff = (path: string, body: object = {}) => ctx.http().post(`/api/v1/admin/listings/${path}`).set(bearer(admin.token)).send(body);

  // ------------------------------------------------------------------ events -> notifications

  describe('what triggers notifications', () => {
    it('tells the seller when a listing is approved, rejected or removed', async () => {
      const a = await pending('Approved listing aaa');
      const r = await pending('Rejected listing bbb');
      const x = await listing({ title: 'Removed listing ccc' });
      await staff(`${a.id}/approve`).expect(200);
      await staff(`${r.id}/reject`, { reason: 'Blurry photos, please retake' }).expect(200);
      await staff(`${x.id}/remove`, { reason: 'Prohibited item' }).expect(200);

      expect(await until(async () => (await rows(seller.id)).length === 3)).toBe(true);
      const byType = Object.fromEntries((await rows(seller.id)).map((n) => [n.type, n]));
      expect(byType.LISTING_APPROVED).toMatchObject({ title: 'Listing approved', data: { listingId: a.id } });
      expect(byType.LISTING_APPROVED.body).toContain('Approved listing aaa');
      expect(byType.LISTING_REJECTED.body).toContain('Blurry photos');
      expect(byType.LISTING_REMOVED.body).toContain('Prohibited item');
      expect(await rows(buyer.id)).toHaveLength(0);
    });

    it('tells the seller when a listing expires (once)', async () => {
      const l = await listing({ title: 'About to expire' }, { expiresAt: new Date(Date.now() - 1000) });
      const svc = ctx.app.get(ListingsService);
      expect(await svc.expireDue()).toBe(1);
      expect(await svc.expireDue()).toBe(0);
      expect(await until(async () => (await rows(seller.id, 'LISTING_EXPIRED')).length === 1)).toBe(true);
      expect((await rows(seller.id, 'LISTING_EXPIRED'))[0].data).toMatchObject({ listingId: l.id });
      expect((await ctx.prisma.listing.findUniqueOrThrow({ where: { id: l.id } })).status).toBe('EXPIRED');
    });

    it('tells the seller someone saved their listing, without letting favorite loops spam them', async () => {
      const l = await listing();
      await fav(buyer, l.id);
      await ctx.http().delete(`/api/v1/favorites/${l.id}`).set(bearer(buyer.token)).expect(200);
      await fav(buyer, l.id);
      const other = await signup(ctx);
      await fav(other, l.id);
      expect(await until(async () => (await rows(seller.id, 'LISTING_FAVORITED')).length >= 2)).toBe(true);
      await sleep(200);
      expect(await rows(seller.id, 'LISTING_FAVORITED')).toHaveLength(2); // one per distinct user
    });

    it('tells everyone who saved a listing about price drops, but not about increases', async () => {
      const l = await listing({ title: 'Negotiable item', price: 1000 });
      const bystander = await signup(ctx);
      await fav(buyer, l.id);
      const patch = (price: number) => ctx.http().patch(`/api/v1/listings/${l.id}`).set(bearer(seller.token)).send({ price }).expect(200);
      await patch(1200);
      await patch(900);
      expect(await until(async () => (await rows(buyer.id, 'FAVORITE_PRICE_DROP')).length === 1)).toBe(true);
      await sleep(200);
      const [n] = await rows(buyer.id, 'FAVORITE_PRICE_DROP');
      expect(n.body).toContain('1,200');
      expect(n.body).toContain('900');
      expect(await rows(buyer.id, 'FAVORITE_PRICE_DROP')).toHaveLength(1);
      expect(await rows(bystander.id)).toHaveLength(0);
      expect(await rows(seller.id, 'FAVORITE_PRICE_DROP')).toHaveLength(0);
    });

    it('tells everyone who saved a listing when it sells', async () => {
      const l = await listing();
      await fav(buyer, l.id);
      await ctx.http().post(`/api/v1/listings/${l.id}/mark-sold`).set(bearer(seller.token)).expect(200);
      expect(await until(async () => (await rows(buyer.id, 'FAVORITE_SOLD')).length === 1)).toBe(true);
    });
  });

  // ------------------------------------------------------------------ notification centre

  describe('notification centre', () => {
    const make = async (n: number) => {
      for (let i = 1; i <= n; i++) {
        await ctx.prisma.notification.create({ data: { userId: buyer.id, type: 'SYSTEM', title: `N${i}`, body: `body ${i}`, createdAt: new Date(Date.now() + i * 1000) } });
      }
      return ctx.prisma.notification.findMany({ where: { userId: buyer.id }, orderBy: { createdAt: 'asc' } });
    };

    it('requires authentication', async () => {
      await ctx.http().get('/api/v1/notifications').expect(401);
      await ctx.http().get('/api/v1/devices').expect(401);
    });

    it('lists newest first with pagination and an unread filter', async () => {
      const all = await make(5);
      await ctx.prisma.notification.update({ where: { id: all[4].id }, data: { readAt: new Date() } });
      let res = await notes(buyer).expect(200);
      expect(res.body.data.map((n: any) => n.title)).toEqual(['N5', 'N4', 'N3', 'N2', 'N1']);
      expect(res.body.data[0]).toMatchObject({ read: true, type: 'SYSTEM' });
      expect(res.body.meta).toMatchObject({ total: 5 });
      res = await notes(buyer, '?limit=2&page=2').expect(200);
      expect(res.body.data.map((n: any) => n.title)).toEqual(['N3', 'N2']);
      res = await notes(buyer, '?unread=true').expect(200);
      expect(res.body.data).toHaveLength(4);
      await notes(buyer, '?unread=maybe').expect(400);
      expect((await notes(seller)).body.data).toHaveLength(0); // nobody else's
    });

    it('counts, marks read (idempotently), marks all, and deletes', async () => {
      const all = await make(4);
      const count = async () => (await ctx.http().get('/api/v1/notifications/unread-count').set(bearer(buyer.token))).body.data.unread;
      expect(await count()).toBe(4);
      const read = () => ctx.http().post(`/api/v1/notifications/${all[0].id}/read`).set(bearer(buyer.token));
      expect((await read().expect(200)).body.data.unread).toBe(3);
      expect((await read().expect(200)).body.data.unread).toBe(3);
      expect((await ctx.http().post('/api/v1/notifications/read-all').set(bearer(buyer.token)).expect(200)).body.data).toEqual({ marked: 3, unread: 0 });
      expect(await count()).toBe(0);
      await ctx.http().delete(`/api/v1/notifications/${all[1].id}`).set(bearer(buyer.token)).expect(200);
      await ctx.http().delete(`/api/v1/notifications/${all[1].id}`).set(bearer(buyer.token)).expect(404);
      expect((await notes(buyer)).body.meta.total).toBe(3);
    });

    it("never touches someone else's notifications", async () => {
      const [mine] = await make(1);
      await ctx.http().post(`/api/v1/notifications/${mine.id}/read`).set(bearer(seller.token)).expect(404);
      await ctx.http().delete(`/api/v1/notifications/${mine.id}`).set(bearer(seller.token)).expect(404);
      await ctx.http().post('/api/v1/notifications/read-all').set(bearer(seller.token)).expect(200);
      expect((await ctx.prisma.notification.findUniqueOrThrow({ where: { id: mine.id } })).readAt).toBeNull();
      await ctx.http().post('/api/v1/notifications/not-a-uuid/read').set(bearer(buyer.token)).expect(400);
    });
  });

  // ------------------------------------------------------------------ preferences

  describe('preferences', () => {
    it('has sensible defaults and validates updates', async () => {
      const res = await ctx.http().get('/api/v1/notifications/preferences').set(bearer(buyer.token)).expect(200);
      expect(res.body.data).toMatchObject({ push: true, email: true, mutedTypes: [] });
      expect(res.body.data.mutableTypes).toContain('NEW_MESSAGE');
      expect(res.body.data.mutableTypes).not.toContain('SYSTEM');
      const put = (b: object) => ctx.http().put('/api/v1/notifications/preferences').set(bearer(buyer.token)).send(b);
      await put({ mutedTypes: ['SYSTEM'] }).expect(400);
      await put({ mutedTypes: ['LISTING_REMOVED'] }).expect(400); // moderation notices cannot be muted
      await put({ mutedTypes: ['BOGUS'] }).expect(400);
      await put({ push: 'yes' }).expect(400);
      const ok = await put({ push: false, mutedTypes: ['FAVORITE_SOLD', 'FAVORITE_SOLD'] }).expect(200);
      expect(ok.body.data).toMatchObject({ push: false, email: true, mutedTypes: ['FAVORITE_SOLD'] });
    });

    it('a muted type creates nothing; push=false keeps the in-app row but sends no push', async () => {
      await device(seller);
      await ctx.http().put('/api/v1/notifications/preferences').set(bearer(seller.token)).send({ mutedTypes: ['LISTING_APPROVED'] }).expect(200);
      const a = await pending('Muted approval aaa');
      await staff(`${a.id}/approve`).expect(200);
      await sleep(400);
      expect(await rows(seller.id)).toHaveLength(0);
      expect(pushes).toHaveLength(0);

      await ctx.http().put('/api/v1/notifications/preferences').set(bearer(seller.token)).send({ mutedTypes: [], push: false }).expect(200);
      const r = await pending('Push disabled bbb');
      await staff(`${r.id}/reject`, { reason: 'Not allowed here' }).expect(200);
      expect(await until(async () => (await rows(seller.id)).length === 1)).toBe(true);
      await sleep(400);
      expect(pushes).toHaveLength(0);
    });
  });

  // ------------------------------------------------------------------ devices

  describe('devices', () => {
    it('registers idempotently, lists, and unregisters only your own', async () => {
      const first = await device(buyer, TOKEN_A, { deviceName: 'Pixel 8', appVersion: '1.2.3' }).expect(200);
      expect(first.body.data).toMatchObject({ platform: 'ANDROID', deviceName: 'Pixel 8' });
      await device(buyer, TOKEN_A).expect(200);
      expect(await ctx.prisma.deviceToken.count()).toBe(1);
      expect((await ctx.http().get('/api/v1/devices').set(bearer(buyer.token))).body.data).toHaveLength(1);

      const unreg = (who: User, token: string) => ctx.http().post('/api/v1/devices/unregister').set(bearer(who.token)).send({ token });
      expect((await unreg(seller, TOKEN_A).expect(200)).body.data.removed).toBe(0);
      expect((await unreg(buyer, TOKEN_A).expect(200)).body.data.removed).toBe(1);
      expect(await ctx.prisma.deviceToken.count()).toBe(0);
    });

    it('moves a token to the account that registers it last (shared phone, re-login)', async () => {
      await device(buyer, TOKEN_A).expect(200);
      await device(seller, TOKEN_A).expect(200);
      expect((await ctx.prisma.deviceToken.findUniqueOrThrow({ where: { token: TOKEN_A } })).userId).toBe(seller.id);
      expect((await ctx.http().get('/api/v1/devices').set(bearer(buyer.token))).body.data).toHaveLength(0);
    });

    it('keeps only the most recent devices per user', async () => {
      await setting('devices.maxPerUser', 2);
      await device(buyer, TOKEN_A).expect(200); await sleep(20);
      await device(buyer, TOKEN_B).expect(200); await sleep(20);
      await device(buyer, TOKEN_C).expect(200);
      const tokens = (await ctx.prisma.deviceToken.findMany({ where: { userId: buyer.id } })).map((d) => d.token).sort();
      expect(tokens).toEqual([TOKEN_B, TOKEN_C]);
    });

    it('validates input', async () => {
      await device(buyer, 'short').expect(400);
      await device(buyer, TOKEN_A, { platform: 'WINDOWS' }).expect(400);
      await device(buyer, TOKEN_A, { extra: 1 }).expect(400);
    });
  });

  // ------------------------------------------------------------------ delivery through the queue

  describe('push and email delivery', () => {
    const reject = async (title = 'Needs work aaa') => staff(`${(await pending(title)).id}/reject`, { reason: 'Please add more detail' }).expect(200);

    it('pushes to every device of the user', async () => {
      await device(seller, TOKEN_A); await device(seller, TOKEN_B); await device(buyer, TOKEN_C);
      await reject();
      expect(await until(() => pushes.length === 1)).toBe(true);
      expect(pushes[0].tokens.sort()).toEqual([TOKEN_A, TOKEN_B]);
      expect(pushes[0]).toMatchObject({ title: 'Listing rejected', data: { type: 'LISTING_REJECTED' } });
      expect(pushes[0].data.listingId).toBeDefined();
    });

    it('does nothing when the user has no device', async () => {
      await reject();
      await until(async () => (await rows(seller.id)).length === 1);
      await sleep(400);
      expect(pushes).toHaveLength(0);
    });

    it('deletes tokens the push service reports as dead', async () => {
      await device(seller, TOKEN_A); await device(seller, TOKEN_B);
      pushBehaviour = () => ({ invalidTokens: [TOKEN_A] });
      await reject();
      expect(await until(async () => (await ctx.prisma.deviceToken.count({ where: { userId: seller.id } })) === 1)).toBe(true);
      expect((await ctx.prisma.deviceToken.findFirstOrThrow({ where: { userId: seller.id } })).token).toBe(TOKEN_B);
    });

    it('retries after a provider failure instead of losing the notification', async () => {
      await device(seller, TOKEN_A);
      let calls = 0;
      pushBehaviour = () => (++calls === 1 ? new Error('FCM unavailable') : { invalidTokens: [] });
      await reject();
      expect(await until(() => pushes.length === 1, 9000)).toBe(true); // first retry after ~2 s back-off
      expect(calls).toBe(2);
    }, 20_000);

    it('emails only verified addresses, with escaped content', async () => {
      await reject('Unverified aaa');
      await until(async () => (await rows(seller.id)).length === 1);
      await sleep(400);
      expect(emails).toHaveLength(0);

      await ctx.prisma.user.update({ where: { id: seller.id }, data: { emailVerifiedAt: new Date() } });
      await staff(`${(await pending('Verified <b>bbb</b>')).id}/reject`, { reason: 'Contains <script>x</script> text' }).expect(200);
      expect(await until(() => emails.length === 1)).toBe(true);
      expect(emails[0]).toMatchObject({ to: expect.stringContaining('@example.com'), subject: 'Listing rejected' });
      expect(emails[0].html).not.toContain('<script>');
      expect(emails[0].html).toContain('&#60;script&#62;');
    });

    it('does not email types that are in-app/push only, or when email is switched off', async () => {
      await ctx.prisma.user.update({ where: { id: seller.id }, data: { emailVerifiedAt: new Date() } });
      await staff(`${(await pending('Approved by mod')).id}/approve`).expect(200); // LISTING_APPROVED: no email channel
      await ctx.http().put('/api/v1/notifications/preferences').set(bearer(seller.token)).send({ email: false }).expect(200);
      await reject('Rejected but email off');
      await until(async () => (await rows(seller.id)).length === 2);
      await sleep(400);
      expect(emails).toHaveLength(0);
    });

    it('pushes new chat messages to the recipient, one burst at a time', async () => {
      await device(seller, TOKEN_A);
      const l = await listing();
      const conv = (await ctx.http().post('/api/v1/conversations').set(bearer(buyer.token)).send({ listingId: l.id, body: 'Is it available?' }).expect(201)).body.data.conversation.id;
      await ctx.http().post(`/api/v1/conversations/${conv}/messages`).set(bearer(buyer.token)).send({ body: 'Hello??' }).expect(201);
      expect(await until(() => pushes.length === 1)).toBe(true);
      await sleep(400);
      expect(pushes).toHaveLength(1); // second message inside the 20 s window: no second push
      expect(pushes[0]).toMatchObject({ tokens: [TOKEN_A], title: 'Buyer', body: 'Is it available?', data: { type: 'NEW_MESSAGE', conversationId: conv } });
      expect(await rows(seller.id, 'NEW_MESSAGE')).toHaveLength(0); // chats have their own unread counters
    });
  });

  // ------------------------------------------------------------------ maintenance jobs

  describe('maintenance', () => {
    const svc = () => ctx.app.get(MaintenanceService);

    it('knows every scheduled job', async () => {
      for (const s of SCHEDULES) expect(typeof (await svc().run(s.name))).toBe('string');
      await expect(svc().run('nonsense')).rejects.toThrow('Unknown maintenance job');
    });

    it('purges dead sessions only', async () => {
      const day = 86_400_000;
      const mk = (expiresAt: Date, revokedAt: Date | null) => ctx.prisma.userSession.create({ data: { userId: buyer.id, refreshTokenHash: Math.random().toString(36), expiresAt, revokedAt } });
      const live = await mk(new Date(Date.now() + day), null);
      const recentlyExpired = await mk(new Date(Date.now() - day), null);
      const longExpired = await mk(new Date(Date.now() - 8 * day), null);
      const recentlyRevoked = await mk(new Date(Date.now() + day), new Date(Date.now() - 5 * day));
      const longRevoked = await mk(new Date(Date.now() + day), new Date(Date.now() - 31 * day));
      expect(await svc().purgeSessions()).toBe(2);
      const left = (await ctx.prisma.userSession.findMany({ where: { userId: buyer.id }, select: { id: true } })).map((s) => s.id);
      expect(left).toEqual(expect.arrayContaining([live.id, recentlyExpired.id, recentlyRevoked.id]));
      expect(left).not.toContain(longExpired.id);
      expect(left).not.toContain(longRevoked.id);
    });

    it('purges old notifications according to the retention setting', async () => {
      await setting('notifications.retentionDays', 30);
      const old = await ctx.prisma.notification.create({ data: { userId: buyer.id, type: 'SYSTEM', title: 'old', body: 'x', createdAt: new Date(Date.now() - 40 * 86_400_000) } });
      const fresh = await ctx.prisma.notification.create({ data: { userId: buyer.id, type: 'SYSTEM', title: 'fresh', body: 'x' } });
      expect(await svc().run('purge-notifications')).toBe('1 old notification(s) removed');
      expect(await ctx.prisma.notification.findUnique({ where: { id: old.id } })).toBeNull();
      expect(await ctx.prisma.notification.findUnique({ where: { id: fresh.id } })).not.toBeNull();
    });

    it('registers every repeatable job in BullMQ, idempotently', async () => {
      const queue = ctx.app.get<Queue>(getQueueToken(MAINTENANCE_QUEUE));
      const fakeConfig = { get: () => 'development' } as never;
      const scheduler = new MaintenanceScheduler(queue, fakeConfig);
      await scheduler.onModuleInit();
      await scheduler.onModuleInit();
      const names = (await queue.getJobSchedulers()).map((s) => s.key).sort();
      expect(names).toEqual(SCHEDULES.map((s) => s.name).sort());
      for (const n of names) await queue.removeJobScheduler(n); // keep the test run quiet
    });
  });
});
