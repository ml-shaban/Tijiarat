"use client";

import { AccountSummary } from "@tijiarat/shared/layout/account-summary";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Button } from "@tijiarat/shared/ui/button";
import Link from "next/link";
import { Section, Title } from "@tijiarat/shared/account/section";
import { VerifyPhone } from "@/components/account/verify-phone";

export default function AccountPage() {
  const user = useSession((s) => s.user);
  if (!user) return null;
  return (
    <div className="grid max-w-2xl gap-5">
      <Title>My account</Title>
      <VerifyPhone />
      <AccountSummary />
      <Section title="Public profile" description={user.bio || "Add a short introduction so buyers and sellers know who they are dealing with."}>
        {user.location && <p className="text-sm">{[user.location.area, user.location.city, user.location.province].filter(Boolean).join(", ")}</p>}
        <div className="flex flex-wrap gap-2">
          <Button asChild><Link href="/account/edit">Edit profile</Link></Button>
          <Button asChild variant="outline"><Link href={`/user/${user.id}`}>See what others see</Link></Button>
        </div>
      </Section>
    </div>
  );
}
