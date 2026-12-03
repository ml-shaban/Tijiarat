"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { userMessage } from "../api/error";
import { notificationsApi } from "../api/notifications.api";
import { api } from "../auth/session-client";
import { useSession } from "../auth/session-store";
import { ErrorState } from "../layout/states";
import { notificationTypeLabel } from "../lib/notifications";
import type { NotificationPreferences as Prefs } from "../types/marketplace";
import { Skeleton } from "../ui/skeleton";
import { Section } from "./section";

const notifications = notificationsApi(api);

function Toggle({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange: (value: boolean) => void }) {
  return (
    <li>
      <label className="flex min-h-11 items-center justify-between gap-4 border-b border-border text-sm">
        {label}
        <input type="checkbox" className="size-5 accent-primary" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      </label>
    </li>
  );
}

export function NotificationPreferences() {
  const user = useSession((s) => s.user);
  const queries = useQueryClient();
  const key = ["notification-preferences", user?.id];
  const prefs = useQuery({ queryKey: key, queryFn: ({ signal }) => notifications.preferences(signal), enabled: !!user });
  const save = useMutation({
    mutationFn: (body: Partial<Pick<Prefs, "push" | "email" | "mutedTypes">>) => notifications.updatePreferences(body),
    onSuccess: (data) => queries.setQueryData(key, data),
    onError: (error) => toast.error(userMessage(error)),
  });

  return (
    <Section title="Notifications" description="What we may tell you about, and how. Account and safety notices are always sent.">
      {prefs.isLoading ? <Skeleton className="h-40" />
        : !prefs.data ? <ErrorState title="Preferences didn't load" description={userMessage(prefs.error)} onRetry={() => void prefs.refetch()} />
        : (
          <ul className="grid">
            {prefs.data.mutableTypes.map((type) => (
              <Toggle key={type} label={notificationTypeLabel[type]} disabled={save.isPending} checked={!prefs.data.mutedTypes.includes(type)}
                onChange={(on) => save.mutate({ mutedTypes: on ? prefs.data.mutedTypes.filter((t) => t !== type) : [...prefs.data.mutedTypes, type] })} />
            ))}
            <Toggle label="Send push notifications" disabled={save.isPending} checked={prefs.data.push} onChange={(push) => save.mutate({ push })} />
            <Toggle label="Send email" disabled={save.isPending} checked={prefs.data.email} onChange={(email) => save.mutate({ email })} />
          </ul>
        )}
    </Section>
  );
}
