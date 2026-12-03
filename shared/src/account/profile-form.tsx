"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ApiError, userMessage } from "../api/error";
import { IMAGE_TYPES, uploadToStorage } from "../api/upload";
import { usersApi } from "../api/users.api";
import { api, reloadUser } from "../auth/session-client";
import { useSession } from "../auth/session-store";
import type { Me } from "../types/api";
import { Alert } from "../ui/alert";
import { Avatar } from "../ui/avatar";
import { Button } from "../ui/button";
import { Field } from "../ui/field";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { MapPin } from "lucide-react";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { LocationPicker } from "../location/location-picker";
import { AVATAR_MAX_BYTES, profileSchema } from "../lib/profile-schema";
import { Section, Title } from "./section";

const users = usersApi(api);

export function ProfileForm({ title = "Edit profile" }: { title?: string }) {
  const user = useSession((s) => s.user);
  if (!user) return null;
  return (
    <div className="grid max-w-2xl gap-5">
      <Title>{title}</Title>
      <Photo user={user} />
      <Details user={user} />
    </div>
  );
}

function Photo({ user }: { user: Me }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      await reloadUser();
      toast.success(done);
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function choose(file: File | undefined) {
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) return setError("Choose a JPG, PNG or WebP image.");
    if (file.size > AVATAR_MAX_BYTES) return setError("Choose an image smaller than 5 MB.");
    void run(async () => {
      const ticket = await users.presignAvatar({ contentType: file.type, sizeBytes: file.size });
      await uploadToStorage(ticket.upload, file);
      await users.confirmAvatar(ticket.uploadId);
    }, "Photo updated");
  }

  return (
    <Section title="Photo">
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap items-center gap-4">
        <Avatar key={user.avatarUrl} name={user.fullName} src={user.avatarUrl} className="size-20 text-xl" />
        <input ref={input} type="file" accept={IMAGE_TYPES.join(",")} className="sr-only" tabIndex={-1} aria-label="Profile photo" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
        <Button type="button" variant="outline" loading={busy} onClick={() => input.current?.click()}>{user.avatarUrl ? "Change photo" : "Upload photo"}</Button>
        {user.avatarUrl && <Button type="button" variant="ghost" disabled={busy} onClick={() => run(() => users.removeAvatar(), "Photo removed")}>Remove</Button>}
      </div>
    </Section>
  );
}

function Details({ user }: { user: Me }) {
  const [place, setPlace] = useState(() => (user.location ? { id: user.location.id, label: [user.location.area, user.location.city].filter(Boolean).join(", ") } : null));
  const form = useForm<z.infer<typeof profileSchema>>({ resolver: zodResolver(profileSchema), defaultValues: { fullName: user.fullName, bio: user.bio ?? "" } });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async ({ fullName, bio }) => {
    try {
      await users.update({ fullName, bio: bio.trim() || null, locationId: place?.id ?? null });
      await reloadUser();
      toast.success("Profile saved");
    } catch (error) {
      if (error instanceof ApiError) {
        for (const { field, messages } of error.fieldErrors) if (field === "fullName" || field === "bio") form.setError(field, { message: messages.join(". ") });
      }
      form.setError("root", { message: userMessage(error) });
    }
  });

  return (
    <Section title="Details" description="Your name, introduction and city are public. Your email address is not shown to others.">
      <form onSubmit={submit} className="grid gap-4" noValidate>
        {errors.root && <Alert>{errors.root.message}</Alert>}
        <Field label="Full name" error={errors.fullName?.message}>{(p) => <Input {...p} {...form.register("fullName")} autoComplete="name" />}</Field>
        <Field label="About you" error={errors.bio?.message}>{(p) => <Textarea {...p} {...form.register("bio")} maxLength={500} />}</Field>
        <div className="grid gap-1.5">
          <span className="text-sm font-medium">City or area</span>
          <div className="flex flex-wrap gap-2">
            <LocationPicker requireCity value={place ? { ...place, type: "CITY" } : null} onSelect={(l) => setPlace(l)}>
              <Button type="button" variant="outline" className="h-11"><MapPin aria-hidden /> {place?.label ?? "Choose"}</Button>
            </LocationPicker>
            {place && <Button type="button" variant="ghost" className="h-11" onClick={() => setPlace(null)}>Clear</Button>}
          </div>
        </div>
        <Button type="submit" className="justify-self-start" loading={isSubmitting}>Save changes</Button>
      </form>
    </Section>
  );
}
