import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainEvents } from '../common/events/domain-events.service';
import { PrismaService } from '../database/prisma.service';
import { NotificationsService } from './notifications.service';
import { texts } from './notification-types';

const FAN_OUT_LIMIT = 1000;

/** Turns domain events into notifications. This is the only place that knows which event notifies whom. */
@Injectable()
export class NotificationsListener implements OnModuleInit {
  constructor(
    private readonly events: DomainEvents,
    private readonly notifications: NotificationsService,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit() {
    const e = this.events;
    const n = this.notifications;

    e.on('listing.approved', (p) => n.notify({ userId: p.sellerId, type: 'LISTING_APPROVED', ...texts.approved(p.title), data: { listingId: p.listingId } }));
    e.on('listing.rejected', (p) => n.notify({ userId: p.sellerId, type: 'LISTING_REJECTED', ...texts.rejected(p.title, p.reason), data: { listingId: p.listingId } }));
    e.on('listing.removed', (p) => n.notify({ userId: p.sellerId, type: 'LISTING_REMOVED', ...texts.removed(p.title, p.reason), data: { listingId: p.listingId } }));
    e.on('listing.expired', (p) => n.notify({ userId: p.sellerId, type: 'LISTING_EXPIRED', ...texts.expired(p.title), data: { listingId: p.listingId } }));

    // Seller: someone saved the listing. De-duplicated per (listing, user) for a day so favorite/unfavorite loops cannot spam.
    e.on('favorite.added', async (p) => {
      const l = await this.prisma.listing.findUnique({ where: { id: p.listingId }, select: { title: true } });
      if (l) await n.notify({ userId: p.sellerId, type: 'LISTING_FAVORITED', ...texts.favorited(l.title), data: { listingId: p.listingId }, dedupeKey: `${p.listingId}:${p.userId}`, dedupeSeconds: 86_400 });
    });

    // Everyone who saved the listing.
    e.on('listing.priceChanged', async (p) => {
      if (p.newPrice >= p.oldPrice) return; // only drops are interesting
      await n.notifyMany((await this.favoriters(p.listingId)).map((userId) => ({
        userId, type: 'FAVORITE_PRICE_DROP' as const, ...texts.priceDrop(p.title, p.oldPrice, p.newPrice, p.currency), data: { listingId: p.listingId },
      })));
    });
    e.on('listing.sold', async (p) => {
      await n.notifyMany((await this.favoriters(p.listingId)).map((userId) => ({
        userId, type: 'FAVORITE_SOLD' as const, ...texts.soldFavorite(p.title), data: { listingId: p.listingId },
      })));
    });

    // Trust & safety. SYSTEM notifications cannot be muted.
    e.on('user.warned', (p) => n.notify({ userId: p.userId, type: 'SYSTEM', ...texts.warned(p.reason), data: { kind: 'warning' } }));
    e.on('user.suspended', (p) => n.notify({ userId: p.userId, type: 'SYSTEM', ...texts.suspended(p.reason, p.until), data: { kind: 'suspension' } }));
    e.on('report.resolved', (p) => n.notify({ userId: p.reporterId, type: 'SYSTEM', ...texts.reportResolved(p.status === 'DISMISSED'), data: { kind: 'report', reportId: p.reportId } }));
    e.on('review.created', (p) => n.notify({ userId: p.revieweeId, type: 'REVIEW_RECEIVED', ...texts.reviewReceived(p.rating, p.listingTitle), data: { reviewId: p.reviewId, listingId: p.listingId } }));

    // Chat: push only (while offline), at most one push per conversation per 20 s.
    e.on('message.created', (p) => n.notify({
      userId: p.recipientId, type: 'NEW_MESSAGE', ...texts.newMessage(p.senderName, p.preview),
      data: { conversationId: p.conversationId, listingId: p.listingId, messageId: p.messageId },
      dedupeKey: `${p.conversationId}:${p.recipientId}`, dedupeSeconds: 20,
    }));
  }

  private async favoriters(listingId: string): Promise<string[]> {
    const rows = await this.prisma.favorite.findMany({ where: { listingId }, select: { userId: true }, take: FAN_OUT_LIMIT });
    return rows.map((r) => r.userId);
  }
}
