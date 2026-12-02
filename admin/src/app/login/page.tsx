import { LoginForm } from "@tijiarat/shared/auth/login-form";
import { AuthLayout } from "@tijiarat/shared/layout/auth-layout";
import type { Metadata } from "next";
import { Suspense } from "react";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <AuthLayout product="Admin" title="Admin sign in" description="For Tijiarat administrators.">
      <Suspense>
        <LoginForm minRole="ADMIN" />
      </Suspense>
    </AuthLayout>
  );
}
