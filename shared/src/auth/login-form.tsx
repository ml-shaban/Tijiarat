"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { userMessage } from "../api/error";
import { ForbiddenState } from "../layout/states";
import { hasRole } from "../lib/permissions";
import { safeNextPath } from "../lib/redirect";
import type { Role } from "../types/api";
import { Alert } from "../ui/alert";
import { Button } from "../ui/button";
import { Field } from "../ui/field";
import { PasswordInput } from "../ui/password-input";
import { Input } from "../ui/input";
import { loginSchema, type LoginValues } from "./schemas";
import { login } from "./session-client";
import { useSession } from "./session-store";
import { SignOutButton } from "./sign-out-button";

export function LoginForm({ minRole = "USER" }: { minRole?: Role }) {
  const router = useRouter();
  const next = safeNextPath(useSearchParams().get("next"));
  const { status, user } = useSession();
  const allowed = !!user && hasRole(user.role, minRole);
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { identifier: "", password: "" } });
  const { errors, isSubmitting } = form.formState;

  useEffect(() => {
    if (status === "authenticated" && allowed) router.replace(next);
  }, [status, allowed, next, router]);

  if (status === "authenticated" && !allowed) return <ForbiddenState action={<SignOutButton />} />;

  const submit = form.handleSubmit(async (values) => {
    try {
      await login(values);
    } catch (error) {
      form.setError("root", { message: userMessage(error) });
    }
  });

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      {errors.root && <Alert>{errors.root.message}</Alert>}
      <Field label="Email or phone number" error={errors.identifier?.message}>
        {(props) => <Input {...props} {...form.register("identifier")} autoComplete="username" />}
      </Field>
      <Field label="Password" error={errors.password?.message}>
        {(props) => <PasswordInput {...props} {...form.register("password")} autoComplete="current-password" />}
      </Field>
      <Button type="submit" size="lg" loading={isSubmitting}>Sign in</Button>
    </form>
  );
}
