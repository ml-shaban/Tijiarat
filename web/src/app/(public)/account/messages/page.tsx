import type { Metadata } from "next";
import { Suspense } from "react";
import { Messages } from "@/components/account/messages";

export const metadata: Metadata = { title: "Messages" };

export default function Page() {
  return <Suspense><Messages /></Suspense>;
}
