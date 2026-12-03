import type { QueryClient } from "@tanstack/react-query";
import type { ChatMessage } from "../types/marketplace";

export interface MessagePage {
  items: ChatMessage[];
  nextCursor: string | null;
}

/** TanStack infinite-query data: pages[0] is the newest page, and each page runs oldest to newest. */
export interface MessagePages {
  pages: MessagePage[];
  pageParams: unknown[];
}

/** Adds a just-sent or just-received message once, however many times it is announced. */
export function addMessage(data: MessagePages | undefined, message: ChatMessage): MessagePages | undefined {
  if (!data?.pages.length || data.pages.some((p) => p.items.some((m) => m.id === message.id))) return data;
  const [newest, ...older] = data.pages;
  return { ...data, pages: [{ ...newest, items: [...newest.items, message] }, ...older] };
}

/**
 * Puts an announced message into the open history. A history request already on its way may have been
 * answered before the message was stored, so that request is dropped and made again.
 */
export async function receiveMessage(queries: QueryClient, userId: string, message: ChatMessage): Promise<void> {
  const queryKey = ["messages", userId, message.conversationId];
  if (queries.getQueryState(queryKey)?.fetchStatus === "fetching") {
    await queries.cancelQueries({ queryKey });
    await queries.invalidateQueries({ queryKey });
  } else {
    queries.setQueryData<MessagePages>(queryKey, (data) => addMessage(data, message));
  }
}

export const inOrder = (data: MessagePages) => [...data.pages].reverse().flatMap((p) => p.items);

/** My newest message that the other person has seen, from the conversation's `otherLastReadAt`. */
export function lastSeenId(messages: ChatMessage[], myId: string, otherLastReadAt: string | null): string | null {
  if (!otherLastReadAt) return null;
  const readAt = Date.parse(otherLastReadAt);
  return messages.findLast((m) => m.senderId === myId && Date.parse(m.createdAt) <= readAt)?.id ?? null;
}
