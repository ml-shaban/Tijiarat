import { LoginForm } from "@tijiarat/shared/auth/login-form";
import { config } from "@tijiarat/shared/config";
import { AuthLayout } from "@tijiarat/shared/layout/auth-layout";
import type { Metadata } from "next";
import { Suspense } from "react";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <AuthLayout product="Seller" title="Sign in to sell" description="Use your Tijiarat account."
      footer={<>New to Tijiarat? <a className="font-semibold text-primary hover:underline" href={`${config.urls.web}/register`}>Create an account</a></>}>
      <Suspense>
        <LoginForm minRole="USER" />
      </Suspense>
    </AuthLayout>
  );
}
