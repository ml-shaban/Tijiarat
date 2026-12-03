import type { Metadata } from "next";
import { Suspense } from "react";
import { EditListing } from "@/components/wizard/wizard";

export const metadata: Metadata = { title: "Edit listing" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Suspense><EditListing id={id} /></Suspense>;
}
