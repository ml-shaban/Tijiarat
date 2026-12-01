import { BadRequestException, HttpException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Conversation, Message, Prisma } from '@prisma/client';
import Redis from 'ioredis';
import { ErrorCode } from '../common/constants/error-codes';
import { DomainEvents } from '../common/events/domain-events.service';
import { Paginated } from '../common/utils/paginated';
import { pageMeta } from '../common/utils/pagination.dto';
import { BlocksService } from '../blocks/blocks.service';
import { PrismaService } from '../database/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { SettingsService } from '../settings/settings.service';
import { STORAGE_PROVIDER, StorageProvider } from '../uploads/storage.provider';
import { ListConversationsDto, ListMessagesDto, StartConversationDto } from './dto/chat.dto';
import { decodeCursor, encodeCursor } from './cursor';

const PREVIEW_LEN = 120;
const DAY_MS = 86_400_000;
const OK_ACCOUNT = ['ACTIVE', 'SUSPENDED'];

const INCLUDE = {
  listing: { select: { id: true, slug: true, title: true, price: true, currency: true, status: true, deletedAt: true, allowChat: true, images: { where: { status: 'READY' as const }, orderBy: [{ isCover: 'desc' as const }, { position: 'asc' as const }], take: 1, select: { thumbKey: true } } } },
  buyer: { select: { id: true, fullName: true, avatarUrl: true, status: true, deletedAt: true } },
  seller: { select: { id: true, fullName: true, avatarUrl: true, status: true, deletedAt: true } },
} satisfies Prisma.ConversationInclude;
type FullConversation = Prisma.ConversationGetPayload<{ include: typeof INCLUDE }>;

const fail = (status: number, code: ErrorCode, message: string) => new HttpException({ message, code, details: [] }, status);
const preview = (body: string) => body.replace(/\s+/g, ' ').trim().slice(0, PREVIEW_LEN);

export const messageDto = (m: Pick<Message, 'id' | 'conversationId' | 'senderId' | 'body' | 'clientMessageId' | 'createdAt'>) => ({
  id: m.id, conversationId: m.conversationId, senderId: m.senderId, body: m.body, clientMessageId: m.clientMessageId, createdAt: m.createdAt,
});

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly events: DomainEvents,
    private readonly blocks: BlocksService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  // ------------------------------------------------------------------ start / send

  /** Opens (or reuses) the chat between the caller and the listing's seller, then sends the first message. */
  async start(userId: string, dto: StartConversationDto) {
    const listing = await this.prisma.listing.findFirst({
      where: { id: dto.listingId, deletedAt: null, status: 'ACTIVE', OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      select: { id: true, sellerId: true, allowChat: true, seller: { select: { status: true, deletedAt: true } } },
    });
    if (!listing || !OK_ACCOUNT.includes(listing.seller.status) || listing.seller.deletedAt) throw new NotFoundException({ message: 'Listing not found', code: ErrorCode.NOT_FOUND });
    if (listing.sellerId === userId) throw new BadRequestException({ message: 'You cannot message yourself about your own listing', code: ErrorCode.BAD_REQUEST });
    if (!listing.allowChat) throw fail(403, ErrorCode.FORBIDDEN, 'The seller does not accept chat messages for this listing');
    await this.blocks.assertNotBlocked(userId, listing.sellerId);

    let conversation = await this.prisma.conversation.findUnique({ where: { listingId_buyerId: { listingId: listing.id, buyerId: userId } }, select: { id: true } });
    if (!conversation) {
      const created = await this.prisma.conversation.count({ where: { buyerId: userId, createdAt: { gte: new Date(Date.now() - DAY_MS) } } });
      if (created >= (await this.settings.get('chat.newConversationsPerDay'))) throw fail(429, ErrorCode.RATE_LIMITED, 'You have started too many conversations today. Please try again tomorrow.');
      try {
        conversation = await this.prisma.conversation.create({ data: { listingId: listing.id, buyerId: userId, sellerId: listing.sellerId, lastMessagePreview: '' }, select: { id: true } });
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
        conversation = await this.prisma.conversation.findUniqueOrThrow({ where: { listingId_buyerId: { listingId: listing.id, buyerId: userId } }, select: { id: true } });
      }
    }
    const { message } = await this.send(userId, conversation.id, dto.body, dto.clientMessageId);
    return { conversation: await this.get(userId, conversation.id), message };
  }

  async send(userId: string, conversationId: string, body: string, clientMessageId?: string): Promise<{ message: ReturnType<typeof messageDto>; duplicate: boolean }> {
    const c = await this.participant(conversationId, userId);
    const me = c.buyerId === userId ? c.buyer : c.seller;
    const other = c.buyerId === userId ? c.seller : c.buyer;
    if (me.status !== 'ACTIVE') throw fail(403, ErrorCode.ACCOUNT_RESTRICTED, 'Your account is restricted and cannot send messages');
    if (c.listing.deletedAt || c.listing.status === 'REMOVED') throw fail(409, ErrorCode.INVALID_STATE, 'This listing is no longer available');
    if (!OK_ACCOUNT.includes(other.status) || other.deletedAt) throw fail(409, ErrorCode.INVALID_STATE, 'This user is no longer available');
    if (!c.listing.allowChat && userId === c.buyerId) throw fail(403, ErrorCode.FORBIDDEN, 'The seller does not accept chat messages for this listing');
    await this.blocks.assertNotBlocked(userId, other.id);

    // Retrying a send with the same client id returns the original instead of duplicating it.
    if (clientMessageId) {
      const prior = await this.prisma.message.findUnique({ where: { conversationId_senderId_clientMessageId: { conversationId, senderId: userId, clientMessageId } } });
      if (prior) return { message: messageDto(prior), duplicate: true };
    }
    await this.assertRate(userId);

    const asBuyer = c.buyerId === userId;
    const now = new Date();
    let message: Message;
    try {
      message = await this.prisma.$transaction(async (tx) => {
        const m = await tx.message.create({ data: { conversationId, senderId: userId, body, clientMessageId } });
        await tx.conversation.update({
          where: { id: conversationId },
          data: {
            lastMessageAt: m.createdAt, lastMessagePreview: preview(body), lastMessageSenderId: userId,
            // the sender has obviously read everything; the recipient gets one more unread and the chat resurfaces
            ...(asBuyer
              ? { buyerUnread: 0, buyerLastReadAt: now, buyerArchivedAt: null, sellerUnread: { increment: 1 }, sellerArchivedAt: null }
              : { sellerUnread: 0, sellerLastReadAt: now, sellerArchivedAt: null, buyerUnread: { increment: 1 }, buyerArchivedAt: null }),
          },
        });
        return m;
      });
    } catch (e) {
      if (clientMessageId && e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const prior = await this.prisma.message.findUnique({ where: { conversationId_senderId_clientMessageId: { conversationId, senderId: userId, clientMessageId } } });
        if (prior) return { message: messageDto(prior), duplicate: true };
      }
      throw e;
    }
    this.events.emit('message.created', { messageId: message.id, conversationId, senderId: userId, recipientId: other.id, listingId: c.listingId, senderName: me.fullName, preview: preview(body), message: messageDto(message) });
    return { message: messageDto(message), duplicate: false };
  }

  private async assertRate(userId: string) {
    const limit = await this.settings.get('chat.messagesPerMinute');
    const key = `rl:chat:${userId}`;
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, 60);
    if (n > limit) throw fail(429, ErrorCode.RATE_LIMITED, 'You are sending messages too fast. Please slow down.');
  }

  // ------------------------------------------------------------------ reads

  async list(userId: string, q: ListConversationsDto) {
    const mineBuying: Prisma.ConversationWhereInput = { buyerId: userId, buyerArchivedAt: q.archived ? { not: null } : null };
    const mineSelling: Prisma.ConversationWhereInput = { sellerId: userId, sellerArchivedAt: q.archived ? { not: null } : null };
    const where: Prisma.ConversationWhereInput = { OR: q.role === 'buying' ? [mineBuying] : q.role === 'selling' ? [mineSelling] : [mineBuying, mineSelling], listing: { deletedAt: null } };
    const [rows, total] = await Promise.all([
      this.prisma.conversation.findMany({ where, include: INCLUDE, orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }], skip: q.skip, take: q.limit }),
      this.prisma.conversation.count({ where }),
    ]);
    return new Paginated(rows.map((c) => this.view(c, userId)), pageMeta(q, total));
  }

  async get(userId: string, id: string) {
    return this.view(await this.participant(id, userId), userId);
  }

  /** Oldest -> newest within the page; `meta.nextCursor` pages further back in time. */
  async messages(userId: string, conversationId: string, q: ListMessagesDto) {
    await this.participant(conversationId, userId);
    let keyset: Prisma.MessageWhereInput = {};
    if (q.before) {
      const cur = decodeCursor(q.before);
      if (!cur) throw new BadRequestException({ message: 'Invalid cursor', code: ErrorCode.VALIDATION_ERROR });
      keyset = { OR: [{ createdAt: { lt: cur.at } }, { createdAt: cur.at, id: { lt: cur.id } }] };
    }
    const rows = await this.prisma.message.findMany({ where: { conversationId, ...keyset }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.limit + 1 });
    const more = rows.length > q.limit;
    const page = rows.slice(0, q.limit);
    const oldest = page[page.length - 1];
    return new Paginated(page.reverse().map(messageDto), { limit: q.limit, nextCursor: more && oldest ? encodeCursor({ at: oldest.createdAt, id: oldest.id }) : null });
  }

  async unreadTotal(userId: string) {
    const [asBuyer, asSeller, buyerChats, sellerChats] = await Promise.all([
      this.prisma.conversation.aggregate({ where: { buyerId: userId, buyerArchivedAt: null }, _sum: { buyerUnread: true } }),
      this.prisma.conversation.aggregate({ where: { sellerId: userId, sellerArchivedAt: null }, _sum: { sellerUnread: true } }),
      this.prisma.conversation.count({ where: { buyerId: userId, buyerArchivedAt: null, buyerUnread: { gt: 0 } } }),
      this.prisma.conversation.count({ where: { sellerId: userId, sellerArchivedAt: null, sellerUnread: { gt: 0 } } }),
    ]);
    return { unreadMessages: (asBuyer._sum.buyerUnread ?? 0) + (asSeller._sum.sellerUnread ?? 0), unreadConversations: buyerChats + sellerChats };
  }

  // ------------------------------------------------------------------ state changes

  async markRead(userId: string, conversationId: string) {
    const c = await this.participant(conversationId, userId);
    const now = new Date();
    const buyer = c.buyerId === userId;
    await this.prisma.conversation.update({ where: { id: conversationId }, data: buyer ? { buyerUnread: 0, buyerLastReadAt: now } : { sellerUnread: 0, sellerLastReadAt: now } });
    this.events.emit('conversation.read', { conversationId, readerId: userId, otherUserId: buyer ? c.sellerId : c.buyerId, readAt: now });
    return this.unreadTotal(userId);
  }

  async setArchived(userId: string, conversationId: string, archived: boolean) {
    const c = await this.participant(conversationId, userId);
    const at = archived ? new Date() : null;
    await this.prisma.conversation.update({ where: { id: conversationId }, data: c.buyerId === userId ? { buyerArchivedAt: at } : { sellerArchivedAt: at } });
    return { archived };
  }

  /** The conversation, or 404 (never 403: existence of other people's chats is not revealed). */
  async participant(id: string, userId: string): Promise<FullConversation> {
    const c = await this.prisma.conversation.findFirst({ where: { id, OR: [{ buyerId: userId }, { sellerId: userId }] }, include: INCLUDE });
    if (!c) throw new NotFoundException({ message: 'Conversation not found', code: ErrorCode.NOT_FOUND });
    return c;
  }

  /** Both participant ids, for the realtime layer's authorization checks. */
  async participantIds(id: string, userId: string): Promise<{ otherUserId: string } | null> {
    const c: Pick<Conversation, 'buyerId' | 'sellerId'> | null = await this.prisma.conversation.findFirst({ where: { id, OR: [{ buyerId: userId }, { sellerId: userId }] }, select: { buyerId: true, sellerId: true } });
    return c ? { otherUserId: c.buyerId === userId ? c.sellerId : c.buyerId } : null;
  }

  private view(c: FullConversation, userId: string) {
    const buyer = c.buyerId === userId;
    const other = buyer ? c.seller : c.buyer;
    const cover = c.listing.images[0]?.thumbKey;
    return {
      id: c.id,
      role: buyer ? 'buyer' : 'seller',
      listing: {
        id: c.listing.id, slug: c.listing.slug, title: c.listing.title, price: Number(c.listing.price), currency: c.listing.currency,
        status: c.listing.status, available: !c.listing.deletedAt && c.listing.status !== 'REMOVED', coverImage: cover ? this.storage.publicUrl(cover) : null,
      },
      otherUser: { id: other.id, fullName: other.fullName, avatarUrl: other.avatarUrl },
      lastMessage: c.lastMessagePreview ? { preview: c.lastMessagePreview, senderId: c.lastMessageSenderId, at: c.lastMessageAt } : null,
      unreadCount: buyer ? c.buyerUnread : c.sellerUnread,
      otherLastReadAt: buyer ? c.sellerLastReadAt : c.buyerLastReadAt,
      archived: !!(buyer ? c.buyerArchivedAt : c.sellerArchivedAt),
      createdAt: c.createdAt,
    };
  }
}
