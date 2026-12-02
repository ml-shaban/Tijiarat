"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { authApi } from "@tijiarat/shared/api/users.api";
import { userMessage } from "@tijiarat/shared/api/error";
import { LoginForm } from "@tijiarat/shared/auth/login-form";
import { safeNextPath } from "@tijiarat/shared/lib/redirect";
import { api, verifyOtp } from "@tijiarat/shared/session/session-client";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Button } from "@tijiarat/shared/ui/button";
import { Field } from "@tijiarat/shared/ui/field";
import { Input } from "@tijiarat/shared/ui/input";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { codeSchema, phoneSchema } from "@/lib/validation";
import { useCountdown } from "@/lib/use-countdown";

export function LoginPanel() {
  const [method, setMethod] = useState<"password" | "code">("password");
  const tab = (value: typeof method, label: string) => (
    <button type="button" aria-pressed={method === value} onClick={() => setMethod(value)} className={`h-10 rounded-lg text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring ${method === value ? "bg-card shadow-card" : "text-muted-foreground"}`}>{label}</button>
  );
  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="group" aria-label="How to sign in">
        {tab("password", "Password")}
        {tab("code", "SMS code")}
      </div>
      {method === "password" ? (
        <>
          <LoginForm />
          <button type="button" className="justify-self-start text-sm font-semibold text-primary hover:underline" onClick={() => setMethod("code")}>Forgot your password? Sign in with an SMS code</button>
        </>
      ) : <CodeForm />}
    </div>
  );
}

const schema = z.object({ phone: phoneSchema, otp: z.string() });

function CodeForm() {
  const router = useRouter();
  const next = safeNextPath(useSearchParams().get("next"), "/account");
  const status = useSession((s) => s.status);
  const [sent, setSent] = useState(false);
  const [wait, startWait] = useCountdown();
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { phone: "", otp: "" } });
  const { errors, isSubmitting } = form.formState;

  useEffect(() => {
    if (status === "authenticated") router.replace(next);
  }, [status, next, router]);

  async function send(phone: string) {
    const result = await authApi(api).sendLoginOtp(phone);
    setSent(true);
    startWait(result.resendAfter);
  }

  const submit = form.handleSubmit(async ({ phone, otp }) => {
    try {
      if (!sent) return await send(phone);
      if (!codeSchema.safeParse(otp).success) return form.setError("otp", { message: "Enter the code from the SMS" });
      await verifyOtp({ phone, otp: otp.trim() });
    } catch (error) {
      form.setError("root", { message: userMessage(error) });
    }
  });

  const resend = async () => {
    form.clearErrors();
    try {
      await send(form.getValues("phone"));
    } catch (error) {
      form.setError("root", { message: userMessage(error) });
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      {errors.root && <Alert>{errors.root.message}</Alert>}
      <Field label="Mobile number" error={errors.phone?.message}>
        {(p) => <Input {...p} {...form.register("phone")} readOnly={sent} type="tel" autoComplete="tel" placeholder="03001234567" />}
      </Field>
      {sent && (
        <>
          <p role="status" className="text-sm text-muted-foreground">If an account uses this number, a code is on its way.</p>
          <Field label="Code" error={errors.otp?.message}>
            {(p) => <Input {...p} {...form.register("otp")} autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={8} />}
          </Field>
        </>
      )}
      <Button type="submit" size="lg" loading={isSubmitting}>{sent ? "Sign in" : "Send code"}</Button>
      {sent && (
        <div className="flex flex-wrap justify-between gap-2 text-sm font-semibold text-primary">
          <button type="button" onClick={resend} disabled={wait > 0} className="disabled:text-muted-foreground">{wait > 0 ? `Resend in ${wait}s` : "Resend code"}</button>
          <button type="button" onClick={() => { setSent(false); form.reset({ phone: form.getValues("phone"), otp: "" }); }}>Change number</button>
        </div>
      )}
    </form>
  );
}
