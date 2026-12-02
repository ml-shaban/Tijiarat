import { RegisterForm } from "@tijiarat/shared/auth/register-form";
import { AuthLayout } from "@tijiarat/shared/layout/auth-layout";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

export const metadata: Metadata = { title: "Create your account", robots: { index: false } };

export default function Page() {
  return (
    <AuthLayout title="Create your account" description="One account for buying and selling." footer={<>Already registered? <Link className="font-semibold text-primary hover:underline" href="/login">Sign in</Link></>}>
      <Suspense>
        <RegisterForm />
      </Suspense>
    </AuthLayout>
  );
}
