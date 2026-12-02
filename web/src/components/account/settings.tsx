"use client";

import { userMessage } from "@tijiarat/shared/api/error";
import { usersApi } from "@tijiarat/shared/api/users.api";
import { api, logout, reloadUser } from "@tijiarat/shared/session/session-client";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Button } from "@tijiarat/shared/ui/button";
import { Dialog, DialogContent } from "@tijiarat/shared/ui/dialog";
import { Field } from "@tijiarat/shared/ui/field";
import { PasswordInput } from "@tijiarat/shared/ui/password-input";
import { useState } from "react";
import { toast } from "sonner";
import { Section, Title } from "./section";

const PREFS = [
  ["messages", "New messages"], ["listingUpdates", "Updates about my listings"], ["marketing", "Offers and news"],
  ["push", "Send push notifications"], ["email", "Send email"], ["sms", "Send SMS"],
] as const;

export function Settings() {
  const user = useSession((s) => s.user);
  const [saving, setSaving] = useState<string>();
  if (!user) return null;
  const prefs = user.notificationPrefs as Partial<Record<(typeof PREFS)[number][0], boolean>>;

  async function change(key: string, value: boolean) {
    setSaving(key);
    try {
      await usersApi(api).notificationPrefs({ [key]: value });
      await reloadUser();
    } catch (e) {
      toast.error(userMessage(e));
    } finally {
      setSaving(undefined);
    }
  }

  return (
    <div className="grid max-w-2xl gap-5">
      <Title>Settings</Title>
      <Section title="Notifications" description="What we may tell you about, and how.">
        <ul className="grid">
          {PREFS.map(([key, label]) => (
            <li key={key}>
              <label className="flex min-h-11 items-center justify-between gap-4 border-b border-border text-sm">
                {label}
                <input type="checkbox" className="size-5 accent-primary" checked={!!prefs[key]} disabled={!!saving} onChange={(e) => change(key, e.target.checked)} />
              </label>
            </li>
          ))}
        </ul>
      </Section>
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
