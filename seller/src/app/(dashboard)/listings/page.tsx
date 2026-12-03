import type { Metadata } from "next";
import { Suspense } from "react";
import { MyListings } from "@/components/listings/my-listings";

export const metadata: Metadata = { title: "My listings" };

export default function Page() {
  return <Suspense><MyListings /></Suspense>;
}
