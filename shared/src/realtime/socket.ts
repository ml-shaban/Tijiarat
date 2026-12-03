"use client";

import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { io, type Socket } from "socket.io-client";
import { create } from "zustand";
import { currentAccessToken, refreshSession } from "../auth/session-client";
import { useSession } from "../auth/session-store";
import { config } from "../config";
import { receiveMessage } from "../chat/messages";
import type { ChatMessage } from "../types/marketplace";

interface RealtimeState {
  socket: Socket | null;
  connected: boolean;
  /** Conversation id -> the other person is typing. */
  typing: Record<string, boolean>;
}

export const useRealtime = create<RealtimeState>(() => ({ socket: null, connected: false, typing: {} }));

const CHAT_KEYS = ["conversations", "conversation", "chat-unread"];
const NOTIFICATION_KEYS = ["notifications", "notification-unread"];
const refresh = (queries: QueryClient, keys: string[]) => keys.forEach((key) => void queries.invalidateQueries({ queryKey: [key] }));

/** Delay before reconnecting after the server turned the socket away: 1 s doubling to 30 s. */
export const reconnectDelay = (attempt: number) => Math.min(30_000, 1000 * 2 ** attempt);

function connect(userId: string, queries: QueryClient) {
  const socket = io(`${new URL(config.apiUrl).origin}/ws`, { auth: (done) => done({ token: currentAccessToken() }) });
  const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let retry: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  let stopped = false;

  const setTyping = (id: string, value: boolean) => {
    clearTimeout(typingTimers.get(id));
    useRealtime.setState((s) => ({ typing: { ...s.typing, [id]: value } }));
    // The "stopped typing" event can be lost, so the indicator also times out.
    if (value) typingTimers.set(id, setTimeout(() => setTyping(id, false), 5000));
  };

  // Socket.IO does not reconnect by itself when the server refused or closed the connection.
  function reconnectLater() {
    if (stopped) return;
    clearTimeout(retry);
    retry = setTimeout(async () => {
      try {
        // A null result means the session is over; the app signs out and this socket is torn down.
        if (!(await refreshSession(currentAccessToken() ?? undefined))) return;
      } catch {
        return reconnectLater();
      }
      if (!stopped) socket.connect();
    }, reconnectDelay(attempt++));
  }

  socket.on("ready", () => {
    attempt = 0;
    useRealtime.setState({ connected: true });
    // Anything may have happened while we were away.
    refresh(queries, [...CHAT_KEYS, ...NOTIFICATION_KEYS, "messages"]);
  });
  socket.on("disconnect", (reason) => {
    useRealtime.setState({ connected: false, typing: {} });
    if (reason === "io server disconnect") reconnectLater();
  });
  socket.on("connect_error", () => {
    // `active` means a network problem that Socket.IO retries itself.
    if (!socket.active) reconnectLater();
  });
  socket.on("error", (error: { code?: string }) => {
    if (error?.code === "TOO_MANY_CONNECTIONS") stopped = true;
  });
  socket.on("message:new", ({ message }: { message: ChatMessage }) => {
    void receiveMessage(queries, userId, message);
    if (message.senderId !== userId) setTyping(message.conversationId, false);
    refresh(queries, CHAT_KEYS);
  });
  socket.on("conversation:read", () => refresh(queries, CHAT_KEYS));
  socket.on("typing", (e: { conversationId: string; isTyping: boolean }) => setTyping(e.conversationId, e.isTyping));
  socket.on("notification:new", () => refresh(queries, [...NOTIFICATION_KEYS, "my-listings", "seller-summary", "listing"]));

  useRealtime.setState({ socket });
  return () => {
    stopped = true;
    clearTimeout(retry);
    typingTimers.forEach(clearTimeout);
    socket.removeAllListeners();
    socket.disconnect();
    useRealtime.setState({ socket: null, connected: false, typing: {} });
  };
}

/** Keeps one live connection while someone is signed in. Call it once per app. */
export function useRealtimeConnection() {
  const userId = useSession((s) => (s.status === "authenticated" ? s.user?.id : undefined));
  const queries = useQueryClient();
  useEffect(() => (userId ? connect(userId, queries) : undefined), [userId, queries]);
}
