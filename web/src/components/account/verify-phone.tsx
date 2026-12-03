"use client";

import { authApi } from "@tijiarat/shared/api/users.api";
import { userMessage } from "@tijiarat/shared/api/error";
import { api, reloadUser } from "@tijiarat/shared/session/session-client";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Button } from "@tijiarat/shared/ui/button";
import { Field } from "@tijiarat/shared/ui/field";
import { Input } from "@tijiarat/shared/ui/input";
import { useState } from "react";
import { toast } from "sonner";
import { useCountdown } from "@/lib/use-countdown";
import { codeSchema } from "@/lib/validation";
import { Section } from "@tijiarat/shared/account/section";

export function VerifyPhone() {
  const user = useSession((s) => s.user);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [wait, startWait] = useCountdown();
  if (!user?.phone || user.phoneVerified) return null;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const send = () => run(async () => {
    const result = await authApi(api).sendPhoneVerification();
    setSent(true);
    startWait(result.resendAfter);
  });

  return (
    <Section title="Verify your phone number" description={`Buyers see a verified mark on your profile once ${user.phone} is confirmed.`}>
      {error && <Alert>{error}</Alert>}
      <form className="grid max-w-sm gap-3" onSubmit={(e) => {
        e.preventDefault();
        if (!codeSchema.safeParse(code).success) return setError("Enter the code from the SMS");
        void run(async () => {
          await authApi(api).confirmPhone(code.trim());
          await reloadUser();
          toast.success("Phone number verified");
        });
      }}>
        <Field label="Code from SMS">{(p) => <Input {...p} value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={8} />}</Field>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={busy} disabled={!code}>Verify</Button>
          <Button type="button" variant="outline" onClick={send} disabled={busy || wait > 0}>{wait > 0 ? `Resend in ${wait}s` : sent ? "Resend code" : "Send a code"}</Button>
        </div>
      </form>
    </Section>
  );
}
