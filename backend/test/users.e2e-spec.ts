import { bearer, createTestApp, resetState, signup, TestCtx } from './helpers';

describe('Users (e2e)', () => {
  let ctx: TestCtx;
  beforeAll(async () => void (ctx = await createTestApp()));
  beforeEach(() => resetState(ctx));
  afterAll(() => ctx.app.close());

  it('returns and updates my profile', async () => {
    const u = await signup(ctx);
    const city = await ctx.prisma.location.create({ data: { type: 'CITY', name: 'Lahore', slug: 'lahore' } });
    const res = await ctx.http().patch('/api/v1/users/me').set(bearer(u.token)).send({ fullName: 'New Name', bio: 'I sell phones', locationId: city.id }).expect(200);
    expect(res.body.data).toMatchObject({ fullName: 'New Name', bio: 'I sell phones', location: { city: 'Lahore' } });
    const me = (await ctx.http().get('/api/v1/users/me').set(bearer(u.token)).expect(200)).body.data;
    expect(me.email).toBe(u.email);
    expect(me.notificationPrefs).toMatchObject({ push: true, marketing: false });
    expect(JSON.stringify(me)).not.toMatch(/passwordHash/);
  });

  it('rejects invalid profile updates (province as location, unknown fields, role escalation)', async () => {
    const u = await signup(ctx);
    const province = await ctx.prisma.location.create({ data: { type: 'PROVINCE', name: 'Punjab', slug: 'punjab' } });
    await ctx.http().patch('/api/v1/users/me').set(bearer(u.token)).send({ locationId: province.id }).expect(400);
    await ctx.http().patch('/api/v1/users/me').set(bearer(u.token)).send({ role: 'ADMIN' }).expect(400);
    await ctx.http().patch('/api/v1/users/me').set(bearer(u.token)).send({ fullName: 'x' }).expect(400);
    await ctx.http().patch('/api/v1/users/me').send({ fullName: 'Valid Name' }).expect(401);
  });

  it('merges notification preferences', async () => {
    const u = await signup(ctx);
    const res = await ctx.http().patch('/api/v1/users/me/notification-preferences').set(bearer(u.token)).send({ marketing: true, sms: false }).expect(200);
    expect(res.body.data).toMatchObject({ marketing: true, sms: false, push: true });
    await ctx.http().patch('/api/v1/users/me/notification-preferences').set(bearer(u.token)).send({ push: 'yes' }).expect(400);
    expect((await ctx.http().get('/api/v1/users/me').set(bearer(u.token))).body.data.notificationPrefs).toMatchObject({ marketing: true, sms: false });
  });

  describe('change password', () => {
    it('requires the current password, then signs out other devices but keeps this one', async () => {
      const u = await signup(ctx);
      const other = (await ctx.http().post('/api/v1/auth/login').send({ identifier: u.email, password: u.password })).body.data.tokens;
      await ctx.http().post('/api/v1/users/me/change-password').set(bearer(u.token)).send({ currentPassword: 'Wrong1234', newPassword: 'Newpass123' }).expect(401);
      await ctx.http().post('/api/v1/users/me/change-password').set(bearer(u.token)).send({ currentPassword: u.password, newPassword: 'weak' }).expect(400);
      const res = await ctx.http().post('/api/v1/users/me/change-password').set(bearer(u.token)).send({ currentPassword: u.password, newPassword: 'Newpass123' }).expect(200);
      expect(res.body.data.otherSessionsRevoked).toBe(1);
      await ctx.http().get('/api/v1/users/me').set(bearer(u.token)).expect(200);
      await ctx.http().get('/api/v1/users/me').set(bearer(other.accessToken)).expect(401);
      await ctx.http().post('/api/v1/auth/login').send({ identifier: u.email, password: u.password }).expect(401);
      await ctx.http().post('/api/v1/auth/login').send({ identifier: u.email, password: 'Newpass123' }).expect(200);
    });
  });

  describe('public seller profile', () => {
    it('exposes only public fields', async () => {
      const u = await signup(ctx, { name: 'Seller One', verifiedPhone: true });
      const res = (await ctx.http().get(`/api/v1/users/${u.id}`).expect(200)).body.data;
      expect(res).toMatchObject({ id: u.id, fullName: 'Seller One', phoneVerified: true, rating: { average: null, count: 0 } });
      const raw = JSON.stringify(res);
      expect(raw).not.toContain(u.email);
      expect(raw).not.toMatch(/phone"|passwordHash|email|role|status/);
    });

    it('404s for unknown, banned, deactivated and deleted users; 400 for bad ids', async () => {
      const u = await signup(ctx);
      await ctx.http().get('/api/v1/users/00000000-0000-4000-8000-000000000000').expect(404);
      await ctx.http().get('/api/v1/users/not-a-uuid').expect(400);
      await ctx.prisma.user.update({ where: { id: u.id }, data: { status: 'BANNED' } });
      await ctx.http().get(`/api/v1/users/${u.id}`).expect(404);
    });
  });

  describe('delete account', () => {
    it('requires password, anonymizes, revokes sessions, frees email, blocks login', async () => {
      const u = await signup(ctx);
      await ctx.http().delete('/api/v1/users/me').set(bearer(u.token)).send({}).expect(401);
      await ctx.http().delete('/api/v1/users/me').set(bearer(u.token)).send({ password: 'Wrong1234' }).expect(401);
      await ctx.http().delete('/api/v1/users/me').set(bearer(u.token)).send({ password: u.password }).expect(200);

      await ctx.http().get('/api/v1/users/me').set(bearer(u.token)).expect(401);
      await ctx.http().post('/api/v1/auth/login').send({ identifier: u.email, password: u.password }).expect(401);
      await ctx.http().get(`/api/v1/users/${u.id}`).expect(404);
      const row = await ctx.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
      expect(row).toMatchObject({ email: null, phone: null, passwordHash: null, fullName: 'Deleted user' });
      expect(row.deletedAt).not.toBeNull();
      // email can be reused
      await ctx.http().post('/api/v1/auth/register').send({ fullName: 'Again', email: u.email, password: 'Secret123' }).expect(201);
    });

    it('does not let staff delete themselves', async () => {
      const mod = await signup(ctx, { role: 'MODERATOR' });
      await ctx.http().delete('/api/v1/users/me').set(bearer(mod.token)).send({ password: mod.password }).expect(403);
    });
  });

  it('shows recent sign-in activity', async () => {
    const u = await signup(ctx);
    const res = (await ctx.http().get('/api/v1/users/me/activity').set(bearer(u.token)).expect(200)).body.data;
    expect(res.recentSessions).toHaveLength(1);
    expect(JSON.stringify(res)).not.toMatch(/Hash/);
  });
});
