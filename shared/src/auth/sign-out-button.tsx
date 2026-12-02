"use client";

import { LogOut } from "lucide-react";
import { Button } from "../ui/button";
import { useSignOut } from "./use-sign-out";

export function SignOutButton() {
  const signOut = useSignOut();
  return (
    <Button variant="outline" onClick={signOut}>
      <LogOut aria-hidden /> Sign out
    </Button>
  );
}
