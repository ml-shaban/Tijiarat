import type { Metadata } from "next";
import { ProfileForm } from "@tijiarat/shared/account/profile-form";

export const metadata: Metadata = { title: "Edit profile" };

export default function Page() {
  return <ProfileForm />;
}
