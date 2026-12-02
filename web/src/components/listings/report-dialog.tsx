"use client";

import { engagementApi } from "@tijiarat/shared/api/engagement.api";
import { ApiError, userMessage } from "@tijiarat/shared/api/error";
import { loginPath } from "@tijiarat/shared/lib/redirect";
import type { ReportReason, ReportTargetType } from "@tijiarat/shared/marketplace";
import { api } from "@tijiarat/shared/session/session-client";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Button } from "@tijiarat/shared/ui/button";
import { Dialog, DialogContent } from "@tijiarat/shared/ui/dialog";
import { Field } from "@tijiarat/shared/ui/field";
import { Select } from "@tijiarat/shared/ui/select";
import { Textarea } from "@tijiarat/shared/ui/textarea";
import { Flag } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

const REASONS: [ReportReason, string][] = [
  ["SCAM", "Fraud or scam"], ["FAKE_LISTING", "Fake product"], ["PROHIBITED_ITEM", "Prohibited item"], ["WRONG_CATEGORY", "Wrong category"],
  ["INAPPROPRIATE", "Inappropriate content"], ["HARASSMENT", "Harassment"], ["SPAM", "Spam or duplicate"], ["OTHER", "Misleading price or something else"],
];

export function ReportDialog({ targetType, targetId, label }: { targetType: ReportTargetType; targetId: string; label: string }) {
  const status = useSession((s) => s.status);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>("SCAM");
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);

  const start = () => (status === "authenticated" ? setOpen(true) : router.push(loginPath(window.location.pathname)));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSending(true);
    setError(undefined);
    try {
      await engagementApi(api).report({ targetType, targetId, reason, ...(details.trim() && { details: details.trim() }) });
      toast.success("Report received. Our team will review it.");
      setOpen(false);
    } catch (e) {
      if (e instanceof ApiError && e.code === "CONFLICT") {
        toast.success("You have already reported this. It is waiting for review.");
        setOpen(false);
      } else setError(userMessage(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <Button variant="ghost" size="sm" onClick={start} disabled={status === "loading"} className="justify-self-start text-muted-foreground"><Flag aria-hidden /> {label}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={label} description="Reports are private. The other person is not told who sent it.">
          <form onSubmit={submit} className="grid gap-4">
            {error && <Alert>{error}</Alert>}
            <Field label="Reason">{(p) => <Select {...p} value={reason} onChange={(e) => setReason(e.target.value as ReportReason)}>{REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
            <Field label="Details (optional)">{(p) => <Textarea {...p} value={details} maxLength={1000} onChange={(e) => setDetails(e.target.value)} />}</Field>
            <Button type="submit" loading={sending}>Send report</Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
