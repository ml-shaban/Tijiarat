"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { ApiError, userMessage } from "@tijiarat/shared/api/error";
import { authApi, usersApi } from "@tijiarat/shared/api/users.api";
import { formatDate, timeAgo } from "@tijiarat/shared/lib/format";
import { api, logout } from "@tijiarat/shared/session/session-client";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Badge } from "@tijiarat/shared/ui/badge";
import { Button } from "@tijiarat/shared/ui/button";
import { Field } from "@tijiarat/shared/ui/field";
import { PasswordInput } from "@tijiarat/shared/ui/password-input";
import { Skeleton } from "@tijiarat/shared/ui/skeleton";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { deviceLabel } from "@/lib/device";
import { passwordSchema } from "@/lib/validation";
import { Section, Title } from "@tijiarat/shared/account/section";

const auth = authApi(api);

export function Security() {
  return (
    <div className="grid max-w-2xl gap-5">
      <Title>Security</Title>
      <Password />
      <Sessions />
    </div>
  );
}

function Password() {
  const form = useForm<z.infer<typeof passwordSchema>>({ resolver: zodResolver(passwordSchema), defaultValues: { currentPassword: "", newPassword: "", confirm: "" } });
  const { errors, isSubmitting } = form.formState;
  const submit = form.handleSubmit(async ({ currentPassword, newPassword }) => {
    try {
      await usersApi(api).changePassword({ currentPassword: currentPassword || undefined, newPassword });
      form.reset();
      toast.success("Password changed. Your other devices were signed out.");
    } catch (error) {
      if (error instanceof ApiError) {
        for (const { field, messages } of error.fieldErrors) if (field === "currentPassword" || field === "newPassword") form.setError(field, { message: messages.join(". ") });
      }
      form.setError("root", { message: userMessage(error) });
    }
  });
  return (
    <Section title="Change password">
      <form onSubmit={submit} className="grid max-w-sm gap-4" noValidate>
        {errors.root && <Alert>{errors.root.message}</Alert>}
        <Field label="Current password" error={errors.currentPassword?.message}>{(p) => <PasswordInput {...p} {...form.register("currentPassword")} autoComplete="current-password" />}</Field>
        <Field label="New password" hint="At least 8 characters, with a letter and a number." error={errors.newPassword?.message}>{(p) => <PasswordInput {...p} {...form.register("newPassword")} autoComplete="new-password" />}</Field>
        <Field label="Repeat the new password" error={errors.confirm?.message}>{(p) => <PasswordInput {...p} {...form.register("confirm")} autoComplete="new-password" />}</Field>
        <Button type="submit" className="justify-self-start" loading={isSubmitting}>Change password</Button>
      </form>
    </Section>
  );
}

function Sessions() {
  const user = useSession((s) => s.user);
  const sessions = useQuery({ queryKey: ["sessions", user?.id], queryFn: ({ signal }) => auth.sessions(signal), staleTime: 0 });
  const [busy, setBusy] = useState<string>();

  async function run(id: string, action: () => Promise<unknown>) {
    setBusy(id);
    try {
      await action();
    } catch (e) {
      toast.error(userMessage(e));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Section title="Signed-in devices" description="Sign out anything you don't recognise, then change your password.">
      {sessions.isLoading && <Skeleton className="h-20" />}
      {sessions.isError && <Alert>{userMessage(sessions.error)}</Alert>}
      <ul className="grid">
        {sessions.data?.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-3">
            <div className="min-w-0 text-sm">
              <p className="flex flex-wrap items-center gap-2 font-medium">{s.deviceName ?? deviceLabel(s.userAgent)} {s.current && <Badge>This device</Badge>}</p>
              <p className="text-muted-foreground">Signed in {formatDate(s.createdAt)} · active {timeAgo(s.lastUsedAt)}{s.ip && ` · ${s.ip}`}</p>
            </div>
            {!s.current && <Button variant="outline" size="sm" loading={busy === s.id} disabled={!!busy} onClick={() => run(s.id, async () => { await auth.revokeSession(s.id); await sessions.refetch(); })}>Sign out</Button>}
          </li>
        ))}
      </ul>
      <Button variant="outline" className="justify-self-start" loading={busy === "all"} disabled={!!busy} onClick={() => run("all", async () => {
        await auth.logoutAll();
        await logout().catch(() => undefined);
        // A full load on purpose: nothing from the ended session may stay in memory.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/login");
      })}>Sign out everywhere</Button>
    </Section>
  );
}
