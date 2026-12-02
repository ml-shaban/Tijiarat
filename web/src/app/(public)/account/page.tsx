"use client";

import { RequireAuth } from "@tijiarat/shared/auth/require-auth";
import { SignOutButton } from "@tijiarat/shared/auth/sign-out-button";
import { AccountSummary } from "@tijiarat/shared/layout/account-summary";

export default function AccountPage() {
  return (
    <RequireAuth>
      <div className="mx-auto grid max-w-xl gap-5 px-4 py-10">
        <h1 className="font-display text-2xl font-bold">My account</h1>
        <AccountSummary />
        <div><SignOutButton /></div>
      </div>
    </RequireAuth>
  );
}
