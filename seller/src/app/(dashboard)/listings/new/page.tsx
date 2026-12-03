import type { Metadata } from "next";
import { Suspense } from "react";
import { NewListing } from "@/components/wizard/wizard";

export const metadata: Metadata = { title: "Create listing" };

export default function Page() {
  return <Suspense><NewListing /></Suspense>;
}
