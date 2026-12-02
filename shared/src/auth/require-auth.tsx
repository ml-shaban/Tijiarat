"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { ErrorState, ForbiddenState, PageLoading } from "../layout/states";
import { hasRole } from "../lib/permissions";
import { loginPath } from "../lib/redirect";
import type { Role } from "../types/api";
import { SignOutButton } from "./sign-out-button";
import { restoreSession } from "./session-client";
import { useSession } from "./session-store";

/**
 * Renders children only for a signed-in account with at least `minRole`.
 * A signed-in account with too low a role sees a refusal instead of a redirect, so it can never loop.
 */
export function RequireAuth({ minRole = "USER", children }: { minRole?: Role; children: React.ReactNode }) {
  const { status, user } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === "anonymous") router.replace(loginPath(pathname));
  }, [status, pathname, router]);

  if (status === "error") {
    return <ErrorState title="We couldn't check your sign-in" description="The server did not respond. Your session is still saved." onRetry={() => void restoreSession()} />;
  }
  if (status !== "authenticated" || !user) return <PageLoading />;
  if (!hasRole(user.role, minRole)) return <ForbiddenState action={<SignOutButton />} />;
  return children;
}
