"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { ApiError, userMessage } from "../api/error";
import { safeNextPath } from "../lib/redirect";
import { Alert } from "../ui/alert";
import { Button } from "../ui/button";
import { Field } from "../ui/field";
import { Input } from "../ui/input";
import { PasswordInput } from "../ui/password-input";
import { registerSchema, type RegisterValues } from "./schemas";
import { register as createAccount } from "./session-client";
import { useSession } from "./session-store";

export function RegisterForm() {
  const router = useRouter();
  const next = safeNextPath(useSearchParams().get("next"), "/account");
  const status = useSession((s) => s.status);
  const form = useForm<RegisterValues>({ resolver: zodResolver(registerSchema), defaultValues: { fullName: "", email: "", phone: "", password: "" } });
  const { errors, isSubmitting } = form.formState;

  useEffect(() => {
    if (status === "authenticated") router.replace(next);
  }, [status, next, router]);

  const submit = form.handleSubmit(async ({ fullName, email, phone, password }) => {
    try {
      await createAccount({ fullName, password, ...(email && { email }), ...(phone && { phone }) });
    } catch (error) {
      const fields = error instanceof ApiError ? error.fieldErrors : [];
      for (const { field, messages } of fields) {
        if (field === "fullName" || field === "email" || field === "phone" || field === "password") form.setError(field, { message: messages.join(". ") });
      }
      form.setError("root", { message: userMessage(error) });
    }
  });

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      {errors.root && <Alert>{errors.root.message}</Alert>}
      <Field label="Full name" error={errors.fullName?.message}>
        {(props) => <Input {...props} {...form.register("fullName")} autoComplete="name" />}
      </Field>
      <Field label="Email" hint="Add an email, a phone number, or both." error={errors.email?.message}>
        {(props) => <Input {...props} {...form.register("email")} type="email" autoComplete="email" />}
      </Field>
      <Field label="Mobile number" error={errors.phone?.message}>
        {(props) => <Input {...props} {...form.register("phone")} type="tel" autoComplete="tel" placeholder="03001234567" />}
      </Field>
      <Field label="Password" hint="At least 8 characters, with a letter and a number." error={errors.password?.message}>
        {(props) => <PasswordInput {...props} {...form.register("password")} autoComplete="new-password" />}
      </Field>
      <Button type="submit" size="lg" loading={isSubmitting}>Create account</Button>
    </form>
  );
}
