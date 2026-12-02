import { AuthLayout } from "@tijiarat/shared/layout/auth-layout";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoginPanel } from "@/components/auth/login-panel";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default function Page() {
  return (
    <AuthLayout title="Sign in" description="Welcome back to Tijiarat." footer={<>New to Tijiarat? <Link className="font-semibold text-primary hover:underline" href="/register">Create an account</Link></>}>
      <Suspense>
        <LoginPanel />
      </Suspense>
    </AuthLayout>
  );
}
