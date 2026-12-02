"use client";

import { useEffect } from "react";
import { restoreSession } from "./session-client";
import { useSession } from "./session-store";

let started = false;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if (!started && useSession.getState().status === "loading") {
      started = true;
      void restoreSession();
    }
  }, []);
  return children;
}
