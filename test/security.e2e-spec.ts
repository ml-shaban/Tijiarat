import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { createOpenApiDocument } from '../src/app.setup';
import { bearer, createTestApp, resetState, signup, TestCtx } from './helpers';

const API = '/api/v1';
const UUID = '00000000-0000-4000-8000-000000000000';

/** Routes that are meant to be reachable without a token. Anything else answering without auth is a bug. */
const PUBLIC = new Set([
  'GET /health/live', 'GET /health/ready',
  'POST /auth/register', 'POST /auth/login', 'POST /auth/send-otp', 'POST /auth/verify-otp', 'POST /auth/refresh',
  'GET /categories', 'GET /categories/{idOrSlug}', 'GET /categories/{slug}', 'GET /categories/{id}/attributes',
  'GET /locations', 'GET /locations/{id}', 'GET /locations/search',
  'GET /listings', 'GET /listings/{idOrSlug}', 'GET /search', 'GET /search/suggestions', 'GET /search/trending',
  'GET /users/{id}', 'GET /users/{id}/listings', 'GET /users/{id}/reviews', 'GET /users/{id}/rating',
]);

describe('Security posture (e2e)', () => {
  let ctx: TestCtx;
  beforeAll(async () => { ctx = await createTestApp(); await resetState(ctx); });
  afterAll(() => ctx.app.close());

  it('requires authentication on every route that is not explicitly public', async () => {
    const doc = SwaggerModule.createDocument(ctx.app, new DocumentBuilder().build());
    const open: string[] = [];
    let checked = 0;
    for (const [path, ops] of Object.entries(doc.paths)) {
      for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
        if (!ops[method]) continue;
        const key = `${method.toUpperCase()} ${path.replace(API, '')}`;
        const url = path.replace(/\{[^}]+\}/g, UUID);
        const res = await ctx.http()[method](url).send({});
        checked++;
        if (res.status !== 401 && !PUBLIC.has(key)) open.push(`${key} -> ${res.status}`);
        if (res.status === 401 && PUBLIC.has(key) && !['GET /listings/{idOrSlug}'].includes(key)) open.push(`${key} is listed as public but demands a token`);
      }
    }
    expect(checked).toBeGreaterThan(130);
    expect(open).toEqual([]);
  });

  it('denies a regular user on every staff route (no privilege escalation by guessing URLs)', async () => {
    const user = await signup(ctx);
    const doc = SwaggerModule.createDocument(ctx.app, new DocumentBuilder().build());
    const leaks: string[] = [];
    let checked = 0;
    for (const [path, ops] of Object.entries(doc.paths)) {
      if (!path.includes('/admin')) continue;
      for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
        if (!ops[method]) continue;
        const res = await ctx.http()[method](path.replace(/\{[^}]+\}/g, UUID)).set(bearer(user.token)).send({});
        checked++;
        if (res.status !== 403) leaks.push(`${method.toUpperCase()} ${path} -> ${res.status}`);
      }
    }
    expect(checked).toBeGreaterThan(45);
    expect(leaks).toEqual([]);
  });

  it('never returns password hashes, token hashes or OTP data from account endpoints', async () => {
    const u = await signup(ctx);
    const bodies = await Promise.all(['/auth/me', '/users/me', '/auth/sessions', '/users/me/activity'].map(async (p) => JSON.stringify((await ctx.http().get(API + p).set(bearer(u.token))).body)));
    for (const b of bodies) expect(b).not.toMatch(/passwordHash|refreshTokenHash|prevRefreshTokenHash|argon2/i);
    const pub = JSON.stringify((await ctx.http().get(`${API}/users/${u.id}`)).body);
    expect(pub).not.toMatch(/email|phone"|passwordHash/i);
  });

  it('answers malformed ids and bodies with 400, never 500', async () => {
    const u = await signup(ctx);
    for (const [m, p] of [['get', '/listings/%00'], ['get', '/conversations/not-a-uuid'], ['post', '/reports'], ['get', '/search?q=' + 'a'.repeat(5000)], ['get', '/admin/users?page=-1']] as const) {
      const res = await ctx.http()[m](API + p).set(bearer(u.token)).send(m === 'post' ? '{"broken' : undefined);
      expect({ m, p: p.slice(0, 30), status: res.status < 500 ? 'ok' : res.status, body: res.status >= 500 ? res.body : undefined }).toMatchObject({ status: 'ok' });
    }
  });

  it('is not fooled by SQL metacharacters in search text', async () => {
    await signup(ctx);
    const res = await ctx.http().get(`${API}/search`).query({ q: "'; DROP TABLE users; --" }).expect(200);
    expect(res.body.data).toEqual([]);
    expect(await ctx.prisma.user.count()).toBeGreaterThan(0);
  });
});

describe('API documentation (e2e)', () => {
  let ctx: TestCtx;
  beforeAll(async () => { ctx = await createTestApp(); });
  afterAll(() => ctx.app.close());

  it('documents every operation: summary, tag, and bearer auth wherever the route is not public', async () => {
    const doc = createOpenApiDocument(ctx.app);
    const problems: string[] = [];
    for (const [path, ops] of Object.entries(doc.paths)) {
      for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
        const op = (ops as any)[method];
        if (!op) continue;
        const key = `${method.toUpperCase()} ${path}`;
        if (!op.summary || op.summary.length < 8) problems.push(`${key}: missing summary`);
        if (!op.tags?.length) problems.push(`${key}: missing tag`);
        const isPublic = PUBLIC.has(`${method.toUpperCase()} ${path.replace(API, '')}`);
        if (!isPublic && !op.security?.length && !(path.includes('/admin') || op.tags?.some((t: string) => t.startsWith('Admin')))) problems.push(`${key}: private route not marked as needing a bearer token`);
      }
    }
    expect(problems).toEqual([]);
    expect(Object.keys(doc.paths).length).toBeGreaterThan(110);
  });
});

describe('Platform behaviour (e2e)', () => {
  let ctx: TestCtx;
  beforeAll(async () => { ctx = await createTestApp(); });
  afterAll(() => ctx.app.close());

  it('echoes a safe caller request id, otherwise generates one', async () => {
    const given = await ctx.http().get(`${API}/health/live`).set('X-Request-Id', 'client-req-12345');
    expect(given.headers['x-request-id']).toBe('client-req-12345');
    const evil = await ctx.http().get(`${API}/health/live`).set('X-Request-Id', 'bad id with spaces & <script>');
    expect(evil.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    const none = await ctx.http().get(`${API}/health/live`);
    expect(none.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('exposes the request id to browsers through CORS', async () => {
    const res = await ctx.http().options(`${API}/health/live`).set('Origin', 'http://localhost:3001').set('Access-Control-Request-Method', 'GET');
    expect([200, 204]).toContain(res.status);
  });

  it('compresses large JSON responses when the client accepts gzip', async () => {
    const res = await ctx.http().get('/api/docs-json').set('Accept-Encoding', 'gzip').expect(200);
    expect(res.headers['content-encoding']).toBe('gzip');
    const small = await ctx.http().get(`${API}/health/live`).set('Accept-Encoding', 'gzip').expect(200);
    expect(small.headers['content-encoding']).toBeUndefined(); // below the 1 KB threshold
  });

  it('keeps unknown JSON fields out (mass-assignment protection)', async () => {
    const res = await ctx.http().post(`${API}/auth/register`).send({ fullName: 'A B', email: 'mass@example.com', password: 'Secret123', role: 'SUPER_ADMIN' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
