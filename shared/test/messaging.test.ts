import { describe, expect, it, vi } from "vitest";
import { InfiniteQueryObserver, QueryClient } from "@tanstack/react-query";
import { addMessage, inOrder, lastSeenId, receiveMessage, type MessagePage, type MessagePages } from "../src/chat/messages";
import { sendMessage } from "../src/chat/send";
import { listingActions } from "../src/lib/listing-status";
import { notificationTarget } from "../src/lib/notifications";
import type { ChatMessage } from "../src/types/marketplace";

const message = (id: string, at: string, senderId = "me"): ChatMessage => ({ id, conversationId: "c", senderId, body: id, clientMessageId: null, createdAt: at });
const pages: MessagePages = { pages: [{ items: [message("3", "2026-01-03T00:00:00Z")], nextCursor: "x" }, { items: [message("1", "2026-01-01T00:00:00Z"), message("2", "2026-01-02T00:00:00Z", "them")], nextCursor: null }], pageParams: [null, "x"] };

describe("message pages", () => {
  it("reads oldest to newest across pages and adds a message only once", () => {
    const next = addMessage(pages, message("4", "2026-01-04T00:00:00Z"))!;
    expect(inOrder(next).map((m) => m.id)).toEqual(["1", "2", "3", "4"]);
    expect(addMessage(next, message("4", "2026-01-04T00:00:00Z"))).toBe(next);
    expect(addMessage(undefined, message("4", "2026-01-04T00:00:00Z"))).toBeUndefined();
  });
  it("marks my newest message the other side has read", () => {
    expect(lastSeenId(inOrder(pages), "me", "2026-01-02T12:00:00Z")).toBe("1");
    expect(lastSeenId(inOrder(pages), "me", null)).toBeNull();
  });
});

describe("receiveMessage", () => {
  it("does not lose a message that arrives while the history is still loading", async () => {
    const queries = new QueryClient();
    const arrived = message("2", "2026-01-02T00:00:00Z", "them");
    const answers: ((page: MessagePage) => void)[] = [];
    const observer = new InfiniteQueryObserver(queries, {
      queryKey: ["messages", "me", "c"],
      queryFn: () => new Promise<MessagePage>((resolve) => answers.push(resolve)),
      initialPageParam: null,
      getNextPageParam: () => undefined,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    const received = receiveMessage(queries, "me", arrived);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[0]({ items: [], nextCursor: null }); // the stale answer, from before the message existed
    answers[1]({ items: [arrived], nextCursor: null });
    await received;
    expect(inOrder(queries.getQueryData<MessagePages>(["messages", "me", "c"])!)).toEqual([arrived]);
    unsubscribe();
    queries.clear();
  });
});

describe("sendMessage", () => {
  const socket = (reply: () => Promise<unknown>) => ({ connected: true, timeout: () => ({ emitWithAck: reply }) }) as never;
  it("returns the stored message from the socket acknowledgement", async () => {
    const stored = message("9", "2026-01-09T00:00:00Z");
    await expect(sendMessage(socket(async () => ({ ok: true, data: { message: stored } })), "c", "hi", "client-id-1")).resolves.toBe(stored);
  });
  it("reports a refusal instead of retrying it another way", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await expect(sendMessage(socket(async () => ({ ok: false, error: { code: "USER_BLOCKED", message: "Blocked" } })), "c", "hi", "client-id-2")).rejects.toMatchObject({ code: "USER_BLOCKED" });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
  it("falls back to REST with the same client id when the socket does not answer", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ success: true, data: message("9", "2026-01-09T00:00:00Z"), meta: {} })));
    await sendMessage(socket(async () => { throw new Error("timeout"); }), "c", "hi", "client-id-3");
    expect(JSON.parse(fetchSpy.mock.calls[0][1]!.body as string)).toEqual({ body: "hi", clientMessageId: "client-id-3" });
    fetchSpy.mockRestore();
  });
});

describe("listing and notification rules", () => {
  it("offers only the transitions the backend allows", () => {
    expect(listingActions("ACTIVE")).toEqual(["edit", "pause", "markSold", "renew", "duplicate", "delete"]);
    expect(listingActions("DRAFT")).toEqual(["edit", "publish", "duplicate", "delete"]);
    expect(listingActions("SOLD")).toEqual(["duplicate", "delete"]);
    expect(listingActions("REMOVED")).toEqual([]);
  });
  it("routes notifications to the right screen", () => {
    expect(notificationTarget({ type: "LISTING_APPROVED", data: { listingId: "l" } })).toEqual({ kind: "ownListing", id: "l" });
    expect(notificationTarget({ type: "FAVORITE_PRICE_DROP", data: { listingId: "l" } })).toEqual({ kind: "listing", id: "l" });
    expect(notificationTarget({ type: "SYSTEM", data: { kind: "warning" } })).toBeNull();
  });
});
