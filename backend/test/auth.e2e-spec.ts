import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { SMS_PROVIDER } from '../src/auth/sms/sms.provider';
import { PrismaService } from '../src/database/prisma.service';
import { REDIS_CLIENT } from '../src/redis/redis.constants';

describe('Authentication (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const sms: { to: string; message: string }[] = [];
  const lastCode = (to: string) => {
    const m = [...sms].reverse().find((s) => s.to === to);
    return /code is (\d+)/.exec(m?.message ?? '')?.[1] as string;
  };
  const http = () => request(app.getHttpServer());

  const alice = { fullName: 'Alice Khan', email: 'alice@example.com', phone: '03001234567', password: 'Secret123' };
  const register = (body: object = alice) => http().post('/api/v1/auth/register').send(body);
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SMS_PROVIDER)
      .useValue({ send: async (to: string, message: string) => void sms.push({ to, message }) })
      .compile();
    app = mod.createNestApplication({ bufferLogs: true });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    redis = app.get(REDIS_CLIENT);
  });

  beforeEach(async () => {
    sms.length = 0;
    const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
    await redis.flushdb();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('registration', () => {
    it('registers, normalizes phone to E.164, hashes password, sends verification OTP', async () => {
      const res = await register().expect(201);
      expect(res.body.data.user).toMatchObject({ email: 'alice@example.com', phone: '+923001234567', role: 'USER', phoneVerified: false });
      expect(res.body.data.user.passwordHash).toBeUndefined();
      expect(res.body.data.tokens.accessToken).toBeDefined();
      expect(res.body.data.phoneVerificationSent).toBe(true);
      expect(sms).toHaveLength(1);

      const row = await prisma.user.findFirstOrThrow({ where: { email: 'alice@example.com' } });
      expect(row.passwordHash).toMatch(/^\$argon2id\$/);
      const session = await prisma.userSession.findFirstOrThrow({ where: { userId: row.id } });
      expect(session.refreshTokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(res.body.data.tokens.refreshToken).not.toContain(session.refreshTokenHash);
    });

    it('rejects duplicates, weak passwords, bad phones, unknown fields and missing identifiers', async () => {
      await register().expect(201);
      await register().expect(409);
      await register({ ...alice, email: 'other@example.com', phone: '+92 300 1234567' }).expect(409);
      const weak = await register({ ...alice, email: 'w@example.com', phone: undefined, password: 'short' }).expect(400);
      expect(weak.body.error.code).toBe('VALIDATION_ERROR');
      await register({ ...alice, email: 'p@example.com', phone: '+14155550123' }).expect(400);
      await register({ ...alice, email: 'x@example.com', role: 'ADMIN' }).expect(400); // mass-assignment blocked
      await register({ fullName: 'No Contact', password: 'Secret123' }).expect(400);
    });
  });

  describe('password login', () => {
    beforeEach(async () => void (await register()));

    it('logs in by email and by phone (any format)', async () => {
      await http().post('/api/v1/auth/login').send({ identifier: 'ALICE@example.com', password: 'Secret123' }).expect(200);
      const res = await http().post('/api/v1/auth/login').send({ identifier: '0300-1234567', password: 'Secret123' }).expect(200);
      expect(res.body.data.tokens.refreshToken).toBeDefined();
    });

    it('gives the same error for wrong password and unknown user', async () => {
      const a = await http().post('/api/v1/auth/login').send({ identifier: 'alice@example.com', password: 'Wrong1234' }).expect(401);
      const b = await http().post('/api/v1/auth/login').send({ identifier: 'nobody@example.com', password: 'Wrong1234' }).expect(401);
      expect(a.body).toEqual(b.body);
      expect(a.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('locks the account after repeated failures (even for the right password)', async () => {
      for (let i = 0; i < 5; i++) {
        await http().post('/api/v1/auth/login').send({ identifier: 'alice@example.com', password: 'Wrong1234' }).expect(401);
      }
      const res = await http().post('/api/v1/auth/login').send({ identifier: 'alice@example.com', password: 'Secret123' }).expect(429);
      expect(res.body.error.code).toBe('ACCOUNT_LOCKED');
    });

    it('blocks banned accounts at login and invalidates their live tokens', async () => {
      const login = await http().post('/api/v1/auth/login').send({ identifier: 'alice@example.com', password: 'Secret123' }).expect(200);
      await prisma.user.updateMany({ data: { status: 'BANNED' } });
      await http().get('/api/v1/auth/me').set(bearer(login.body.data.tokens.accessToken)).expect(403);
      const res = await http().post('/api/v1/auth/login').send({ identifier: 'alice@example.com', password: 'Secret123' }).expect(403);
      expect(res.body.error.code).toBe('ACCOUNT_BLOCKED');
    });

    it('still lets suspended users log in (they just cannot publish later)', async () => {
      await prisma.user.updateMany({ data: { status: 'SUSPENDED' } });
      await http().post('/api/v1/auth/login').send({ identifier: 'alice@example.com', password: 'Secret123' }).expect(200);
    });
  });

  describe('OTP', () => {
    beforeEach(async () => {
      await register({ fullName: 'Alice', phone: '03001234567', password: 'Secret123' });
      sms.length = 0;
      await redis.flushdb();
    });

    it('sends, verifies, issues tokens, marks phone verified, and the code is single-use', async () => {
      await http().post('/api/v1/auth/send-otp').send({ phone: '03001234567' }).expect(200);
      const code = lastCode('+923001234567');
      expect(code).toMatch(/^\d{6}$/);

      const res = await http().post('/api/v1/auth/verify-otp').send({ phone: '03001234567', otp: code }).expect(200);
      expect(res.body.data.user.phoneVerified).toBe(true);
      await http().post('/api/v1/auth/verify-otp').send({ phone: '03001234567', otp: code }).expect(400);
    });

    it('stores only a hash in Redis', async () => {
      await http().post('/api/v1/auth/send-otp').send({ phone: '03001234567' }).expect(200);
      const code = lastCode('+923001234567');
      const stored = JSON.stringify(await redis.hgetall('otp:LOGIN:+923001234567'));
      expect(stored).not.toContain(code);
    });

    it('enforces resend cooldown', async () => {
      await http().post('/api/v1/auth/send-otp').send({ phone: '03001234567' }).expect(200);
      const res = await http().post('/api/v1/auth/send-otp').send({ phone: '03001234567' }).expect(429);
      expect(res.body.error.code).toBe('OTP_RATE_LIMITED');
    });

    it('burns the code after max wrong attempts', async () => {
      await http().post('/api/v1/auth/send-otp').send({ phone: '03001234567' }).expect(200);
      const code = lastCode('+923001234567');
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 0; i < 5; i++) await http().post('/api/v1/auth/verify-otp').send({ phone: '03001234567', otp: wrong }).expect(400);
      await http().post('/api/v1/auth/verify-otp').send({ phone: '03001234567', otp: code }).expect(400);
    });

    it('does not reveal whether a number is registered and sends nothing for unknown numbers', async () => {
      const known = await http().post('/api/v1/auth/send-otp').send({ phone: '03001234567' }).expect(200);
      const unknown = await http().post('/api/v1/auth/send-otp').send({ phone: '03111111111' }).expect(200);
      expect(unknown.body).toEqual(known.body);
      expect(sms.filter((s) => s.to === '+923111111111')).toHaveLength(0);
    });

    it('verifies phone for a logged-in user via verify-phone endpoints', async () => {
      const login = await http().post('/api/v1/auth/login').send({ identifier: '03001234567', password: 'Secret123' }).expect(200);
      const t = login.body.data.tokens.accessToken;
      await http().post('/api/v1/auth/verify-phone/send').set(bearer(t)).expect(200);
      const res = await http().post('/api/v1/auth/verify-phone/confirm').set(bearer(t)).send({ otp: lastCode('+923001234567') }).expect(200);
      expect(res.body.data.phoneVerified).toBe(true);
      await http().post('/api/v1/auth/verify-phone/send').set(bearer(t)).expect(409);
    });
  });

  describe('tokens & sessions', () => {
    let tokens: { accessToken: string; refreshToken: string };
    beforeEach(async () => {
      tokens = (await register()).body.data.tokens;
    });

    it('rotates refresh tokens and detects reuse of a rotated token (revoking the session)', async () => {
      const r1 = (await http().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken }).expect(200)).body.data;
      expect(r1.refreshToken).not.toBe(tokens.refreshToken);

      // replay of the old token: rejected AND the session (incl. the new token) is revoked
      await http().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken }).expect(401);
      await http().post('/api/v1/auth/refresh').send({ refreshToken: r1.refreshToken }).expect(401);
      await http().get('/api/v1/auth/me').set(bearer(r1.accessToken)).expect(401);
    });

    it('rejects garbage and tampered refresh tokens', async () => {
      await http().post('/api/v1/auth/refresh').send({ refreshToken: 'x'.repeat(60) }).expect(401);
      const [sid] = tokens.refreshToken.split('.');
      await http().post('/api/v1/auth/refresh').send({ refreshToken: `${sid}.${'a'.repeat(43)}` }).expect(401);
    });

    it('logout revokes the session immediately (access token dies too)', async () => {
      await http().get('/api/v1/auth/me').set(bearer(tokens.accessToken)).expect(200);
      await http().post('/api/v1/auth/logout').set(bearer(tokens.accessToken)).expect(200);
      await http().get('/api/v1/auth/me').set(bearer(tokens.accessToken)).expect(401);
      await http().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken }).expect(401);
    });

    it('lists sessions, revokes one, and logs out everywhere', async () => {
      const second = (await http().post('/api/v1/auth/login').set('User-Agent', 'TijiaratAndroid/1.0')
        .send({ identifier: 'alice@example.com', password: 'Secret123', deviceName: 'Pixel' }).expect(200)).body.data.tokens;

      const list = (await http().get('/api/v1/auth/sessions').set(bearer(tokens.accessToken)).expect(200)).body.data;
      expect(list).toHaveLength(2);
      expect(list.filter((s: any) => s.current)).toHaveLength(1);
      expect(list.find((s: any) => s.deviceName === 'Pixel')).toBeDefined();
      expect(JSON.stringify(list)).not.toMatch(/refreshToken|Hash/);

      const other = list.find((s: any) => !s.current).id;
      await http().delete(`/api/v1/auth/sessions/${other}`).set(bearer(tokens.accessToken)).expect(200);
      await http().get('/api/v1/auth/me').set(bearer(second.accessToken)).expect(401);

      await http().post('/api/v1/auth/logout-all').set(bearer(tokens.accessToken)).expect(200);
      await http().get('/api/v1/auth/me').set(bearer(tokens.accessToken)).expect(401);
    });

    it("cannot revoke another user's session", async () => {
      const bob = (await register({ fullName: 'Bob', email: 'bob@example.com', password: 'Secret123' })).body.data.tokens;
      const bobSession = (await http().get('/api/v1/auth/sessions').set(bearer(bob.accessToken))).body.data[0].id;
      await http().delete(`/api/v1/auth/sessions/${bobSession}`).set(bearer(tokens.accessToken)).expect(404);
    });
  });

  describe('authorization (RBAC)', () => {
    it('rejects missing, malformed and forged tokens', async () => {
      await http().get('/api/v1/auth/me').expect(401);
      await http().get('/api/v1/auth/me').set({ Authorization: 'Bearer nonsense' }).expect(401);
      await http().get('/api/v1/auth/me').set({ Authorization: 'Basic abc' }).expect(401);
      const forged = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url') + '.' +
        Buffer.from(JSON.stringify({ sub: 'x', sid: 'y' })).toString('base64url') + '.';
      await http().get('/api/v1/auth/me').set(bearer(forged)).expect(401);
    });

    it('keeps admin endpoints away from users and moderators; role changes apply immediately', async () => {
      const t = (await register()).body.data.tokens.accessToken;
      await http().get('/api/v1/admin/ping').expect(401);
      const denied = await http().get('/api/v1/admin/ping').set(bearer(t)).expect(403);
      expect(denied.body.error.code).toBe('FORBIDDEN');

      await prisma.user.updateMany({ data: { role: 'MODERATOR' } });
      await http().get('/api/v1/admin/ping').set(bearer(t)).expect(403);

      await prisma.user.updateMany({ data: { role: 'ADMIN' } });
      await http().get('/api/v1/admin/ping').set(bearer(t)).expect(200);
    });

    it('does not leak sensitive fields', async () => {
      const t = (await register()).body.data.tokens.accessToken;
      const me = await http().get('/api/v1/auth/me').set(bearer(t)).expect(200);
      expect(JSON.stringify(me.body)).not.toMatch(/passwordHash|argon2/);
    });
  });
});
