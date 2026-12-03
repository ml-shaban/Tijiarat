import type { Metadata } from "next";
import { ListingDetailPage } from "@/components/listings/listing-detail";

export const metadata: Metadata = { title: "Listing" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ListingDetailPage id={id} />;
}
