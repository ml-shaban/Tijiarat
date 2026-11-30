import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { EventEmitter } from 'events';

/** Events other modules can react to. Phase 5 (notifications) subscribes here. */
export interface DomainEventMap {
  'favorite.added': { userId: string; listingId: string; sellerId: string };
  'favorite.removed': { userId: string; listingId: string; sellerId: string };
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
