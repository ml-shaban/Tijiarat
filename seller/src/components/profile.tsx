"use client";

import { NotificationPreferences } from "@tijiarat/shared/account/notification-preferences";
import { ProfileForm } from "@tijiarat/shared/account/profile-form";
import { Section } from "@tijiarat/shared/account/section";
import { config } from "@tijiarat/shared/config";
import { AccountSummary } from "@tijiarat/shared/layout/account-summary";
import { useSession } from "@tijiarat/shared/session/session-store";
import { Button } from "@tijiarat/shared/ui/button";
import { ExternalLink } from "lucide-react";
import Link from "next/link";

export function Profile() {
  const user = useSession((s) => s.user);
  if (!user) return null;
  return (
    <div className="grid max-w-2xl gap-5">
      <ProfileForm title="Profile" />
      <AccountSummary />
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline"><a href={`${config.urls.web}/user/${user.id}`}><ExternalLink aria-hidden /> View public profile</a></Button>
        <Button asChild variant="outline"><a href={`${config.urls.web}/account`}>Verify phone</a></Button>
        <Button asChild variant="outline"><a href={`${config.urls.web}/account/security`}>Password and sessions</a></Button>
      </div>
      <Section title="Contact preferences" description="Chat and phone visibility are chosen on each listing, in its Location step. Buyers see your phone number only where you allow it.">
        <Button asChild variant="outline" className="justify-self-start"><Link href="/listings">Go to my listings</Link></Button>
      </Section>
      <NotificationPreferences />
    </div>
  );
}
