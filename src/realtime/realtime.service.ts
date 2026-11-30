import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Namespace } from 'socket.io';
import { DomainEvents } from '../common/events/domain-events.service';

export const userRoom = (userId: string) => `user:${userId}`;
export const sessionRoom = (sessionId: string) => `session:${sessionId}`;

/**
 * Server -> client pushes. Gateway attaches the socket namespace; with the Redis adapter every emit
 * reaches the user's sockets on ANY API instance.
 */
@Injectable()
export class RealtimeService implements OnModuleInit {
  private readonly logger = new Logger(RealtimeService.name);
  private ns: Namespace | null = null;

  constructor(private readonly events: DomainEvents) {}

  attach(ns: Namespace) {
    this.ns = ns;
  }

  onModuleInit() {
    this.events.on('message.created', (p) => {
      // both sides: the sender's other devices stay in sync too
      this.toUsers([p.recipientId, p.senderId], 'message:new', { message: p.message, listingId: p.listingId });
    });
    this.events.on('conversation.read', (p) => this.toUsers([p.otherUserId, p.readerId], 'conversation:read', { conversationId: p.conversationId, readerId: p.readerId, readAt: p.readAt }));
    this.events.on('session.revoked', (p) => (p.sessionId ? this.disconnectSession(p.sessionId) : this.disconnectUser(p.userId)));
    this.events.on('notification.created', (p) => this.toUsers([p.userId], 'notification:new', { notification: p.notification }));
  }

  toUsers(userIds: string[], event: string, payload: unknown) {
    if (!this.ns) return;
    const rooms = [...new Set(userIds)].map(userRoom);
    try {
      this.ns.to(rooms).emit(event, payload);
    } catch (err) {
      this.logger.warn({ err }, `emit ${event} failed`);
    }
  }

  async socketCount(userId: string): Promise<number> {
    return this.ns ? (await this.ns.in(userRoom(userId)).fetchSockets()).length : 0;
  }

  async isOnline(userId: string): Promise<boolean> {
    return (await this.socketCount(userId)) > 0;
  }

  disconnectUser(userId: string) {
    this.ns?.in(userRoom(userId)).disconnectSockets(true);
  }

  /** Drops every socket of a revoked session. */
  disconnectSession(sessionId: string) {
    this.ns?.in(sessionRoom(sessionId)).disconnectSockets(true);
  }
}
