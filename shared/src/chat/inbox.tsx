"use client";

import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, ArrowLeft, ImageOff, MessageSquare, Send } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { chatApi, type ConversationRole } from "../api/chat.api";
import { userMessage } from "../api/error";
import { api } from "../auth/session-client";
import { useSession } from "../auth/session-store";
import { EmptyState, ErrorState } from "../layout/states";
import { formatPrice, timeAgo } from "../lib/format";
import { listingStatusLabel } from "../lib/listing-status";
import { cn } from "../lib/utils";
import { useRealtime } from "../realtime/socket";
import type { Conversation } from "../types/marketplace";
import { Alert } from "../ui/alert";
import { Avatar } from "../ui/avatar";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";
import { Textarea } from "../ui/textarea";
import { addMessage, inOrder, lastSeenId, type MessagePages } from "./messages";
import { sendMessage } from "./send";

const chat = chatApi(api);

export interface InboxProps {
  /** Which conversations are shown first. */
  defaultRole?: ConversationRole;
  /** Where the listing under discussion opens in this app; `null` for no link. */
  listingHref: (conversation: Conversation) => string | null;
}

const ROLES: { value: ConversationRole; label: string }[] = [{ value: "all", label: "All" }, { value: "selling", label: "Selling" }, { value: "buying", label: "Buying" }];

/** Conversation list beside the open thread; on phones one at a time. The open conversation is `?c=<id>`. */
export function Inbox({ defaultRole = "all", listingHref }: InboxProps) {
  const router = useRouter();
  const pathname = usePathname();
  const selected = useSearchParams().get("c");
  const [role, setRole] = useState<ConversationRole>(defaultRole);
  const [archived, setArchived] = useState(false);
  const open = useCallback((id: string | null) => router.push(id ? `${pathname}?c=${id}` : pathname, { scroll: false }), [router, pathname]);

  return (
    <div className="grid h-[calc(100dvh-8rem)] min-h-96 overflow-hidden rounded-xl border border-border bg-card lg:grid-cols-[20rem_1fr]">
      <div className={cn("flex min-h-0 flex-col border-border lg:border-r", selected && "hidden lg:flex")}>
        <div className="grid gap-2 border-b border-border p-3">
          <div className="flex gap-1" role="group" aria-label="Show conversations">
            {ROLES.map((r) => <Button key={r.value} size="sm" variant={role === r.value ? "mint" : "ghost"} aria-pressed={role === r.value} onClick={() => setRole(r.value)}>{r.label}</Button>)}
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input type="checkbox" className="size-4 accent-primary" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Archived
          </label>
        </div>
        <ConversationList role={role} archived={archived} selected={selected} onSelect={open} />
      </div>
      <div className={cn("min-h-0 min-w-0", !selected && "hidden lg:block")}>
        {selected ? <Thread key={selected} id={selected} listingHref={listingHref} onBack={() => open(null)} />
          : <EmptyState icon={<MessageSquare />} title="Choose a conversation" description="Your messages with buyers and sellers appear here." />}
      </div>
    </div>
  );
}

function ConversationList({ role, archived, selected, onSelect }: { role: ConversationRole; archived: boolean; selected: string | null; onSelect: (id: string) => void }) {
  const user = useSession((s) => s.user);
  const connected = useRealtime((s) => s.connected);
  const result = useInfiniteQuery({
    queryKey: ["conversations", user?.id, role, archived],
    queryFn: ({ pageParam, signal }) => chat.list({ role, archived, page: pageParam, limit: 20 }, signal),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined),
    // Without a live connection, look again from time to time.
    refetchInterval: connected ? false : 30_000,
  });
  const items = result.data?.pages.flatMap((p) => p.items) ?? [];

  if (result.isLoading) return <div className="grid gap-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div>;
  if (result.isError && !items.length) return <ErrorState title="Conversations didn't load" description={userMessage(result.error)} onRetry={() => void result.refetch()} />;
  if (!items.length) return <EmptyState icon={<MessageSquare />} title={archived ? "Nothing archived" : "No conversations yet"} />;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <ul>
        {items.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => onSelect(c.id)} aria-current={selected === c.id ? "true" : undefined}
              className={cn("flex w-full gap-3 border-b border-border p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", selected === c.id ? "bg-mint/50" : "hover:bg-muted")}>
              <Avatar name={c.otherUser.fullName} src={c.otherUser.avatarUrl} />
              <span className="grid min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-semibold">{c.otherUser.fullName}</span>
                  {c.lastMessage && <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(c.lastMessage.at)}</span>}
                </span>
                <span className="truncate text-xs text-muted-foreground">{c.listing.title}</span>
                <span className="flex items-center justify-between gap-2">
                  <span className={cn("truncate text-sm", c.unreadCount ? "font-semibold" : "text-muted-foreground")}>{c.lastMessage?.preview ?? "No messages yet"}</span>
                  {c.unreadCount > 0 && <Badge className="bg-primary text-primary-foreground">{c.unreadCount}<span className="sr-only"> unread</span></Badge>}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {result.hasNextPage && <div className="p-3 text-center"><Button variant="outline" size="sm" loading={result.isFetchingNextPage} onClick={() => void result.fetchNextPage()}>Show more</Button></div>}
    </div>
  );
}

interface Outgoing {
  clientMessageId: string;
  body: string;
  error?: string;
}

function Thread({ id, listingHref, onBack }: { id: string; listingHref: InboxProps["listingHref"]; onBack: () => void }) {
  const user = useSession((s) => s.user)!;
  const queries = useQueryClient();
  const socket = useRealtime((s) => s.socket);
  const connected = useRealtime((s) => s.connected);
  const typing = useRealtime((s) => !!s.typing[id]);
  const [outgoing, setOutgoing] = useState<Outgoing[]>([]);
  const [draft, setDraft] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const wasTyping = useRef(0);
  const messagesKey = ["messages", user.id, id];

  const conversation = useQuery({ queryKey: ["conversation", user.id, id], queryFn: ({ signal }) => chat.get(id, signal), refetchInterval: connected ? false : 30_000 });
  const history = useInfiniteQuery({
    queryKey: messagesKey,
    queryFn: ({ pageParam, signal }) => chat.messages(id, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: connected ? false : 15_000,
    staleTime: 0,
  });
  const messages = history.data ? inOrder(history.data) : [];
  // The socket can announce a message before its send is acknowledged; show it once.
  const unsent = outgoing.filter((o) => !messages.some((m) => m.senderId === user.id && m.clientMessageId === o.clientMessageId));
  const newest = messages.at(-1)?.id;
  const seen = lastSeenId(messages, user.id, conversation.data?.otherLastReadAt ?? null);

  // Follow new messages, but stay put while older ones are being added above.
  useLayoutEffect(() => {
    const node = scroller.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [newest, unsent.length]);

  const unread = conversation.data?.unreadCount ?? 0;
  useEffect(() => {
    if (!unread) return;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      chat.markRead(id).then(
        () => ["conversation", "conversations", "chat-unread"].forEach((key) => void queries.invalidateQueries({ queryKey: [key] })),
        () => undefined,
      );
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [id, unread, newest, queries]);

  async function deliver(item: Outgoing) {
    setOutgoing((all) => [...all.filter((o) => o.clientMessageId !== item.clientMessageId), { ...item, error: undefined }]);
    try {
      const message = await sendMessage(socket, id, item.body, item.clientMessageId);
      queries.setQueryData<MessagePages>(messagesKey, (data) => addMessage(data, message));
      setOutgoing((all) => all.filter((o) => o.clientMessageId !== item.clientMessageId));
      void queries.invalidateQueries({ queryKey: ["conversations"] });
    } catch (error) {
      setOutgoing((all) => all.map((o) => (o.clientMessageId === item.clientMessageId ? { ...o, error: userMessage(error) } : o)));
    }
  }

  const announceTyping = (isTyping: boolean) => {
    if (!socket?.connected) return;
    if (isTyping && Date.now() - wasTyping.current < 2000) return;
    wasTyping.current = isTyping ? Date.now() : 0;
    socket.emit("typing", { conversationId: id, isTyping });
  };

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if (!body) return;
    setDraft("");
    announceTyping(false);
    void deliver({ clientMessageId: crypto.randomUUID(), body });
  }

  async function archive(value: boolean) {
    try {
      await chat.setArchived(id, value);
      ["conversation", "conversations", "chat-unread"].forEach((key) => void queries.invalidateQueries({ queryKey: [key] }));
      toast.success(value ? "Conversation archived" : "Conversation restored");
      if (value) onBack();
    } catch (error) {
      toast.error(userMessage(error));
    }
  }

  const c = conversation.data;
  if (conversation.isError && !c) return <ErrorState title="This conversation didn't load" description={userMessage(conversation.error)} onRetry={() => void conversation.refetch()} />;
  if (!c) return <div className="grid gap-3 p-4"><Skeleton className="h-14" /><Skeleton className="h-64" /></div>;
  const href = listingHref(c);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-border p-3">
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Back to conversations" onClick={onBack}><ArrowLeft aria-hidden /></Button>
        <Avatar name={c.otherUser.fullName} src={c.otherUser.avatarUrl} />
        <div className="grid min-w-0 flex-1">
          <p className="truncate font-semibold">{c.otherUser.fullName} <span className="text-xs font-normal text-muted-foreground">{c.role === "seller" ? "Buyer" : "Seller"}</span></p>
          <p className="flex min-w-0 items-center gap-2 text-sm">
            {c.listing.coverImage ? (
              // eslint-disable-next-line @next/next/no-img-element -- a 24px thumbnail, already resized by the API
              <img src={c.listing.coverImage} alt="" className="size-6 shrink-0 rounded object-cover" />
            ) : <ImageOff className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
            {href ? <Link href={href} className="truncate hover:text-primary">{c.listing.title}</Link> : <span className="truncate">{c.listing.title}</span>}
          </p>
          <p className="flex items-center gap-2 text-sm">
            <span className="font-semibold">{formatPrice(c.listing.price, c.listing.currency)}</span>
            {c.listing.status !== "ACTIVE" && <Badge>{listingStatusLabel[c.listing.status]}</Badge>}
          </p>
        </div>
        <Button variant="ghost" size="icon" aria-label={c.archived ? "Restore conversation" : "Archive conversation"} title={c.archived ? "Restore" : "Archive"} onClick={() => void archive(!c.archived)}>
          {c.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
        </Button>
      </header>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto bg-surface p-3">
        {history.hasNextPage && <div className="pb-3 text-center"><Button variant="outline" size="sm" loading={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>Load older messages</Button></div>}
        {history.isLoading && <Skeleton className="h-24" />}
        {history.isError && <Alert>{userMessage(history.error)}</Alert>}
        <ul className="grid gap-2" aria-live="polite">
          {messages.map((m) => {
            const mine = m.senderId === user.id;
            return (
              <li key={m.id} className={cn("grid max-w-[85%] gap-0.5", mine ? "justify-self-end justify-items-end" : "justify-self-start")}>
                <span className="sr-only">{mine ? "You" : c.otherUser.fullName}: </span>
                <p className={cn("whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm", mine ? "bg-primary text-primary-foreground" : "border border-border bg-card")}>{m.body}</p>
                <p className="text-xs text-muted-foreground"><time dateTime={m.createdAt}>{messageTime(m.createdAt)}</time>{m.id === seen && " · Seen"}</p>
              </li>
            );
          })}
          {unsent.map((o) => (
            <li key={o.clientMessageId} className="grid max-w-[85%] justify-items-end gap-0.5 justify-self-end">
              <p className="whitespace-pre-wrap break-words rounded-2xl bg-primary/60 px-3 py-2 text-sm text-primary-foreground">{o.body}</p>
              {o.error ? (
                <p className="flex flex-wrap items-center justify-end gap-2 text-xs text-destructive">
                  Not sent. {o.error}
                  <button type="button" className="font-semibold underline" onClick={() => void deliver(o)}>Retry</button>
                  <button type="button" className="underline" onClick={() => setOutgoing((all) => all.filter((x) => x !== o))}>Discard</button>
                </p>
              ) : <p className="text-xs text-muted-foreground">Sending…</p>}
            </li>
          ))}
        </ul>
      </div>

      <p className="h-5 px-3 text-xs text-muted-foreground" role="status">{typing ? `${c.otherUser.fullName} is typing…` : !connected ? "Reconnecting… new messages may be delayed." : ""}</p>
      {c.listing.available ? (
        <form onSubmit={submit} className="flex items-end gap-2 border-t border-border p-3">
          <Textarea aria-label="Message" placeholder="Write a message" className="max-h-32 min-h-11 resize-none py-2.5" rows={1} maxLength={2000} value={draft}
            onChange={(e) => { setDraft(e.target.value); announceTyping(e.target.value.length > 0); }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
          <Button type="submit" size="icon" className="size-11 shrink-0" aria-label="Send" disabled={!draft.trim()}><Send aria-hidden /></Button>
        </form>
      ) : <p className="border-t border-border p-3 text-sm text-muted-foreground">This listing is no longer available, so no new messages can be sent.</p>}
    </div>
  );
}

const messageTime = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
