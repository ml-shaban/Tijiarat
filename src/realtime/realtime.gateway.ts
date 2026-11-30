import { HttpException, Logger } from '@nestjs/common';
import { ConnectedSocket, MessageBody, OnGatewayConnection, OnGatewayInit, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import { Namespace, Socket } from 'socket.io';
import { AuthenticatorService } from '../auth/authenticator.service';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { ChatService } from '../chat/chat.service';
import { WsConversationDto, WsSendMessageDto, WsTypingDto } from './dto/ws.dto';
import { RealtimeService, sessionRoom, userRoom } from './realtime.service';
import { WsError, parsePayload } from './ws-validate';

const REVERIFY_MS = 60_000;
const MAX_SOCKETS_PER_USER = 10;

interface SocketData { user: AuthUser; verifiedAt: number; lastTypingAt: number }
type Ack = { ok: true; data?: unknown } | { ok: false; error: { code: string; message: string; details?: unknown[] } };

/**
 * Socket.IO endpoint at namespace `/ws` (path `/socket.io`).
 * Connect with `io(url + '/ws', { auth: { token: accessToken } })`.
 * Client -> server (all take an ack callback): message:send, message:read, typing.
 * Server -> client: message:new, conversation:read, typing, notification:new.
 */
@WebSocketGateway({ namespace: '/ws' })
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name);

  constructor(
    private readonly authenticator: AuthenticatorService,
    private readonly chat: ChatService,
    private readonly realtime: RealtimeService,
  ) {}

  afterInit(ns: Namespace) {
    this.realtime.attach(ns);
    // Authenticate during the handshake: unauthenticated clients never become connected sockets.
    ns.use(async (socket, next) => {
      try {
        const header = socket.handshake.headers.authorization;
        const token = (socket.handshake.auth as { token?: unknown })?.token ?? (typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : undefined);
        if (typeof token !== 'string' || !token) throw new WsError('UNAUTHORIZED', 'Missing access token');
        const user = await this.authenticator.authenticate(token);
        socket.data = { user, verifiedAt: Date.now(), lastTypingAt: 0 } satisfies SocketData;
        next();
      } catch (e) {
        const err = new Error(e instanceof HttpException ? e.message : e instanceof WsError ? e.message : 'Authentication failed') as Error & { data?: unknown };
        err.data = { code: e instanceof WsError ? e.code : 'TOKEN_INVALID' };
        next(err);
      }
    });
  }

  async handleConnection(socket: Socket) {
    const { user } = socket.data as SocketData;
    if ((await this.realtime.socketCount(user.id)) >= MAX_SOCKETS_PER_USER) {
      socket.emit('error', { code: 'TOO_MANY_CONNECTIONS', message: 'Too many open connections' });
      socket.disconnect(true);
      return;
    }
    await socket.join([userRoom(user.id), sessionRoom(user.sessionId)]);
    socket.emit('ready', { userId: user.id });
  }

  @SubscribeMessage('message:send')
  onSend(@ConnectedSocket() socket: Socket, @MessageBody() data: unknown): Promise<Ack> {
    return this.run(socket, async (user) => {
      const dto = parsePayload(WsSendMessageDto, data);
      const { message, duplicate } = await this.chat.send(user.id, dto.conversationId, dto.body, dto.clientMessageId);
      return { message, duplicate };
    });
  }

  @SubscribeMessage('message:read')
  onRead(@ConnectedSocket() socket: Socket, @MessageBody() data: unknown): Promise<Ack> {
    return this.run(socket, async (user) => this.chat.markRead(user.id, parsePayload(WsConversationDto, data).conversationId));
  }

  @SubscribeMessage('typing')
  onTyping(@ConnectedSocket() socket: Socket, @MessageBody() data: unknown): Promise<Ack> {
    return this.run(socket, async (user) => {
      const dto = parsePayload(WsTypingDto, data);
      const sd = socket.data as SocketData;
      if (Date.now() - sd.lastTypingAt < 1000 && dto.isTyping) return {}; // at most 1 "typing" per second per socket
      sd.lastTypingAt = Date.now();
      const p = await this.chat.participantIds(dto.conversationId, user.id);
      if (!p) throw new WsError('NOT_FOUND', 'Conversation not found');
      this.realtime.toUsers([p.otherUserId], 'typing', { conversationId: dto.conversationId, userId: user.id, isTyping: dto.isTyping });
      return {};
    });
  }

  /** Re-checks the session every minute (logout elsewhere must end the socket), runs the handler, turns errors into acks. */
  private async run(socket: Socket, fn: (user: AuthUser) => Promise<unknown>): Promise<Ack> {
    const sd = socket.data as SocketData;
    try {
      if (Date.now() - sd.verifiedAt > REVERIFY_MS) {
        try {
          sd.user = await this.authenticator.checkSession(sd.user.id, sd.user.sessionId);
          sd.verifiedAt = Date.now();
        } catch {
          socket.emit('auth:expired', {});
          socket.disconnect(true);
          return { ok: false, error: { code: 'TOKEN_INVALID', message: 'Session expired' } };
        }
      }
      return { ok: true, data: await fn(sd.user) };
    } catch (e) {
      if (e instanceof WsError) return { ok: false, error: { code: e.code, message: e.message, details: e.details } };
      if (e instanceof HttpException) {
        const r = e.getResponse() as { message?: string; code?: string; details?: unknown[] };
        return { ok: false, error: { code: r.code ?? 'ERROR', message: r.message ?? e.message, details: r.details } };
      }
      this.logger.error({ err: e }, 'socket handler failed');
      return { ok: false, error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } };
    }
  }
}
