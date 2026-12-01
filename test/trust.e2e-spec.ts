import { DomainEvents } from '../src/common/events/domain-events.service';
import { MaintenanceService } from '../src/queue/maintenance.service';
import { SettingsService } from '../src/settings/settings.service';
import { bearer, createTestApp, liveListing, resetState, seedCatalog, signup, TestCtx, until } from './helpers';

type User = Awaited<ReturnType<typeof signup>>;
const API = '/api/v1';

describe('Trust & safety (e2e)', () => {
  let ctx: TestCtx;
  let cat: Awaited<ReturnType<typeof seedCatalog>>;
  let seller: User, buyer: User, other: User, mod: User, admin: User;

  beforeAll(async () => { ctx = await createTestApp(); });
  beforeEach(async () => {
    await resetState(ctx);
    ctx.app.get(SettingsService).invalidate();
    cat = await seedCatalog(ctx);
    seller = await signup(ctx, { name: 'Seller' });
    buyer = await signup(ctx, { name: 'Buyer' });
    other = await signup(ctx, { name: 'Other' });
    mod = await signup(ctx, { role: 'MODERATOR', name: 'Mod' });
    admin = await signup(ctx, { role: 'ADMIN', name: 'Admin' });
  });
  afterAll(() => ctx.app.close());

  const req = (who: User) => ({
    get: (p: string) => ctx.http().get(API + p).set(bearer(who.token)),
    post: (p: string) => ctx.http().post(API + p).set(bearer(who.token)),
    put: (p: string) => ctx.http().put(API + p).set(bearer(who.token)),
    patch: (p: string) => ctx.http().patch(API + p).set(bearer(who.token)),
    del: (p: string) => ctx.http().delete(API + p).set(bearer(who.token)),
  });
  const listing = (body: object = {}, patch: Record<string, unknown> = {}) => liveListing(ctx, cat, seller, body, patch);
  const chat = async (listingId: string, who = buyer) =>
    (await req(who).post('/conversations').send({ listingId, body: 'Is it available?' }).expect(201)).body.data.conversation.id as string;
  const report = (who: User, targetType: string, targetId: string, reason = 'SPAM', extra: object = {}) =>
    req(who).post('/reports').send({ targetType, targetId, reason, ...extra });
  const setting = async (key: string, value: unknown) => {
    await ctx.prisma.platformSetting.upsert({ where: { key }, update: { value: value as any }, create: { key, value: value as any } });
    ctx.app.get(SettingsService).invalidate();
  };

  // ============================================================== blocking
  describe('user blocking', () => {
    it('blocks and unblocks idempotently, and lists blocked users', async () => {
      await req(buyer).post(`/users/${seller.id}/block`).expect(200);
      await req(buyer).post(`/users/${seller.id}/block`).expect(200);
      const list = await req(buyer).get('/users/me/blocks').expect(200);
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0]).toMatchObject({ id: seller.id, fullName: 'Seller' });
      expect(list.body.data[0].email).toBeUndefined();
      await req(buyer).del(`/users/${seller.id}/block`).expect(200);
      await req(buyer).del(`/users/${seller.id}/block`).expect(200);
      expect((await req(buyer).get('/users/me/blocks')).body.data).toHaveLength(0);
    });

    it('rejects blocking yourself or an unknown user', async () => {
      await req(buyer).post(`/users/${buyer.id}/block`).expect(400);
      await req(buyer).post('/users/00000000-0000-4000-8000-000000000000/block').expect(404);
      await req(buyer).post('/users/not-a-uuid/block').expect(400);
    });

    it('stops a blocked buyer from starting a chat with the blocker (seller)', async () => {
      const l = await listing();
      await req(seller).post(`/users/${buyer.id}/block`).expect(200);
      const res = await req(buyer).post('/conversations').send({ listingId: l.id, body: 'hello' }).expect(403);
      expect(res.body.error.code).toBe('USER_BLOCKED');
      expect(await ctx.prisma.conversation.count()).toBe(0);
    });

    it('works in both directions and gives the same neutral answer', async () => {
      const l = await listing();
      await req(buyer).post(`/users/${seller.id}/block`).expect(200);
      const res = await req(buyer).post('/conversations').send({ listingId: l.id, body: 'hello' }).expect(403);
      expect(res.body.error.code).toBe('USER_BLOCKED');
      expect(res.body.message).toBe('You cannot message this user');
    });

    it('stops messages in an existing chat in both directions, and resumes after unblocking', async () => {
      const l = await listing();
      const conv = await chat(l.id);
      await req(seller).post(`/users/${buyer.id}/block`).expect(200);
      await req(buyer).post(`/conversations/${conv}/messages`).send({ body: 'ping' }).expect(403);
      await req(seller).post(`/conversations/${conv}/messages`).send({ body: 'pong' }).expect(403);
      await req(seller).del(`/users/${buyer.id}/block`).expect(200);
      await req(buyer).post(`/conversations/${conv}/messages`).send({ body: 'ping' }).expect(201);
    });

    it('does not affect other users', async () => {
      const l = await listing();
      await req(seller).post(`/users/${buyer.id}/block`).expect(200);
      await req(other).post('/conversations').send({ listingId: l.id, body: 'hello' }).expect(201);
    });
  });

  // ============================================================== reports
  describe('reporting', () => {
    it('reports a listing, freezes evidence and shows the reporter only a safe view', async () => {
      const l = await listing();
      const res = await report(buyer, 'LISTING', l.id, 'SCAM', { details: 'Asks for advance payment' }).expect(201);
      expect(res.body.data).toMatchObject({ targetType: 'LISTING', targetId: l.id, reason: 'SCAM', status: 'OPEN' });
      expect(res.body.data.snapshot).toBeUndefined();
      const row = await ctx.prisma.report.findFirstOrThrow();
      expect(row.targetUserId).toBe(seller.id);
      expect(row.snapshot).toMatchObject({ title: l.title, status: 'ACTIVE' });
      // the snapshot survives later edits
      await ctx.prisma.listing.update({ where: { id: l.id }, data: { title: 'Totally different title' } });
      expect((await ctx.prisma.report.findFirstOrThrow()).snapshot).toMatchObject({ title: l.title });
      const mine = await req(buyer).get('/reports/mine').expect(200);
      expect(mine.body.data).toHaveLength(1);
      expect((await req(other).get('/reports/mine')).body.data).toHaveLength(0);
    });

    it('rejects reporting yourself, your own listing, unknown or non-public targets', async () => {
      const l = await listing();
      await report(seller, 'LISTING', l.id).expect(400);
      await report(buyer, 'USER', buyer.id).expect(400);
      await report(buyer, 'USER', '00000000-0000-4000-8000-000000000000').expect(404);
      const draft = await ctx.prisma.listing.update({ where: { id: l.id }, data: { status: 'DRAFT' } });
      await report(buyer, 'LISTING', draft.id).expect(404);
      await report(buyer, 'LISTING', l.id, 'NOT_A_REASON').expect(400);
      await report(buyer, 'BANANA', l.id).expect(400);
    });

    it('allows one unresolved report per target, and a new one after it is closed', async () => {
      const l = await listing();
      await report(buyer, 'LISTING', l.id).expect(201);
      const dup = await report(buyer, 'LISTING', l.id, 'SCAM').expect(409);
      expect(dup.body.error.code).toBe('CONFLICT');
      await report(other, 'LISTING', l.id).expect(201); // another reporter is fine
      const id = (await ctx.prisma.report.findFirstOrThrow({ where: { reporterId: buyer.id } })).id;
      await req(mod).post(`/admin/reports/${id}/resolve`).send({ action: 'NO_ACTION', resolution: 'Looks fine to me' }).expect(200);
      await report(buyer, 'LISTING', l.id).expect(201);
    });

    it('rate limits reports per day', async () => {
      await setting('reports.maxPerDay', 2);
      const l = await listing();
      await report(buyer, 'LISTING', l.id).expect(201);
      await report(buyer, 'USER', seller.id).expect(201);
      const res = await report(buyer, 'USER', other.id).expect(429);
      expect(res.body.error.code).toBe('RATE_LIMITED');
    });

    it('reports a conversation only for participants, with the last messages as evidence', async () => {
      await setting('reports.chatSnapshotMessages', 3);
      const l = await listing();
      const conv = await chat(l.id);
      for (const t of ['one', 'two', 'three']) await req(seller).post(`/conversations/${conv}/messages`).send({ body: t }).expect(201);
      await report(other, 'CONVERSATION', conv).expect(404);
      await report(buyer, 'CONVERSATION', conv, 'HARASSMENT').expect(201);
      const row = await ctx.prisma.report.findFirstOrThrow();
      expect(row.targetUserId).toBe(seller.id);
      const msgs = (row.snapshot as any).messages as { body: string }[];
      expect(msgs.map((m) => m.body)).toEqual(['one', 'two', 'three']);
    });

    it('reports a review (not your own)', async () => {
      const l = await listing();
      await chat(l.id);
      const rev = (await req(buyer).post('/reviews').send({ listingId: l.id, rating: 1, comment: 'terrible' }).expect(201)).body.data;
      await report(buyer, 'REVIEW', rev.id).expect(400);
      await report(seller, 'REVIEW', rev.id, 'HARASSMENT').expect(201);
      expect((await ctx.prisma.report.findFirstOrThrow()).targetUserId).toBe(buyer.id);
    });

    it('requires authentication', async () => {
      await ctx.http().post(`${API}/reports`).send({}).expect(401);
    });
  });

  // ============================================================== moderator workflow
  describe('report moderation', () => {
    const open = async () => {
      const l = await listing();
      const r = (await report(buyer, 'LISTING', l.id, 'PROHIBITED_ITEM').expect(201)).body.data;
      return { l, id: r.id as string };
    };

    it('is staff only', async () => {
      const { id } = await open();
      await req(buyer).get('/admin/reports').expect(403);
      await req(buyer).post(`/admin/reports/${id}/resolve`).send({ action: 'NO_ACTION', resolution: 'nope nope' }).expect(403);
      await req(mod).get('/admin/reports').expect(200);
    });

    it('lists the queue (oldest first), filters it and shows details with evidence and notes', async () => {
      const a = await open();
      const l2 = await listing({ title: 'Second listing title here' });
      await report(other, 'LISTING', l2.id).expect(201);
      const list = (await req(mod).get('/admin/reports?status=OPEN').expect(200)).body;
      expect(list.data.map((r: any) => r.targetId)).toEqual([a.l.id, l2.id]);
      expect(list.data[0]).toMatchObject({ reporter: { id: buyer.id }, targetUser: { id: seller.id } });
      expect((await req(mod).get(`/admin/reports?targetUserId=${seller.id}&reason=PROHIBITED_ITEM`)).body.data).toHaveLength(1);
      await req(mod).post('/admin/notes').send({ targetType: 'REPORT', targetId: a.id, body: 'Checked photos, looks like a weapon' }).expect(201);
      const detail = (await req(mod).get(`/admin/reports/${a.id}`).expect(200)).body.data;
      expect(detail.snapshot).toMatchObject({ title: a.l.title });
      expect(detail.notes).toHaveLength(1);
      expect(detail.notes[0]).toMatchObject({ body: 'Checked photos, looks like a weapon', authorName: 'Mod' });
      expect(detail.otherReportsAboutTarget).toBe(0);
      const stats = (await req(mod).get('/admin/reports/stats').expect(200)).body.data;
      expect(stats.byStatus.OPEN).toBe(2);
      expect(stats.openByType.LISTING).toBe(2);
    });

    it('assigns a report; a second moderator cannot steal it', async () => {
      const { id } = await open();
      const mod2 = await signup(ctx, { role: 'MODERATOR', name: 'Mod2' });
      const res = await req(mod).post(`/admin/reports/${id}/assign`).expect(200);
      expect(res.body.data).toMatchObject({ status: 'IN_REVIEW', assigneeId: mod.id });
      await req(mod2).post(`/admin/reports/${id}/assign`).expect(409);
      await req(mod2).post(`/admin/reports/${id}/resolve`).send({ action: 'NO_ACTION', resolution: 'not mine' }).expect(409);
      await req(admin).post(`/admin/reports/${id}/assign`).expect(200); // an admin outranks the holder
    });

    it('removes the listing, notifies the seller and the reporter, and audits it', async () => {
      const { l, id } = await open();
      const res = await req(mod).post(`/admin/reports/${id}/resolve`).send({ action: 'REMOVE_LISTING', resolution: 'Prohibited item' }).expect(200);
      expect(res.body.data).toMatchObject({ status: 'RESOLVED', resolution: 'Prohibited item', resolvedById: mod.id });
      expect(res.body.data.actions.map((a: any) => a.type)).toEqual(['REMOVE_LISTING']);
      expect((await ctx.prisma.listing.findUniqueOrThrow({ where: { id: l.id } })).status).toBe('REMOVED');
      expect(await until(async () => (await ctx.prisma.notification.count({ where: { userId: seller.id, type: 'LISTING_REMOVED' } })) === 1)).toBe(true);
      expect(await until(async () => (await ctx.prisma.notification.count({ where: { userId: buyer.id, type: 'SYSTEM' } })) === 1)).toBe(true);
      const audit = await ctx.prisma.adminAuditLog.findMany({ where: { actorId: mod.id }, orderBy: { createdAt: 'asc' } });
      expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['listing.remove', 'moderation.remove_listing', 'report.resolved']));
    });

    it('dismisses with NO_ACTION and never closes a report twice', async () => {
      const { id } = await open();
      const res = await req(mod).post(`/admin/reports/${id}/resolve`).send({ action: 'NO_ACTION', resolution: 'No violation found' }).expect(200);
      expect(res.body.data.status).toBe('DISMISSED');
      await req(mod).post(`/admin/reports/${id}/resolve`).send({ action: 'NO_ACTION', resolution: 'again please' }).expect(409);
      await req(mod).post(`/admin/reports/${id}/assign`).expect(409);
    });

    it('refuses actions that do not fit the report and leaves it open', async () => {
      const { id } = await open();
      await req(mod).post(`/admin/reports/${id}/resolve`).send({ action: 'HIDE_REVIEW', resolution: 'wrong kind' }).expect(400);
      await req(mod).post(`/admin/reports/${id}/resolve`).send({ action: 'BAN_USER', resolution: 'moderators cannot ban' }).expect(403);
      await req(mod).post(`/admin/reports/${id}/resolve`).send({ action: 'EXPLODE', resolution: 'not an action' }).expect(400);
      await req(mod).post(`/admin/reports/${id}/resolve`).send({ action: 'NO_ACTION', resolution: 'abc' }).expect(400); // too short
      expect((await ctx.prisma.report.findUniqueOrThrow({ where: { id } })).status).toBe('OPEN');
    });

    it('warns, suspends and bans the reported user from a report', async () => {
      const { id } = await open();
      await req(mod).post(`/admin/reports/${id}/resolve`).send({ action: 'WARN_USER', resolution: 'Do not list weapons' }).expect(200);
      expect(await until(async () => (await ctx.prisma.notification.count({ where: { userId: seller.id, type: 'SYSTEM' } })) === 1)).toBe(true);

      const l2 = await listing({ title: 'Another bad listing here' });
      const r2 = (await report(buyer, 'LISTING', l2.id).expect(201)).body.data.id;
      await req(mod).post(`/admin/reports/${r2}/resolve`).send({ action: 'SUSPEND_USER', resolution: 'Repeated violations', suspendDays: 7 }).expect(200);
      const s = await ctx.prisma.user.findUniqueOrThrow({ where: { id: seller.id } });
      expect(s.status).toBe('SUSPENDED');
      expect(s.suspendedUntil!.getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);

      const l3 = await listing({ title: 'Yet another bad listing' });
      const r3 = (await report(buyer, 'LISTING', l3.id).expect(201)).body.data.id;
      await req(admin).post(`/admin/reports/${r3}/resolve`).send({ action: 'BAN_USER', resolution: 'Scam confirmed' }).expect(200);
      expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id: seller.id } })).status).toBe('BANNED');
      const history = (await req(mod).get(`/admin/users/${seller.id}/moderation-history`).expect(200)).body.data;
      expect(history.actions.map((a: any) => a.type).sort()).toEqual(['BAN', 'SUSPEND', 'WARN']);
      expect(history.reportsAgainst).toMatchObject({ RESOLVED: 3 });
    });

    it('hides a reported review', async () => {
      const l = await listing();
      await chat(l.id);
      const rev = (await req(buyer).post('/reviews').send({ listingId: l.id, rating: 1, comment: 'rude words' }).expect(201)).body.data;
      const rid = (await report(seller, 'REVIEW', rev.id, 'HARASSMENT').expect(201)).body.data.id;
      await req(mod).post(`/admin/reports/${rid}/resolve`).send({ action: 'HIDE_REVIEW', resolution: 'Abusive language' }).expect(200);
      expect((await ctx.prisma.review.findUniqueOrThrow({ where: { id: rev.id } })).status).toBe('HIDDEN');
      expect((await ctx.http().get(`${API}/users/${seller.id}/reviews`).expect(200)).body.data).toHaveLength(0);
    });
  });

  // ============================================================== user enforcement
  describe('moderation actions', () => {
    it('suspends: user can log in but cannot chat or publish; restore lifts it', async () => {
      const l = await listing();
      await req(mod).post(`/admin/users/${buyer.id}/suspend`).send({ reason: 'Spamming sellers' }).expect(200);
      expect((await req(buyer).get('/users/me').expect(200)).body.data.status).toBe('SUSPENDED');
      const res = await req(buyer).post('/conversations').send({ listingId: l.id, body: 'hello' }).expect(403);
      expect(res.body.error.code).toBe('ACCOUNT_RESTRICTED');
      await req(mod).post(`/admin/users/${buyer.id}/restore`).send({ reason: 'ok' }).expect(403); // restore is admin only
      await req(admin).post(`/admin/users/${buyer.id}/restore`).send({ reason: 'Appeal accepted' }).expect(200);
      await req(buyer).post('/conversations').send({ listingId: l.id, body: 'hello' }).expect(201);
    });

    it('ban signs the user out everywhere immediately', async () => {
      await req(admin).post(`/admin/users/${buyer.id}/ban`).send({ reason: 'Fraud ring' }).expect(200);
      expect((await ctx.prisma.userSession.count({ where: { userId: buyer.id, revokedAt: null } }))).toBe(0);
      await req(buyer).get('/users/me').expect(401);
      await ctx.http().post(`${API}/auth/login`).send({ identifier: buyer.email, password: buyer.password }).expect(403);
      await req(admin).post(`/admin/users/${buyer.id}/ban`).send({ reason: 'Again, please' }).expect(409);
    });

    it('enforces the role hierarchy and forbids self-action', async () => {
      await req(mod).post(`/admin/users/${mod.id}/warn`).send({ reason: 'self harm?' }).expect(403);
      await req(mod).post(`/admin/users/${admin.id}/suspend`).send({ reason: 'coup attempt' }).expect(403);
      const mod2 = await signup(ctx, { role: 'MODERATOR' });
      await req(mod).post(`/admin/users/${mod2.id}/warn`).send({ reason: 'peers are equal' }).expect(403);
      await req(admin).post(`/admin/users/${mod2.id}/warn`).send({ reason: 'admins outrank mods' }).expect(200);
      await req(buyer).post(`/admin/users/${seller.id}/warn`).send({ reason: 'not staff at all' }).expect(403);
    });

    it('validates input', async () => {
      await req(mod).post(`/admin/users/${buyer.id}/warn`).send({ reason: 'x' }).expect(400);
      await req(mod).post(`/admin/users/${buyer.id}/suspend`).send({ reason: 'long enough', days: 0 }).expect(400);
      await req(mod).post(`/admin/users/${buyer.id}/suspend`).send({ reason: 'long enough', days: 400 }).expect(400);
      await req(mod).post('/admin/users/00000000-0000-4000-8000-000000000000/warn').send({ reason: 'ghost user' }).expect(404);
      await req(admin).post(`/admin/users/${buyer.id}/restore`).send({ reason: 'not suspended' }).expect(409);
    });

    it('ends timed suspensions in the maintenance job, but not open-ended or already-lifted ones', async () => {
      const u2 = await signup(ctx), u3 = await signup(ctx);
      await req(mod).post(`/admin/users/${buyer.id}/suspend`).send({ reason: 'one day', days: 1 }).expect(200);
      await req(mod).post(`/admin/users/${u2.id}/suspend`).send({ reason: 'until further notice' }).expect(200);
      await req(mod).post(`/admin/users/${u3.id}/suspend`).send({ reason: 'one day too', days: 1 }).expect(200);
      await req(admin).post(`/admin/users/${u3.id}/ban`).send({ reason: 'escalated' }).expect(200);
      await ctx.prisma.user.updateMany({ where: { id: { in: [buyer.id, u2.id, u3.id] } }, data: { suspendedUntil: new Date(Date.now() - 1000) } });
      await ctx.prisma.user.update({ where: { id: u2.id }, data: { suspendedUntil: null } });
      const out = await ctx.app.get(MaintenanceService).run('restore-suspensions');
      expect(out).toBe('1 suspension(s) ended');
      const status = async (id: string) => (await ctx.prisma.user.findUniqueOrThrow({ where: { id } })).status;
      expect(await status(buyer.id)).toBe('ACTIVE');
      expect(await status(u2.id)).toBe('SUSPENDED');
      expect(await status(u3.id)).toBe('BANNED');
    });

    it('keeps staff notes private and validates their targets', async () => {
      await req(buyer).post('/admin/notes').send({ targetType: 'USER', targetId: seller.id, body: 'x' }).expect(403);
      await req(mod).post('/admin/notes').send({ targetType: 'USER', targetId: seller.id, body: 'Called the seller, seems legit' }).expect(201);
      await req(mod).post('/admin/notes').send({ targetType: 'USER', targetId: '00000000-0000-4000-8000-000000000000', body: 'ghost' }).expect(404);
      await req(mod).post('/admin/notes').send({ targetType: 'USER', targetId: seller.id, body: '' }).expect(400);
      expect((await req(mod).get(`/admin/notes?targetType=USER&targetId=${seller.id}`).expect(200)).body.data).toHaveLength(1);
      const h = (await req(mod).get(`/admin/users/${seller.id}/moderation-history`)).body.data;
      expect(h.notes).toHaveLength(1);
      expect(h.user.passwordHash).toBeUndefined();
    });
  });

  // ============================================================== reviews
  describe('reviews', () => {
    const review = (who: User, listingId: string, rating = 5, extra: object = {}) => req(who).post('/reviews').send({ listingId, rating, ...extra });

    it('needs contact with the seller first', async () => {
      const l = await listing();
      const res = await review(buyer, l.id).expect(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      await chat(l.id);
      await review(buyer, l.id, 4, { comment: 'Fast replies' }).expect(201);
    });

    it('marks a review verified when the seller named the buyer at mark-sold', async () => {
      const l = await listing();
      await chat(l.id); await chat(l.id, other);
      await req(seller).post(`/listings/${l.id}/mark-sold`).send({ buyerId: buyer.id }).expect(200);
      const v = (await review(buyer, l.id, 5, { comment: 'Great deal' }).expect(201)).body.data;
      const u = (await review(other, l.id, 2, { comment: 'Was already gone' }).expect(201)).body.data;
      expect(v.verified).toBe(true);
      expect(u.verified).toBe(false);
      const rating = (await ctx.http().get(`${API}/users/${seller.id}/rating`).expect(200)).body.data;
      expect(rating).toMatchObject({ average: 3.5, count: 2, verifiedCount: 1, verifiedAverage: 5, distribution: { '2': 1, '5': 1, '1': 0 } });
      const onlyVerified = (await ctx.http().get(`${API}/users/${seller.id}/reviews?verified=true`).expect(200)).body.data;
      expect(onlyVerified.map((r: any) => r.id)).toEqual([v.id]);
      // the public profile now carries the summary
      expect((await ctx.http().get(`${API}/users/${seller.id}`)).body.data.rating).toMatchObject({ average: 3.5, count: 2 });
    });

    it('only accepts a buyer who actually chatted when marking sold', async () => {
      const l = await listing();
      await req(seller).post(`/listings/${l.id}/mark-sold`).send({ buyerId: other.id }).expect(400);
      await req(seller).post(`/listings/${l.id}/mark-sold`).send({ buyerId: 'nope' }).expect(400);
      await req(seller).post(`/listings/${l.id}/mark-sold`).expect(200); // no buyer named is still fine
      expect((await ctx.prisma.listing.findUniqueOrThrow({ where: { id: l.id } })).soldToId).toBeNull();
    });

    it('rejects own, duplicate, invalid and restricted reviews', async () => {
      const l = await listing();
      await chat(l.id);
      await review(seller, l.id).expect(400);
      await review(buyer, l.id, 6).expect(400);
      await review(buyer, l.id, 0).expect(400);
      await review(buyer, l.id, 3.5).expect(400);
      await review(buyer, '00000000-0000-4000-8000-000000000000').expect(404);
      await review(buyer, l.id, 5).expect(201);
      expect((await review(buyer, l.id, 1).expect(409)).body.error.code).toBe('CONFLICT');
      await req(mod).post(`/admin/users/${other.id}/suspend`).send({ reason: 'for the test' });
      await chat(l.id, other).catch(() => undefined);
      await review(other, l.id).expect(403);
    });

    it('does not allow reviews between blocked users', async () => {
      const l = await listing();
      await chat(l.id);
      await req(seller).post(`/users/${buyer.id}/block`).expect(200);
      expect((await review(buyer, l.id).expect(403)).body.error.code).toBe('USER_BLOCKED');
    });

    it('lets the author edit and delete, but not other people', async () => {
      const l = await listing();
      await chat(l.id);
      const id = (await review(buyer, l.id, 2, { comment: 'meh' }).expect(201)).body.data.id;
      await req(other).patch(`/reviews/${id}`).send({ rating: 5 }).expect(404);
      await req(buyer).patch(`/reviews/${id}`).send({}).expect(400);
      const upd = await req(buyer).patch(`/reviews/${id}`).send({ rating: 4, comment: 'better on reflection' }).expect(200);
      expect(upd.body.data).toMatchObject({ rating: 4, comment: 'better on reflection' });
      await req(other).del(`/reviews/${id}`).expect(404);
      await req(buyer).del(`/reviews/${id}`).expect(200);
      expect(await ctx.prisma.review.count()).toBe(0);
    });

    it('lets the seller reply publicly, but nobody else', async () => {
      const l = await listing();
      await chat(l.id);
      const id = (await review(buyer, l.id, 3).expect(201)).body.data.id;
      await req(buyer).put(`/reviews/${id}/reply`).send({ reply: 'self reply' }).expect(404);
      await req(other).put(`/reviews/${id}/reply`).send({ reply: 'not mine' }).expect(404);
      await req(seller).put(`/reviews/${id}/reply`).send({ reply: 'Thanks for your feedback!' }).expect(200);
      const list = (await ctx.http().get(`${API}/users/${seller.id}/reviews`).expect(200)).body.data;
      expect(list[0]).toMatchObject({ reply: 'Thanks for your feedback!', reviewer: { id: buyer.id, fullName: 'Buyer' }, listing: { id: l.id } });
      await req(seller).del(`/reviews/${id}/reply`).expect(200);
      expect((await ctx.prisma.review.findUniqueOrThrow({ where: { id } })).reply).toBeNull();
    });

    it('notifies the seller', async () => {
      const l = await listing();
      await chat(l.id);
      await review(buyer, l.id, 5).expect(201);
      expect(await until(async () => (await ctx.prisma.notification.count({ where: { userId: seller.id, type: 'REVIEW_RECEIVED' } })) === 1)).toBe(true);
    });

    it('strips HTML from comments and paginates', async () => {
      const l = await listing();
      await chat(l.id);
      const r = await review(buyer, l.id, 5, { comment: '<script>alert(1)</script>Great <b>seller</b>' }).expect(201);
      expect(r.body.data.comment).not.toMatch(/<|>/);
      const page = await ctx.http().get(`${API}/users/${seller.id}/reviews?limit=1&page=1`).expect(200);
      expect(page.body.meta).toMatchObject({ page: 1, limit: 1, total: 1 });
    });

    it('moderators can hide and unhide; hidden reviews drop out of the rating but stay visible to the author', async () => {
      const l = await listing();
      await chat(l.id);
      const id = (await review(buyer, l.id, 1, { comment: 'abusive' }).expect(201)).body.data.id;
      await req(buyer).post(`/admin/reviews/${id}/hide`).send({ reason: 'trying it' }).expect(403);
      await req(mod).post(`/admin/reviews/${id}/hide`).send({ reason: 'Abusive language' }).expect(200);
      await req(mod).post(`/admin/reviews/${id}/hide`).send({ reason: 'Abusive language' }).expect(409);
      expect((await ctx.http().get(`${API}/users/${seller.id}/rating`)).body.data).toMatchObject({ average: null, count: 0 });
      expect((await req(buyer).get('/reviews/mine')).body.data[0]).toMatchObject({ id, status: 'HIDDEN' });
      await req(buyer).patch(`/reviews/${id}`).send({ rating: 5 }).expect(409);
      expect((await req(mod).get('/admin/reviews?status=HIDDEN').expect(200)).body.data).toHaveLength(1);
      await req(mod).post(`/admin/reviews/${id}/unhide`).expect(200);
      expect((await ctx.http().get(`${API}/users/${seller.id}/rating`)).body.data).toMatchObject({ average: 1, count: 1 });
    });

    it('shows an unknown or banned seller as not found', async () => {
      await ctx.http().get(`${API}/users/00000000-0000-4000-8000-000000000000/reviews`).expect(404);
    });
  });

  // ============================================================== audit
  describe('audit log', () => {
    it('is admin only, filterable and records who did what', async () => {
      await req(mod).post(`/admin/users/${buyer.id}/warn`).send({ reason: 'First warning' }).expect(200);
      await req(admin).post(`/admin/users/${buyer.id}/suspend`).send({ reason: 'Second strike', days: 3 }).expect(200);
      await req(mod).get('/admin/audit-logs').expect(403);
      await req(buyer).get('/admin/audit-logs').expect(403);
      const all = (await req(admin).get('/admin/audit-logs?action=moderation.*').expect(200)).body;
      expect(all.data.map((a: any) => a.action)).toEqual(['moderation.suspend', 'moderation.warn']); // newest first
      expect(all.data[0]).toMatchObject({ actor: { id: admin.id }, targetType: 'User', targetId: buyer.id, metadata: { reason: 'Second strike', days: 3 } });
      expect((await req(admin).get(`/admin/audit-logs?actorId=${mod.id}`)).body.data).toHaveLength(1);
      expect((await req(admin).get('/admin/audit-logs?action=moderation.warn')).body.data).toHaveLength(1);
      expect((await req(admin).get(`/admin/audit-logs?targetType=User&targetId=${buyer.id}`)).body.data).toHaveLength(2);
      expect((await req(admin).get('/admin/audit-logs?from=2999-01-01')).body.data).toHaveLength(0);
      await req(admin).get('/admin/audit-logs?actorId=bad').expect(400);
      expect((await req(admin).get('/admin/audit-logs?limit=1')).body.meta).toMatchObject({ limit: 1, total: 2 });
    });
  });

  it('exposes the new domain events to subscribers', () => {
    const events = ctx.app.get(DomainEvents);
    const seen: string[] = [];
    events.on('user.warned', () => seen.push('warned'));
    events.emit('user.warned', { userId: 'x', reason: 'y' });
    expect(seen).toEqual(['warned']);
  });
});
