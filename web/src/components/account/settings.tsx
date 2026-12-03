"use client";

import { NotificationPreferences } from "@tijiarat/shared/account/notification-preferences";
import { userMessage } from "@tijiarat/shared/api/error";
import { usersApi } from "@tijiarat/shared/api/users.api";
import { api, logout } from "@tijiarat/shared/session/session-client";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Button } from "@tijiarat/shared/ui/button";
import { Dialog, DialogContent } from "@tijiarat/shared/ui/dialog";
import { Field } from "@tijiarat/shared/ui/field";
import { PasswordInput } from "@tijiarat/shared/ui/password-input";
import { useState } from "react";
import { Section, Title } from "@tijiarat/shared/account/section";

export function Settings() {
  const user = useSession((s) => s.user);
  if (!user) return null;
  return (
    <div className="grid max-w-2xl gap-5">
      <Title>Settings</Title>
      <NotificationPreferences />
      <DeleteAccount />
    </div>
  );
}

function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function remove(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await usersApi(api).deleteAccount(password);
    } catch (e) {
      setError(userMessage(e));
      setBusy(false);
      return;
    }
    // The account is gone, so ending the cookie session may fail on the API side; leave either way.
    await logout().catch(() => undefined);
    // A full load on purpose: nothing from the ended session may stay in memory.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/");
  }

  return (
    <Section title="Delete account" description="Your listings are taken down and you are signed out everywhere. This can't be undone.">
      <Button variant="destructive" className="justify-self-start" onClick={() => setOpen(true)}>Delete my account</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Delete your account?" description="Enter your password to confirm.">
          <form onSubmit={remove} className="grid gap-4">
            {error && <Alert>{error}</Alert>}
            <Field label="Password">{(p) => <PasswordInput {...p} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />}</Field>
            <Button type="submit" variant="destructive" loading={busy} disabled={!password}>Delete account permanently</Button>
          </form>
        </DialogContent>
      </Dialog>
    </Section>
  );
}
