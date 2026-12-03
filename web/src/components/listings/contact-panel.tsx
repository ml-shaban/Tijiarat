"use client";

import { engagementApi } from "@tijiarat/shared/api/engagement.api";
import { userMessage } from "@tijiarat/shared/api/error";
import { listingsApi } from "@tijiarat/shared/api/listings.api";
import { loginPath } from "@tijiarat/shared/lib/redirect";
import type { ListingStatus } from "@tijiarat/shared/marketplace";
import { api } from "@tijiarat/shared/session/session-client";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Button } from "@tijiarat/shared/ui/button";
import { Dialog, DialogContent } from "@tijiarat/shared/ui/dialog";
import { Field } from "@tijiarat/shared/ui/field";
import { Textarea } from "@tijiarat/shared/ui/textarea";
import { MessageSquare, Phone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FavoriteButton } from "./favorite-button";

interface Props {
  listing: { id: string; title: string; status: ListingStatus; sellerId: string; allowChat: boolean };
}

export function ContactPanel({ listing }: Props) {
  const { status, user } = useSession();
  const router = useRouter();
  const [phone, setPhone] = useState<string | null | undefined>(undefined);
  const [loadingPhone, setLoadingPhone] = useState(false);
  const [chat, setChat] = useState(false);
  const [message, setMessage] = useState(`Assalam o alaikum, is "${listing.title}" still available?`);
  const [messageId, setMessageId] = useState("");
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);

  if (listing.status !== "ACTIVE") return <Alert>This item is no longer available.</Alert>;
  if (user?.id === listing.sellerId) return <p className="rounded-lg bg-mint p-3 text-sm text-primary-hover">This is your listing.</p>;

  const signedIn = () => {
    if (status === "authenticated") return true;
    router.push(loginPath(window.location.pathname));
    return false;
  };

  // The number is only given to signed-in people, so it is fetched on demand rather than put in the page.
  async function showPhone() {
    if (!signedIn()) return;
    setLoadingPhone(true);
    try {
      setPhone((await listingsApi(api).get(listing.id)).contact.phone);
    } catch (e) {
      toast.error(userMessage(e));
    } finally {
      setLoadingPhone(false);
    }
  }

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setSending(true);
    setError(undefined);
    try {
      // The same id on a retry means the seller never gets the message twice.
      await engagementApi(api).startConversation({ listingId: listing.id, body: message.trim(), clientMessageId: messageId });
      toast.success("Message sent to the seller.", { action: { label: "View", onClick: () => router.push("/account/messages") } });
      setChat(false);
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="grid gap-2">
      {listing.allowChat && (
        <Button size="lg" disabled={status === "loading"} onClick={() => { if (signedIn()) { setMessageId(crypto.randomUUID()); setError(undefined); setChat(true); } }}>
          <MessageSquare aria-hidden /> Chat with seller
        </Button>
      )}
      {phone ? (
        <Button asChild size="lg" variant="mint"><a href={`tel:${phone}`}><Phone aria-hidden /> {phone}</a></Button>
      ) : phone === null ? (
        <p className="rounded-lg bg-muted p-3 text-sm">The seller hasn&apos;t shared a phone number.</p>
      ) : (
        <Button size="lg" variant="outline" onClick={showPhone} loading={loadingPhone} disabled={status === "loading"}><Phone aria-hidden /> Show phone number</Button>
      )}
      <FavoriteButton listingId={listing.id} label />
      <Dialog open={chat} onOpenChange={setChat}>
        <DialogContent title="Message the seller" description="Never send money before you have seen the item.">
          <form onSubmit={send} className="grid gap-4">
            {error && <Alert>{error}</Alert>}
            <Field label="Your message">{(p) => <Textarea {...p} required maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />}</Field>
            <Button type="submit" loading={sending} disabled={!message.trim()}>Send message</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
