import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { EventEmitter } from 'events';

/** Events other modules can react to. Phase 5 (notifications) subscribes here. */
export interface DomainEventMap {
  'favorite.added': { userId: string; listingId: string; sellerId: string };
  'favorite.removed': { userId: string; listingId: string; sellerId: string };
  'listing.approved': { listingId: string; sellerId: string; title: string };
  'listing.rejected': { listingId: string; sellerId: string; title: string; reason: string };
  'listing.removed': { listingId: string; sellerId: string; title: string; reason: string };
  'listing.expired': { listingId: string; sellerId: string; title: string };
  'listing.sold': { listingId: string; sellerId: string; title: string };
  'listing.priceChanged': { listingId: string; sellerId: string; title: string; oldPrice: number; newPrice: number; currency: string };
  'message.created': { messageId: string; conversationId: string; senderId: string; recipientId: string; listingId: string; senderName: string; preview: string; message: { id: string; conversationId: string; senderId: string; body: string; clientMessageId: string | null; createdAt: Date } };
  'user.warned': { userId: string; reason: string };
  'user.suspended': { userId: string; reason: string; until: Date | null };
  'review.created': { reviewId: string; revieweeId: string; listingId: string; listingTitle: string; rating: number; verified: boolean };
  'report.resolved': { reportId: string; reporterId: string; status: 'RESOLVED' | 'DISMISSED' };
  'session.revoked': { userId: string; sessionId: string | null }; // null = every session of the user
  'conversation.read': { conversationId: string; readerId: string; otherUserId: string; readAt: Date };
  'notification.created': { userId: string; notification: { id: string; type: string; title: string; body: string; data: unknown; createdAt: Date } };
}

/** In-process, fire-and-forget. A failing subscriber is logged and never breaks the emitter. */
@Injectable()
export class DomainEvents {
  private readonly logger = new Logger(DomainEvents.name);
  private readonly bus = new EventEmitter();

  emit<K extends keyof DomainEventMap>(event: K, payload: DomainEventMap[K]): void {
    for (const handler of this.bus.listeners(event)) {
      try {
        const out = (handler as (p: unknown) => unknown)(payload);
        if (out instanceof Promise) out.catch((err) => this.logger.error({ err }, `subscriber of ${event} failed`));
      } catch (err) {
        this.logger.error({ err }, `subscriber of ${event} failed`);
      }
    }
  }

  on<K extends keyof DomainEventMap>(event: K, handler: (payload: DomainEventMap[K]) => unknown): void {
    this.bus.on(event, handler);
  }
}

@Global()
@Module({ providers: [DomainEvents], exports: [DomainEvents] })
export class EventsModule {}
