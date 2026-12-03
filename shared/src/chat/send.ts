import type { Socket } from "socket.io-client";
import { chatApi } from "../api/chat.api";
import { ApiError } from "../api/error";
import { api } from "../auth/session-client";
import type { ChatMessage } from "../types/marketplace";

type Ack = { ok: true; data: { message: ChatMessage } } | { ok: false; error: { code: string; message: string } };

/**
 * Sends over the socket when it is up, otherwise over REST. Both reach the same write path, and
 * `clientMessageId` makes falling back (or retrying) safe: the message is stored once.
 */
export async function sendMessage(socket: Socket | null, conversationId: string, body: string, clientMessageId: string): Promise<ChatMessage> {
  if (socket?.connected) {
    let ack: Ack | undefined;
    try {
      ack = (await socket.timeout(8000).emitWithAck("message:send", { conversationId, body, clientMessageId })) as Ack;
    } catch {
      // No answer in time: fall through to REST.
    }
    if (ack?.ok) return ack.data.message;
    // An expired session is fixed by the REST client's token refresh; other refusals are final.
    if (ack && ack.error.code !== "TOKEN_INVALID") throw new ApiError(ack.error.message, 400, ack.error.code);
  }
  return chatApi(api).send(conversationId, { body, clientMessageId });
}
