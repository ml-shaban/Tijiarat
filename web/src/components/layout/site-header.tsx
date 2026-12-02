"use client";

import { config } from "@tijiarat/shared/config";
import { Logo } from "@tijiarat/shared/layout/logo";
import { UserMenu } from "@tijiarat/shared/layout/user-menu";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Button } from "@tijiarat/shared/ui/button";
import { Skeleton } from "@tijiarat/shared/ui/skeleton";
import { Plus } from "lucide-react";
import Link from "next/link";

export function SiteHeader() {
  const status = useSession((s) => s.status);
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:gap-3 sm:px-6">
        <Link href="/" aria-label="Tijiarat home" className="mr-auto rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Logo />
        </Link>
        {status === "loading" ? (
          <Skeleton className="h-9 w-20" />
        ) : status === "authenticated" ? (
          <UserMenu accountHref="/account" signOutTo="/" />
        ) : (
          <>
            <Button asChild variant="ghost"><Link href="/login">Sign in</Link></Button>
            <Button asChild variant="ghost" className="hidden sm:inline-flex"><Link href="/register">Register</Link></Button>
          </>
        )}
        <Button asChild><a href={config.urls.seller}><Plus aria-hidden /> Sell</a></Button>
      </div>
    </header>
  );
}
