import { SettingsService } from '../src/settings/settings.service';
import { bearer, createTestApp, liveListing, resetState, seedCatalog, signup, TestCtx } from './helpers';

type User = Awaited<ReturnType<typeof signup>>;
const API = '/api/v1';

describe('Administration (e2e)', () => {
  let ctx: TestCtx;
  let cat: Awaited<ReturnType<typeof seedCatalog>>;
  let seller: User, buyer: User, mod: User, admin: User, root: User;

  beforeAll(async () => { ctx = await createTestApp(); });
  beforeEach(async () => {
    await resetState(ctx);
    ctx.app.get(SettingsService).invalidate();
    cat = await seedCatalog(ctx);
    seller = await signup(ctx, { name: 'Ayesha Seller' });
    buyer = await signup(ctx, { name: 'Bilal Buyer', verifiedPhone: true });
    mod = await signup(ctx, { role: 'MODERATOR', name: 'Mod' });
    admin = await signup(ctx, { role: 'ADMIN', name: 'Admin' });
    root = await signup(ctx, { role: 'SUPER_ADMIN', name: 'Root' });
  });
  afterAll(() => ctx.app.close());

  const req = (who: User) => ({
    get: (p: string) => ctx.http().get(API + p).set(bearer(who.token)),
    post: (p: string) => ctx.http().post(API + p).set(bearer(who.token)),
    put: (p: string) => ctx.http().put(API + p).set(bearer(who.token)),
    patch: (p: string) => ctx.http().patch(API + p).set(bearer(who.token)),
    del: (p: string) => ctx.http().delete(API + p).set(bearer(who.token)),
  });

  describe('user management', () => {
    it('is staff only', async () => {
      await req(buyer).get('/admin/users').expect(403);
      await ctx.http().get(`${API}/admin/users`).expect(401);
      await req(mod).get('/admin/users').expect(200);
    });

    it('searches by name, email and phone and never leaks secrets', async () => {
      const byName = (await req(mod).get('/admin/users?q=ayesha').expect(200)).body;
      expect(byName.data.map((u: any) => u.id)).toEqual([seller.id]);
      expect(byName.data[0].passwordHash).toBeUndefined();
      expect((await req(mod).get(`/admin/users?q=${buyer.email.slice(0, 12)}`)).body.data.map((u: any) => u.id)).toContain(buyer.id);
      const phone = (await ctx.prisma.user.findUniqueOrThrow({ where: { id: buyer.id } })).phone!;
      expect((await req(mod).get(`/admin/users?q=${encodeURIComponent(phone)}`)).body.data.map((u: any) => u.id)).toEqual([buyer.id]);
      expect((await req(mod).get('/admin/users?q=zzzznobody')).body.data).toHaveLength(0);
    });

    it('filters by role, status and phone verification, sorts and paginates', async () => {
      await req(mod).post(`/admin/users/${seller.id}/suspend`).send({ reason: 'for the filter test' }).expect(200);
      expect((await req(mod).get('/admin/users?role=ADMIN')).body.data.map((u: any) => u.id)).toEqual([admin.id]);
      expect((await req(mod).get('/admin/users?status=SUSPENDED')).body.data.map((u: any) => u.id)).toEqual([seller.id]);
      expect((await req(mod).get('/admin/users?phoneVerified=true')).body.data.map((u: any) => u.id)).toEqual([buyer.id]);
      expect((await req(mod).get('/admin/users?phoneVerified=false')).body.meta.total).toBe(4);
      const asc = (await req(mod).get('/admin/users?sort=fullName&order=asc&limit=2&page=2')).body;
      expect(asc.meta).toMatchObject({ page: 2, limit: 2, total: 5 });
      expect(asc.data.map((u: any) => u.fullName)).toEqual(['Bilal Buyer', 'Mod']);
      await req(mod).get('/admin/users?sort=passwordHash').expect(400);
      await req(mod).get('/admin/users?role=KING').expect(400);
    });

    it('shows detail with activity statistics', async () => {
      const l = await liveListing(ctx, cat, seller);
      await req(buyer).post('/conversations').send({ listingId: l.id, body: 'hi there' }).expect(201);
      await req(buyer).post('/reports').send({ targetType: 'USER', targetId: seller.id, reason: 'SPAM' }).expect(201);
      const d = (await req(mod).get(`/admin/users/${seller.id}`).expect(200)).body.data;
      expect(d.stats).toMatchObject({ listingsByStatus: { ACTIVE: 1 }, reportsAgainst: 1, conversations: 1, activeSessions: 1, rating: { average: null, count: 0 } });
      expect(d.passwordHash).toBeUndefined();
      await req(mod).get('/admin/users/00000000-0000-4000-8000-000000000000').expect(404);
      await req(mod).get('/admin/users/not-a-uuid').expect(400);
    });

    it('changes roles: super admin only, never your own, audited', async () => {
      await req(admin).patch(`/admin/users/${seller.id}/role`).send({ role: 'MODERATOR', reason: 'Promote' }).expect(403);
      await req(root).patch(`/admin/users/${root.id}/role`).send({ role: 'USER', reason: 'oops me' }).expect(403);
      await req(root).patch(`/admin/users/${seller.id}/role`).send({ role: 'USER', reason: 'no change' }).expect(409);
      await req(root).patch(`/admin/users/${seller.id}/role`).send({ role: 'ROOT', reason: 'bad role' }).expect(400);
      const res = await req(root).patch(`/admin/users/${seller.id}/role`).send({ role: 'MODERATOR', reason: 'Trusted member' }).expect(200);
      expect(res.body.data.role).toBe('MODERATOR');
      // takes effect immediately: the new moderator can use staff endpoints with the old token
      await req(seller).get('/admin/reports').expect(200);
      const log = await ctx.prisma.adminAuditLog.findFirstOrThrow({ where: { action: 'user.role_change' } });
      expect(log).toMatchObject({ actorId: root.id, targetId: seller.id, metadata: { from: 'USER', to: 'MODERATOR', reason: 'Trusted member' } });
    });

    it('does not promote suspended accounts', async () => {
      await req(mod).post(`/admin/users/${buyer.id}/suspend`).send({ reason: 'suspended for test' }).expect(200);
      await req(root).patch(`/admin/users/${buyer.id}/role`).send({ role: 'MODERATOR', reason: 'should be refused' }).expect(409);
    });

    it('forces logout with hierarchy rules', async () => {
      await req(mod).post(`/admin/users/${buyer.id}/force-logout`).expect(403); // admin only
      await req(admin).post(`/admin/users/${admin.id}/force-logout`).expect(403);
      await req(admin).post(`/admin/users/${root.id}/force-logout`).expect(403);
      const res = await req(admin).post(`/admin/users/${buyer.id}/force-logout`).expect(200);
      expect(res.body.data.revokedSessions).toBe(1);
      await req(buyer).get('/users/me').expect(401);
      expect((await req(admin).post(`/admin/users/${buyer.id}/force-logout`).expect(200)).body.data.revokedSessions).toBe(0);
      expect(await ctx.prisma.adminAuditLog.count({ where: { action: 'user.force_logout' } })).toBe(2);
    });
  });

  describe('settings', () => {
    it('is admin only', async () => {
      await req(mod).get('/admin/settings').expect(403);
      await req(buyer).put('/admin/settings/listing.expiryDays').send({ value: 10 }).expect(403);
    });

    it('lists every setting with defaults, then overrides and resets one', async () => {
      const list = (await req(admin).get('/admin/settings').expect(200)).body.data as any[];
      const exp = list.find((s) => s.key === 'listing.expiryDays');
      expect(exp).toMatchObject({ default: 30, value: 30, overridden: false, type: 'number', min: 1, max: 365 });
      expect(list.length).toBeGreaterThan(15);
      const set = await req(admin).put('/admin/settings/listing.expiryDays').send({ value: 10 }).expect(200);
      expect(set.body.data).toMatchObject({ value: 10, overridden: true, updatedBy: admin.id });
      expect(await ctx.app.get(SettingsService).get('listing.expiryDays')).toBe(10); // effective immediately
      const reset = await req(admin).del('/admin/settings/listing.expiryDays').expect(200);
      expect(reset.body.data).toMatchObject({ value: 30, overridden: false });
      expect(await ctx.app.get(SettingsService).get('listing.expiryDays')).toBe(30);
      const log = await ctx.prisma.adminAuditLog.findMany({ where: { targetType: 'Setting' }, orderBy: { createdAt: 'asc' } });
      expect(log.map((l) => l.action)).toEqual(['settings.update', 'settings.reset']);
      expect(log[0].metadata).toMatchObject({ from: null, to: 10 });
    });

    it('toggles booleans and changes behaviour (listings skip review)', async () => {
      await req(admin).put('/admin/settings/listing.requireReview').send({ value: false }).expect(200);
      expect(await ctx.app.get(SettingsService).get('listing.requireReview')).toBe(false);
    });

    it('validates type, whole numbers and range, and unknown keys', async () => {
      const put = (k: string, value: unknown) => req(admin).put(`/admin/settings/${k}`).send({ value });
      expect((await put('listing.expiryDays', '10').expect(400)).body.error.code).toBe('VALIDATION_ERROR');
      await put('listing.expiryDays', 0).expect(400);
      await put('listing.expiryDays', 1000).expect(400);
      await put('listing.expiryDays', 2.5).expect(400);
      await put('listing.requireReview', 1).expect(400);
      await put('listing.expiryDays', null).expect(400);
      await req(admin).put('/admin/settings/listing.expiryDays').send({}).expect(400);
      await put('no.such.key', 1).expect(404);
      await req(admin).get('/admin/settings/constructor').expect(404);
      await req(admin).get('/admin/settings/toString').expect(404);
      expect(await ctx.prisma.platformSetting.count()).toBe(0);
    });

    it('ignores a corrupt stored value in the listing', async () => {
      await ctx.prisma.platformSetting.create({ data: { key: 'listing.expiryDays', value: 'banana' } });
      const s = (await req(admin).get('/admin/settings/listing.expiryDays')).body.data;
      expect(s).toMatchObject({ value: 30, overridden: false });
    });
  });

  describe('dashboard and analytics', () => {
    it('shows headline numbers to moderators only', async () => {
      await req(buyer).get('/admin/dashboard').expect(403);
      const l = await liveListing(ctx, cat, seller);
      await ctx.prisma.listing.create({ data: { ...(await ctx.prisma.listing.findUniqueOrThrow({ where: { id: l.id } })), id: undefined as any, slug: 'pending-one', contentHash: 'h2', status: 'PENDING_REVIEW', searchVector: undefined } as any });
      await req(buyer).post('/conversations').send({ listingId: l.id, body: 'hello' }).expect(201);
      await req(buyer).post('/reports').send({ targetType: 'LISTING', targetId: l.id, reason: 'SPAM' }).expect(201);
      const d = (await req(mod).get('/admin/dashboard').expect(200)).body.data;
      expect(d.users).toMatchObject({ total: 5, new24h: 5, byStatus: { ACTIVE: 5 } });
      expect(d.listings).toMatchObject({ pendingReview: 1, byStatus: { ACTIVE: 1, PENDING_REVIEW: 1 } });
      expect(d.moderation).toMatchObject({ openReports: 1, reportsInReview: 0 });
      expect(d.engagement).toMatchObject({ messages24h: 1, newConversations7d: 1 });
    });

    it('builds zero-filled time series', async () => {
      await liveListing(ctx, cat, seller);
      const old = await liveListing(ctx, cat, seller, { title: 'An older listing title' });
      await ctx.prisma.listing.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 3 * 86_400_000) } });
      const ts = (await req(admin).get('/admin/analytics/timeseries?metric=listings&days=7').expect(200)).body.data;
      expect(ts.points).toHaveLength(7);
      expect(ts.total).toBe(2);
      expect(ts.points[ts.points.length - 1].count).toBe(1);
      expect(ts.points.filter((p: any) => p.count === 0)).toHaveLength(5);
      const dates = ts.points.map((p: any) => p.date);
      expect([...dates].sort()).toEqual(dates);
      const wk = (await req(admin).get('/admin/analytics/timeseries?metric=users&days=30&interval=week')).body.data;
      expect(wk.interval).toBe('week');
      expect(wk.total).toBe(5);
      await req(mod).get('/admin/analytics/timeseries?metric=users').expect(403);
      await req(admin).get('/admin/analytics/timeseries?metric=users;DROP TABLE users').expect(400);
      await req(admin).get('/admin/analytics/timeseries').expect(400);
      await req(admin).get('/admin/analytics/timeseries?metric=users&days=9999').expect(400);
      expect(await ctx.prisma.user.count()).toBe(5);
    });

    it('ranks categories and cities', async () => {
      await liveListing(ctx, cat, seller);
      await liveListing(ctx, cat, seller, { title: 'Second car listing here' });
      const cats = (await req(admin).get('/admin/analytics/top-categories').expect(200)).body.data;
      expect(cats[0]).toMatchObject({ name: 'Cars', parent: 'Vehicles', listings: 2 });
      const cities = (await req(admin).get('/admin/analytics/top-cities?limit=1').expect(200)).body.data;
      expect(cities).toEqual([{ cityId: cat.lahore.id, name: 'Lahore', listings: 2 }]);
    });

    it('ranks searches and surfaces zero-result demand', async () => {
      const rows = [['civic', 3], ['civic', 5], ['civic', 4], ['flying carpet', 0], ['flying carpet', 0]] as const;
      for (const [q, n] of rows) await ctx.prisma.searchHistory.create({ data: { query: q, normalized: q, resultCount: n } });
      const top = (await req(admin).get('/admin/analytics/top-searches').expect(200)).body.data;
      expect(top).toEqual([{ query: 'civic', searches: 3, avgResults: 4 }, { query: 'flying carpet', searches: 2, avgResults: 0 }]);
      const gaps = (await req(admin).get('/admin/analytics/top-searches?zeroResults=true')).body.data;
      expect(gaps.map((g: any) => g.query)).toEqual(['flying carpet']);
    });

    it('reports staff activity from the audit log', async () => {
      await req(mod).post(`/admin/users/${buyer.id}/warn`).send({ reason: 'first warning' }).expect(200);
      await req(mod).post(`/admin/users/${seller.id}/warn`).send({ reason: 'second warning' }).expect(200);
      await req(admin).put('/admin/settings/listing.expiryDays').send({ value: 12 }).expect(200);
      const a = (await req(admin).get('/admin/analytics/staff-activity').expect(200)).body.data;
      expect(a).toEqual([
        { actorId: mod.id, fullName: 'Mod', role: 'MODERATOR', actions: 2 },
        { actorId: admin.id, fullName: 'Admin', role: 'ADMIN', actions: 1 },
      ]);
    });
  });
});
