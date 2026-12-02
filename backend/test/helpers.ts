import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { SMS_PROVIDER } from '../src/auth/sms/sms.provider';
import { PrismaService } from '../src/database/prisma.service';
import { NotificationsProcessor } from '../src/notifications/notifications.processor';
import { MaintenanceProcessor } from '../src/queue/maintenance.processor';
import { MAINTENANCE_QUEUE, NOTIFICATIONS_QUEUE } from '../src/queue/queues';
import { REDIS_CLIENT } from '../src/redis/redis.constants';

export interface TestCtx {
  app: INestApplication;
  prisma: PrismaService;
  redis: Redis;
  http: () => ReturnType<typeof request>;
}

export async function createTestApp(configure?: (b: ReturnType<typeof Test.createTestingModule>) => void): Promise<TestCtx> {
  const builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SMS_PROVIDER)
    .useValue({ send: async () => undefined });
  configure?.(builder);
  const app = (await builder.compile()).createNestApplication({ bufferLogs: true });
  configureApp(app);
  await app.init();
  await queuesReady(app);
  return { app, prisma: app.get(PrismaService), redis: app.get(REDIS_CLIENT), http: () => request(app.getHttpServer()) };
}

/**
 * BullMQ 5 throws an unhandled "Connection is closed" error if it is closed while still connecting.
 * Short suites can finish that fast (it failed CI), so wait for every queue and worker first.
 */
async function queuesReady(app: INestApplication): Promise<void> {
  await Promise.all([
    ...[MAINTENANCE_QUEUE, NOTIFICATIONS_QUEUE].map((name) => app.get<Queue>(getQueueToken(name)).waitUntilReady()),
    ...[MaintenanceProcessor, NotificationsProcessor].map((processor) => app.get(processor).worker.waitUntilReady()),
  ]);
}

/** Empties every table (except Prisma's migration table) and the test Redis DB. */
export async function resetState(ctx: TestCtx): Promise<void> {
  const tables = await ctx.prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) {
    // Event listeners (notifications, view counting...) may still be writing when the next test starts, which can
    // deadlock with TRUNCATE. Postgres aborts one side with 40P01; retrying is the documented remedy.
    const sql = `TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`;
    for (let attempt = 1; ; attempt++) {
      try {
        await ctx.prisma.$executeRawUnsafe(sql);
        break;
      } catch (e) {
        if (attempt >= 6 || !/40P01|deadlock/i.test(String(e))) throw e;
        await new Promise((r) => setTimeout(r, 100 * attempt));
      }
    }
  }
  // Keep BullMQ's keys: its workers are running and would trip over a flushed database.
  const keys: string[] = [];
  for await (const batch of ctx.redis.scanStream({ count: 500 })) keys.push(...(batch as string[]).filter((k) => !k.startsWith('bull:')));
  if (keys.length) await ctx.redis.del(...keys);
}

export const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

let counter = 0;
export async function signup(ctx: TestCtx, opts: { role?: 'USER' | 'MODERATOR' | 'ADMIN' | 'SUPER_ADMIN'; name?: string; verifiedPhone?: boolean } = {}) {
  const n = ++counter;
  const email = `user${n}-${Date.now()}@example.com`;
  const password = 'Secret123';
  const res = await ctx.http().post('/api/v1/auth/register').send({ fullName: opts.name ?? `User ${n}`, email, password }).expect(201);
  const { user, tokens } = res.body.data;
  if (opts.role || opts.verifiedPhone) {
    await ctx.prisma.user.update({
      where: { id: user.id },
      data: { ...(opts.role && { role: opts.role }), ...(opts.verifiedPhone && { phone: `+9230${String(10000000 + n).slice(-8)}`, phoneVerifiedAt: new Date() }) },
    });
  }
  return { id: user.id as string, email, password, token: tokens.accessToken as string, refreshToken: tokens.refreshToken as string };
}

// ---------------- marketplace fixtures ----------------
import sharp from 'sharp';

export async function seedCatalog(ctx: TestCtx) {
  const p = ctx.prisma;
  const country = await p.location.create({ data: { type: 'COUNTRY', name: 'Pakistan', slug: 'pakistan' } });
  const punjab = await p.location.create({ data: { type: 'PROVINCE', name: 'Punjab', slug: 'punjab', parentId: country.id } });
  const lahore = await p.location.create({ data: { type: 'CITY', name: 'Lahore', slug: 'lahore', parentId: punjab.id } });
  const johar = await p.location.create({ data: { type: 'AREA', name: 'Johar Town', slug: 'johar-town', parentId: lahore.id } });
  const vehicles = await p.category.create({ data: { name: 'Vehicles', slug: 'vehicles' } });
  const cars = await p.category.create({ data: { name: 'Cars', slug: 'cars', parentId: vehicles.id } });
  await p.categoryAttribute.createMany({
    data: [
      { categoryId: vehicles.id, key: 'year', label: 'Year', type: 'NUMBER', required: true, min: 1950, max: 2030 },
      { categoryId: vehicles.id, key: 'fuel_type', label: 'Fuel type', type: 'SELECT', options: ['Petrol', 'Diesel', 'CNG'] },
    ],
  });
  return { punjab, lahore, johar, vehicles, cars };
}

export const listingBody = (cat: Awaited<ReturnType<typeof seedCatalog>>, extra: object = {}) => ({
  title: 'Honda Civic 2020 excellent condition',
  description: 'Well maintained car, single owner, all documents clear and ready for transfer.',
  categoryId: cat.cars.id,
  price: 4500000,
  condition: 'USED',
  brand: 'Honda',
  attributes: { year: 2020, fuel_type: 'Petrol' },
  locationId: cat.johar.id,
  latitude: 31.469712,
  longitude: 74.272812,
  showPhone: true,
  ...extra,
});

export const makeJpeg = (w = 800, h = 600, color = '#cc3333') =>
  sharp({ create: { width: w, height: h, channels: 3, background: color } }).jpeg().toBuffer();

/** Full presign -> direct upload to storage -> confirm flow. Returns the confirmed image. */
export async function uploadImage(ctx: TestCtx, token: string, listingId: string, file?: Buffer, contentType = 'image/jpeg') {
  const buf = file ?? (await makeJpeg());
  const pre = await ctx.http().post(`/api/v1/listings/${listingId}/images/presign`).set(bearer(token)).send({ contentType, sizeBytes: buf.length }).expect(200);
  const { url, fields } = pre.body.data.upload;
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v as string);
  form.append('file', new Blob([new Uint8Array(buf)], { type: contentType }), 'photo');
  const up = await fetch(url, { method: 'POST', body: form });
  if (up.status >= 300) throw new Error(`storage upload failed: ${up.status} ${await up.text()}`);
  const res = await ctx.http().post(`/api/v1/listings/${listingId}/images/${pre.body.data.imageId}/confirm`).set(bearer(token));
  return { status: res.status, body: res.body, imageId: pre.body.data.imageId as string };
}

/** Polls until `fn` is true (or the timeout passes). Returns the last value. */
export async function until(fn: () => Promise<boolean> | boolean, ms = 4000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** An ACTIVE listing created through the API, then flipped to ACTIVE directly. */
export async function liveListing(ctx: TestCtx, cat: Awaited<ReturnType<typeof seedCatalog>>, seller: { token: string }, body: object = {}, patch: Record<string, unknown> = {}) {
  const res = await ctx.http().post('/api/v1/listings').set(bearer(seller.token)).send(listingBody(cat, body)).expect(201);
  const now = new Date();
  return ctx.prisma.listing.update({ where: { id: res.body.data.id }, data: { status: 'ACTIVE', publishedAt: now, expiresAt: new Date(now.getTime() + 30 * 86_400_000), ...patch } });
}
