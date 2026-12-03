import type { ChatMessage, Conversation } from "../types/marketplace";
import type { ApiClient } from "./client";

export type ConversationRole = "all" | "buying" | "selling";

export const chatApi = (client: ApiClient) => ({
  list: (query: { role: ConversationRole; archived: boolean; page: number; limit?: number }, signal?: AbortSignal) =>
    client.list<Conversation>("/conversations", { query, signal }),
  get: (id: string, signal?: AbortSignal) => client.get<Conversation>(`/conversations/${encodeURIComponent(id)}`, { signal }),
  /** Newest page first; pass the previous page's `nextCursor` for older messages. */
  messages: async (id: string, before: string | null, signal?: AbortSignal) => {
    const { data, meta } = await client.request<ChatMessage[]>("GET", `/conversations/${encodeURIComponent(id)}/messages`, { query: { limit: 30, before }, signal });
    return { items: data, nextCursor: (meta.nextCursor as string | null) ?? null };
  },
  send: (id: string, body: { body: string; clientMessageId: string }) => client.post<ChatMessage>(`/conversations/${id}/messages`, { body }),
  markRead: (id: string) => client.post<unknown>(`/conversations/${id}/read`),
  setArchived: (id: string, archived: boolean) => (archived ? client.post<unknown>(`/conversations/${id}/archive`) : client.delete<unknown>(`/conversations/${id}/archive`)),
  unreadCount: (signal?: AbortSignal) => client.get<{ unreadMessages: number; unreadConversations: number }>("/conversations/unread-count", { signal }),
});
