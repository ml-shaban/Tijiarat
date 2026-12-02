"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { userMessage } from "../api/error";
import { logout } from "./session-client";

export function useSignOut(destination = "/login") {
  const router = useRouter();
  const queries = useQueryClient();
  return async () => {
    try {
      await logout();
      queries.clear();
      router.replace(destination);
    } catch (error) {
      toast.error(userMessage(error));
    }
  };
}
