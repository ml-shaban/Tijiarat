import { create } from "zustand";
import type { Me } from "../types/api";

export type SessionStatus = "loading" | "authenticated" | "anonymous" | "error";

interface SessionState {
  status: SessionStatus;
  user: Me | null;
  /** Memory only: never written to localStorage or a readable cookie. */
  accessToken: string | null;
  signedIn: (user: Me) => void;
  signedOut: () => void;
  failed: () => void;
  loading: () => void;
}

export const useSession = create<SessionState>()((set) => ({
  status: "loading",
  user: null,
  accessToken: null,
  signedIn: (user) => set({ status: "authenticated", user }),
  signedOut: () => set({ status: "anonymous", user: null, accessToken: null }),
  failed: () => set({ status: "error" }),
  loading: () => set({ status: "loading" }),
}));
