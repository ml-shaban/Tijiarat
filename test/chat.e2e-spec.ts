import { DomainEvents } from '../src/common/events/domain-events.service';
import { SettingsService } from '../src/settings/settings.service';
import { bearer, createTestApp, liveListing, resetState, seedCatalog, signup, TestCtx } from './helpers';

type User = Awaited<ReturnType<typeof signup>>;

describe('Chat (e2e)', () => {
  let ctx: TestCtx;
  let cat: Awaited<ReturnType<typeof seedCatalog>>;
  let seller: User, buyer: User, stranger: User;

  beforeAll(async () => { ctx = await createTestApp(); });
  beforeEach(async () => {
    await resetState(ctx);
    ctx.app.get(SettingsService).invalidate();
    cat = await seedCatalog(ctx);
    seller = await signup(ctx, { name: 'Seller' });
    buyer = await signup(ctx, { name: 'Buyer' });
    stranger = await signup(ctx, { name: 'Stranger' });
  });
  afterAll(() => ctx.app.close());

  const setting = async (key: string, value: unknown) => {
    await ctx.prisma.platformSetting.upsert({ where: { key }, update: { value: value as any }, create: { key, value: value as any } });
    ctx.app.get(SettingsService).invalidate();
  };
  const listing = (body: object = {}, patch: Record<string, unknown> = {}) => liveListing(ctx, cat, seller, body, patch);
  const start = (who: User, listingId: string, body = 'Is this still available?', extra: object = {}) =>
    ctx.http().post('/api/v1/conversations').set(bearer(who.token)).send({ listingId, body, ...extra });
  const send = (who: User, convId: string, body: string, extra: object = {}) =>
    ctx.http().post(`/api/v1/conversations/${convId}/messages`).set(bearer(who.token)).send({ body, ...extra });
  const get = (who: User, path: string) => ctx.http().get(`/api/v1/conversations${path}`).set(bearer(who.token));
  const post = (who: User, path: string) => ctx.http().post(`/api/v1/conversations${path}`).set(bearer(who.token));
  const opened = async (body?: string) => {
    const l = await listing();
    const res = await start(buyer, l.id, body).expect(201);
    return { l, conv: res.body.data.conversation as { id: string }, msg: res.body.data.message as { id: string } };
  };

  describe('starting a conversation', () => {
    it('creates the conversation and the first message', async () => {
      const l = await listing();
      const res = await start(buyer, l.id).expect(201);
      const { conversation, message } = res.body.data;
      expect(message).toMatchObject({ senderId: buyer.id, body: 'Is this still available?' });
      expect(conversation).toMatchObject({
        role: 'buyer', unreadCount: 0, archived: false,
        otherUser: { id: seller.id, fullName: 'Seller' },
        listing: { id: l.id, title: l.title, price: 4500000, available: true, status: 'ACTIVE' },
        lastMessage: { preview: 'Is this still available?', senderId: buyer.id },
      });
      const sellerView = (await get(seller, `/${conversation.id}`).expect(200)).body.data;
      expect(sellerView).toMatchObject({ role: 'seller', unreadCount: 1, otherUser: { id: buyer.id } });
    });

    it('reuses the conversation for the same buyer and listing', async () => {
      const { l, conv } = await opened();
      const again = await start(buyer, l.id, 'One more question').expect(201);
      expect(again.body.data.conversation.id).toBe(conv.id);
      expect(await ctx.prisma.conversation.count()).toBe(1);
      expect(await ctx.prisma.message.count()).toBe(2);
    });

    it('gives each buyer their own conversation', async () => {
      const l = await listing();
      const a = (await start(buyer, l.id).expect(201)).body.data.conversation.id;
      const b = (await start(stranger, l.id).expect(201)).body.data.conversation.id;
      expect(a).not.toBe(b);
    });

    it('survives concurrent starts without duplicate conversations', async () => {
      const l = await listing();
      const rs = await Promise.all(Array.from({ length: 5 }, (_, i) => start(buyer, l.id, `Hello ${i}`)));
      expect(rs.every((r) => r.status === 201)).toBe(true);
      expect(await ctx.prisma.conversation.count()).toBe(1);
      expect(await ctx.prisma.message.count()).toBe(5);
    });

    it('enforces the rules', async () => {
      const l = await listing();
      await ctx.http().post('/api/v1/conversations').send({ listingId: l.id, body: 'hi there' }).expect(401);
      await start(seller, l.id).expect(400); // own listing
      await start(buyer, '00000000-0000-4000-8000-000000000000').expect(404);
      for (const status of ['DRAFT', 'PENDING_REVIEW', 'SOLD', 'ARCHIVED', 'REMOVED', 'EXPIRED'] as const) {
        const h = await listing({ title: `Hidden ${status} listing` }, { status });
        await start(buyer, h.id).expect(404);
      }
      await start(buyer, (await listing({ title: 'Deleted listing here' }, { deletedAt: new Date() })).id).expect(404);
      await start(buyer, (await listing({ title: 'Expired by date here' }, { expiresAt: new Date(Date.now() - 1000) })).id).expect(404);
      await start(buyer, (await listing({ title: 'No chat allowed here', allowChat: false })).id).expect(403);
      const banned = await signup(ctx);
      const bl = await liveListing(ctx, cat, banned, { title: 'Banned seller listing' });
      await ctx.prisma.user.update({ where: { id: banned.id }, data: { status: 'BANNED' } });
      await start(buyer, bl.id).expect(404);
      expect(await ctx.prisma.conversation.count()).toBe(0);
    });

    it('stops suspended users from sending', async () => {
      const l = await listing();
      await ctx.prisma.user.update({ where: { id: buyer.id }, data: { status: 'SUSPENDED' } });
      await start(buyer, l.id).expect(403);
    });

    it('validates the body', async () => {
      const l = await listing();
      await start(buyer, l.id, '').expect(400);
      await start(buyer, l.id, 'x'.repeat(2001)).expect(400);
      await start(buyer, l.id, '<b></b>').expect(400); // nothing left after sanitising
      await start(buyer, 'nope').expect(400);
      await start(buyer, l.id, 'hello there', { clientMessageId: 'bad id!' }).expect(400);
      await start(buyer, l.id, 'hello there', { extra: 1 }).expect(400);
    });

    it('strips HTML from messages', async () => {
      const l = await listing();
      const res = await start(buyer, l.id, 'Hi <script>alert(1)</script><b>there</b>').expect(201);
      expect(res.body.data.message.body).toBe('Hi alert(1)there');
    });

    it('limits new conversations per day', async () => {
      await setting('chat.newConversationsPerDay', 2);
      const ls = [await listing({ title: 'First listing aaa' }), await listing({ title: 'Second listing bbb', price: 1 }), await listing({ title: 'Third listing ccc', price: 2 })];
      await start(buyer, ls[0].id).expect(201);
      await start(buyer, ls[1].id).expect(201);
      await start(buyer, ls[2].id).expect(429);
      await start(buyer, ls[0].id, 'existing chats are not limited').expect(201);
    });
  });

  describe('messages', () => {
    it('lets both sides talk, with exact unread counters', async () => {
      const { conv } = await opened('First');
      await send(buyer, conv.id, 'Second').expect(201);
      await send(buyer, conv.id, 'Third').expect(201);
      expect((await get(seller, `/${conv.id}`)).body.data.unreadCount).toBe(3);
      expect((await get(buyer, `/${conv.id}`)).body.data.unreadCount).toBe(0);
      expect((await get(seller, '/unread-count')).body.data).toEqual({ unreadMessages: 3, unreadConversations: 1 });

      await send(seller, conv.id, 'Yes it is').expect(201); // replying marks the seller's side as read
      expect((await get(seller, `/${conv.id}`)).body.data.unreadCount).toBe(0);
      expect((await get(buyer, `/${conv.id}`)).body.data).toMatchObject({ unreadCount: 1, lastMessage: { preview: 'Yes it is', senderId: seller.id } });
      expect((await get(buyer, '/unread-count')).body.data).toEqual({ unreadMessages: 1, unreadConversations: 1 });
    });

    it('marks as read and shows the other side when', async () => {
      const { conv } = await opened();
      expect((await get(buyer, `/${conv.id}`)).body.data.otherLastReadAt).toBeNull();
      const res = await post(seller, `/${conv.id}/read`).expect(200);
      expect(res.body.data).toEqual({ unreadMessages: 0, unreadConversations: 0 });
      const buyerView = (await get(buyer, `/${conv.id}`)).body.data;
      expect(buyerView.otherLastReadAt).not.toBeNull();
      expect((await get(seller, `/${conv.id}`)).body.data.unreadCount).toBe(0);
    });

    it('is idempotent with clientMessageId, even under concurrency', async () => {
      const { conv } = await opened();
      const a = await send(buyer, conv.id, 'Retry me', { clientMessageId: 'client-msg-0001' }).expect(201);
      const b = await send(buyer, conv.id, 'Retry me', { clientMessageId: 'client-msg-0001' }).expect(201);
      expect(b.body.data.id).toBe(a.body.data.id);
      const burst = await Promise.all(Array.from({ length: 6 }, () => send(buyer, conv.id, 'Burst', { clientMessageId: 'client-msg-0002' })));
      expect(new Set(burst.map((r) => r.body.data.id)).size).toBe(1);
      expect(await ctx.prisma.message.count({ where: { conversationId: conv.id } })).toBe(3); // first + 2 unique client ids
      expect((await get(seller, `/${conv.id}`)).body.data.unreadCount).toBe(3);
      // the same client id from the other side is a different message
      await send(seller, conv.id, 'Mine', { clientMessageId: 'client-msg-0001' }).expect(201);
    });

    it('emits message.created once per real message', async () => {
      const { conv } = await opened();
      const seen: string[] = [];
      ctx.app.get(DomainEvents).on('message.created', (p) => seen.push(`${p.senderId === buyer.id}:${p.recipientId === seller.id}:${p.senderName}`));
      await send(buyer, conv.id, 'one', { clientMessageId: 'client-msg-0003' });
      await send(buyer, conv.id, 'one', { clientMessageId: 'client-msg-0003' });
      expect(seen).toEqual(['true:true:Buyer']);
    });

    it('pages backwards with a stable cursor', async () => {
      const { conv } = await opened('m1');
      for (let i = 2; i <= 7; i++) await send(buyer, conv.id, `m${i}`).expect(201);
      const page1 = (await get(buyer, `/${conv.id}/messages?limit=3`).expect(200)).body;
      expect(page1.data.map((m: any) => m.body)).toEqual(['m5', 'm6', 'm7']);
      expect(page1.meta.nextCursor).toEqual(expect.any(String));
      await send(seller, conv.id, 'm8').expect(201); // new messages do not shift older pages
      const page2 = (await get(buyer, `/${conv.id}/messages?limit=3&before=${page1.meta.nextCursor}`).expect(200)).body;
      expect(page2.data.map((m: any) => m.body)).toEqual(['m2', 'm3', 'm4']);
      const page3 = (await get(buyer, `/${conv.id}/messages?limit=3&before=${page2.meta.nextCursor}`).expect(200)).body;
      expect(page3.data.map((m: any) => m.body)).toEqual(['m1']);
      expect(page3.meta.nextCursor).toBeNull();
      await get(buyer, `/${conv.id}/messages?before=garbage`).expect(400);
      await get(buyer, `/${conv.id}/messages?limit=500`).expect(400);
    });

    it('keeps conversations private to their two participants', async () => {
      const { conv } = await opened();
      await get(stranger, `/${conv.id}`).expect(404);
      await get(stranger, `/${conv.id}/messages`).expect(404);
      await send(stranger, conv.id, 'let me in').expect(404);
      await post(stranger, `/${conv.id}/read`).expect(404);
      await post(stranger, `/${conv.id}/archive`).expect(404);
      await get(buyer, '/not-a-uuid').expect(400);
      await get(buyer, '/00000000-0000-4000-8000-000000000000').expect(404);
      expect((await get(stranger, '')).body.data).toHaveLength(0);
      await ctx.http().get('/api/v1/conversations').expect(401);
    });

    it('rate-limits message sending', async () => {
      await setting('chat.messagesPerMinute', 3);
      const { conv } = await opened('1'); // counts as 1
      await send(buyer, conv.id, '2').expect(201);
      await send(buyer, conv.id, '3').expect(201);
      await send(buyer, conv.id, '4').expect(429);
      await send(seller, conv.id, 'other users are unaffected').expect(201);
    });
  });

  describe('listing conversations', () => {
    it('lists newest activity first, filtered by role', async () => {
      const mine = await liveListing(ctx, cat, buyer, { title: 'Buyers own listing here' });
      const l1 = await listing({ title: 'Listing one alpha' });
      const l2 = await listing({ title: 'Listing two beta', price: 5 });
      const c1 = (await start(buyer, l1.id, 'about one').expect(201)).body.data.conversation.id;
      const c2 = (await start(buyer, l2.id, 'about two').expect(201)).body.data.conversation.id;
      const c3 = (await start(stranger, mine.id, 'about buyers listing').expect(201)).body.data.conversation.id;

      let res = await get(buyer, '').expect(200);
      expect(res.body.data.map((c: any) => c.id)).toEqual([c3, c2, c1]);
      expect(res.body.meta).toMatchObject({ total: 3 });
      expect((await get(buyer, '?role=buying')).body.data.map((c: any) => c.id)).toEqual([c2, c1]);
      expect((await get(buyer, '?role=selling')).body.data.map((c: any) => c.id)).toEqual([c3]);
      expect((await get(buyer, '?role=selling')).body.data[0]).toMatchObject({ role: 'seller', unreadCount: 1 });

      await send(buyer, c1, 'bump').expect(201);
      res = await get(buyer, '?limit=1&page=1').expect(200);
      expect(res.body.data[0].id).toBe(c1);
      expect((await get(buyer, '?role=nope')).status).toBe(400);
    });

    it('archives per user and resurfaces on new messages', async () => {
      const { conv } = await opened();
      await post(buyer, `/${conv.id}/archive`).expect(200);
      expect((await get(buyer, '')).body.data).toHaveLength(0);
      expect((await get(buyer, '?archived=true')).body.data).toHaveLength(1);
      expect((await get(buyer, `/${conv.id}`)).body.data.archived).toBe(true);
      expect((await get(seller, '')).body.data).toHaveLength(1); // the seller still sees it

      await post(seller, `/${conv.id}/archive`).expect(200);
      expect((await get(seller, '/unread-count')).body.data.unreadMessages).toBe(0); // archived chats do not count
      await send(seller, conv.id, 'Still there?').expect(201);
      expect((await get(buyer, '')).body.data).toHaveLength(1); // incoming message brought it back
      expect((await get(buyer, '/unread-count')).body.data.unreadMessages).toBe(1);

      await ctx.http().delete(`/api/v1/conversations/${conv.id}/archive`).set(bearer(seller.token)).expect(200);
      expect((await get(seller, '')).body.data).toHaveLength(1);
    });
  });

  describe('when things change around a conversation', () => {
    it('blocks sending (not reading) once the listing is removed, and hides deleted listings', async () => {
      const { l, conv } = await opened();
      await ctx.prisma.listing.update({ where: { id: l.id }, data: { status: 'REMOVED' } });
      await send(buyer, conv.id, 'hello?').expect(409);
      await send(seller, conv.id, 'hello?').expect(409);
      expect((await get(buyer, `/${conv.id}/messages`).expect(200)).body.data).toHaveLength(1);
      expect((await get(buyer, `/${conv.id}`)).body.data.listing).toMatchObject({ available: false, status: 'REMOVED' });

      await ctx.prisma.listing.update({ where: { id: l.id }, data: { deletedAt: new Date() } });
      expect((await get(buyer, '')).body.data).toHaveLength(0);
    });

    it('still allows chatting after the listing is sold', async () => {
      const { l, conv } = await opened();
      await ctx.prisma.listing.update({ where: { id: l.id }, data: { status: 'SOLD' } });
      await send(buyer, conv.id, 'Is the receipt available?').expect(201);
    });

    it('blocks sending to a banned user', async () => {
      const { conv } = await opened();
      await ctx.prisma.user.update({ where: { id: seller.id }, data: { status: 'BANNED' } });
      await send(buyer, conv.id, 'hello?').expect(409);
    });
  });
});
