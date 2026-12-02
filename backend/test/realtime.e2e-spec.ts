import { AddressInfo } from 'net';
import { io, Socket } from 'socket.io-client';
import { EMAIL_PROVIDER } from '../src/notifications/providers/email.provider';
import { PUSH_PROVIDER } from '../src/notifications/providers/push.provider';
import { SettingsService } from '../src/settings/settings.service';
import { bearer, createTestApp, liveListing, resetState, seedCatalog, signup, sleep, TestCtx, until } from './helpers';

type User = Awaited<ReturnType<typeof signup>>;

const pushes: { tokens: string[]; title: string }[] = [];
const fakePush = { send: async (tokens: string[], m: { title: string }) => { pushes.push({ tokens, title: m.title }); return { invalidTokens: [] }; } };

describe('Realtime (e2e)', () => {
  let ctx: TestCtx;
  let url: string;
  let cat: Awaited<ReturnType<typeof seedCatalog>>;
  let seller: User, buyer: User, stranger: User;
  let conv: string;
  const open: Socket[] = [];

  beforeAll(async () => {
    ctx = await createTestApp((b) => b.overrideProvider(PUSH_PROVIDER).useValue(fakePush).overrideProvider(EMAIL_PROVIDER).useValue({ send: async () => undefined }));
    await ctx.app.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${(ctx.app.getHttpServer().address() as AddressInfo).port}/ws`;
  });
  beforeEach(async () => {
    await resetState(ctx);
    ctx.app.get(SettingsService).invalidate();
    pushes.length = 0;
    cat = await seedCatalog(ctx);
    seller = await signup(ctx, { name: 'Seller' });
    buyer = await signup(ctx, { name: 'Buyer' });
    stranger = await signup(ctx, { name: 'Stranger' });
    const l = await liveListing(ctx, cat, seller);
    conv = (await ctx.http().post('/api/v1/conversations').set(bearer(buyer.token)).send({ listingId: l.id, body: 'Hello, still available?' }).expect(201)).body.data.conversation.id;
  });
  afterEach(() => { while (open.length) open.pop()!.disconnect(); });
  afterAll(() => ctx.app.close());

  /** Connects and resolves once the server says `ready` (or rejects with the handshake error). */
  const connect = (token: string, opts: { auth?: object; headers?: Record<string, string> } = {}) =>
    new Promise<Socket>((resolve, reject) => {
      const s = io(url, { transports: ['websocket'], reconnection: false, auth: opts.auth ?? { token }, extraHeaders: opts.headers });
      open.push(s);
      const timer = setTimeout(() => reject(new Error('connect timeout')), 4000);
      s.on('ready', () => { clearTimeout(timer); resolve(s); });
      s.on('connect_error', (e) => { clearTimeout(timer); reject(Object.assign(e, { data: (e as { data?: unknown }).data })); });
    });
  const emit = <T = any>(s: Socket, event: string, data: unknown): Promise<T> => s.timeout(4000).emitWithAck(event, data);
  const waitFor = <T = any>(s: Socket, event: string): Promise<T> => new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error(`no ${event}`)), 3000);
    s.once(event, (p) => { clearTimeout(timer); res(p); });
  });
  const collect = (s: Socket, event: string) => { const got: any[] = []; s.on(event, (p) => got.push(p)); return got; };

  describe('connecting', () => {
    it('rejects missing, malformed and revoked tokens during the handshake', async () => {
      await expect(connect('', { auth: {} })).rejects.toMatchObject({ message: 'Missing access token', data: { code: 'UNAUTHORIZED' } });
      await expect(connect('garbage')).rejects.toMatchObject({ data: { code: 'TOKEN_INVALID' } });
      await ctx.http().post('/api/v1/auth/logout').set(bearer(stranger.token)).expect(200);
      await expect(connect(stranger.token)).rejects.toMatchObject({ data: { code: 'TOKEN_INVALID' } });
    });

    it('rejects banned accounts', async () => {
      await ctx.prisma.user.update({ where: { id: buyer.id }, data: { status: 'BANNED' } });
      await expect(connect(buyer.token)).rejects.toBeDefined();
    });

    it('accepts a valid token in the auth payload or the Authorization header', async () => {
      const a = await connect(buyer.token);
      const b = await connect('', { auth: {}, headers: { Authorization: `Bearer ${seller.token}` } });
      expect(a.connected && b.connected).toBe(true);
    });

    it('disconnects sockets immediately when the session is logged out', async () => {
      const s = await connect(buyer.token);
      const closed = new Promise((r) => s.on('disconnect', r));
      await ctx.http().post('/api/v1/auth/logout').set(bearer(buyer.token)).expect(200);
      await expect(Promise.race([closed, sleep(3000).then(() => 'still open')])).resolves.not.toBe('still open');
    });

    it('limits open sockets per user', async () => {
      const sockets: Socket[] = [];
      for (let i = 0; i < 10; i++) sockets.push(await connect(buyer.token));
      const extra = io(url, { transports: ['websocket'], reconnection: false, auth: { token: buyer.token } });
      open.push(extra);
      const closed = await Promise.race([new Promise((r) => extra.on('disconnect', () => r('closed'))), sleep(3000).then(() => 'open')]);
      expect(closed).toBe('closed');
    });
  });

  describe('messaging', () => {
    it('delivers a message to the other participant and every device of the sender', async () => {
      const sellerSock = await connect(seller.token);
      const buyerSock = await connect(buyer.token);
      const buyerPhone = await connect(buyer.token);
      const toSeller = waitFor(sellerSock, 'message:new');
      const toBuyerPhone = waitFor(buyerPhone, 'message:new');

      const ack = await emit(buyerSock, 'message:send', { conversationId: conv, body: 'Can you do 4.2M?', clientMessageId: 'ws-client-0001' });
      expect(ack).toMatchObject({ ok: true, data: { duplicate: false, message: { senderId: buyer.id, body: 'Can you do 4.2M?', clientMessageId: 'ws-client-0001' } } });
      const evt = await toSeller;
      expect(evt.message).toMatchObject({ conversationId: conv, body: 'Can you do 4.2M?' });
      expect((await toBuyerPhone).message.id).toBe(ack.data.message.id);
      // it is persisted, and the seller's unread counter moved
      expect(await ctx.prisma.message.count({ where: { conversationId: conv } })).toBe(2);
      expect((await ctx.http().get(`/api/v1/conversations/${conv}`).set(bearer(seller.token))).body.data.unreadCount).toBe(2);
    });

    it('also delivers messages sent over REST', async () => {
      const sellerSock = await connect(seller.token);
      const got = waitFor(sellerSock, 'message:new');
      await ctx.http().post(`/api/v1/conversations/${conv}/messages`).set(bearer(buyer.token)).send({ body: 'sent over HTTP' }).expect(201);
      expect((await got).message.body).toBe('sent over HTTP');
    });

    it('is idempotent with clientMessageId', async () => {
      const buyerSock = await connect(buyer.token);
      const sellerSock = await connect(seller.token);
      const events = collect(sellerSock, 'message:new');
      const a = await emit(buyerSock, 'message:send', { conversationId: conv, body: 'once', clientMessageId: 'ws-client-0002' });
      const b = await emit(buyerSock, 'message:send', { conversationId: conv, body: 'once', clientMessageId: 'ws-client-0002' });
      expect(b.data).toMatchObject({ duplicate: true, message: { id: a.data.message.id } });
      await sleep(300);
      expect(events).toHaveLength(1);
    });

    it('validates payloads and reports errors in the ack instead of crashing', async () => {
      const s = await connect(buyer.token);
      expect(await emit(s, 'message:send', { conversationId: 'nope', body: 'x' })).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
      expect(await emit(s, 'message:send', { conversationId: conv, body: '' })).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
      expect(await emit(s, 'message:send', { conversationId: conv, body: 'x'.repeat(2001) })).toMatchObject({ ok: false });
      expect(await emit(s, 'message:send', { conversationId: conv, body: 'hi', admin: true })).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
      expect(await emit(s, 'message:send', null)).toMatchObject({ ok: false });
      expect(await emit(s, 'message:send', 'a string')).toMatchObject({ ok: false });
      expect(await emit(s, 'message:send', { conversationId: '00000000-0000-4000-8000-000000000000', body: 'hi' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
      expect(await ctx.prisma.message.count()).toBe(1);
      expect(await emit(s, 'message:send', { conversationId: conv, body: 'still works' })).toMatchObject({ ok: true });
    });

    it("never lets a stranger read, write into or spy on someone else's conversation", async () => {
      const s = await connect(stranger.token);
      const sellerSock = await connect(seller.token);
      const events = collect(sellerSock, 'message:new');
      const typing = collect(sellerSock, 'typing');
      const reads = collect(sellerSock, 'conversation:read');
      expect(await emit(s, 'message:send', { conversationId: conv, body: 'hi' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
      expect(await emit(s, 'message:read', { conversationId: conv })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
      expect(await emit(s, 'typing', { conversationId: conv, isTyping: true })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
      await sleep(200);
      expect(events.length + typing.length + reads.length).toBe(0);
    });

    it('applies the same rate limit as REST', async () => {
      await ctx.prisma.platformSetting.create({ data: { key: 'chat.messagesPerMinute', value: 3 } });
      ctx.app.get(SettingsService).invalidate();
      const s = await connect(buyer.token); // the opening message already counted as 1
      expect(await emit(s, 'message:send', { conversationId: conv, body: '2' })).toMatchObject({ ok: true });
      expect(await emit(s, 'message:send', { conversationId: conv, body: '3' })).toMatchObject({ ok: true });
      expect(await emit(s, 'message:send', { conversationId: conv, body: '4' })).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    });
  });

  describe('read receipts and typing', () => {
    it('tells the sender when the other side has read', async () => {
      const buyerSock = await connect(buyer.token);
      const sellerSock = await connect(seller.token);
      const seen = waitFor(buyerSock, 'conversation:read');
      const ack = await emit(sellerSock, 'message:read', { conversationId: conv });
      expect(ack).toMatchObject({ ok: true, data: { unreadMessages: 0 } });
      expect(await seen).toMatchObject({ conversationId: conv, readerId: seller.id });
      expect((await ctx.http().get(`/api/v1/conversations/${conv}`).set(bearer(seller.token))).body.data.unreadCount).toBe(0);
    });

    it('relays typing to the other participant only', async () => {
      const buyerSock = await connect(buyer.token);
      const sellerSock = await connect(seller.token);
      const own = collect(buyerSock, 'typing');
      const got = waitFor(sellerSock, 'typing');
      expect(await emit(buyerSock, 'typing', { conversationId: conv, isTyping: true })).toMatchObject({ ok: true });
      expect(await got).toEqual({ conversationId: conv, userId: buyer.id, isTyping: true });
      await sleep(150);
      expect(own).toHaveLength(0);
      expect(await emit(buyerSock, 'typing', { conversationId: conv, isTyping: 'yes' })).toMatchObject({ ok: false });
    });

    it('throttles typing floods', async () => {
      const buyerSock = await connect(buyer.token);
      const sellerSock = await connect(seller.token);
      const got = collect(sellerSock, 'typing');
      for (let i = 0; i < 20; i++) await emit(buyerSock, 'typing', { conversationId: conv, isTyping: true });
      await sleep(200);
      expect(got.length).toBeLessThanOrEqual(2);
    });
  });

  describe('notifications and push', () => {
    it('pushes in-app notifications over the socket', async () => {
      const s = await connect(seller.token);
      const got = waitFor(s, 'notification:new');
      const l = await ctx.prisma.listing.update({ where: { id: (await liveListing(ctx, cat, seller, { title: 'Review me please' })).id }, data: { status: 'PENDING_REVIEW' } });
      const admin = await signup(ctx, { role: 'MODERATOR' });
      await ctx.http().post(`/api/v1/admin/listings/${l.id}/approve`).set(bearer(admin.token)).expect(200);
      const evt = await got;
      expect(evt.notification).toMatchObject({ type: 'LISTING_APPROVED', title: 'Listing approved', data: { listingId: l.id } });
      expect(evt.notification.id).toBeDefined();
    });

    it('skips the push for chat messages while the recipient is online, and sends it when they are not', async () => {
      await ctx.http().post('/api/v1/devices').set(bearer(seller.token)).send({ token: 'fcm-token-sellerphone01', platform: 'IOS' }).expect(200);
      const sellerSock = await connect(seller.token);
      await ctx.http().post(`/api/v1/conversations/${conv}/messages`).set(bearer(buyer.token)).send({ body: 'while you are online' }).expect(201);
      await sleep(700);
      expect(pushes).toHaveLength(0);

      sellerSock.disconnect();
      await sleep(200);
      const l2 = await liveListing(ctx, cat, seller, { title: 'Second listing zzz', price: 1 });
      const conv2 = (await ctx.http().post('/api/v1/conversations').set(bearer(buyer.token)).send({ listingId: l2.id, body: 'while you are away' }).expect(201)).body.data.conversation.id;
      expect(conv2).toBeDefined();
      expect(await until(() => pushes.length === 1)).toBe(true);
      expect(pushes[0]).toMatchObject({ tokens: ['fcm-token-sellerphone01'], title: 'Buyer' });
    });
  });
});
