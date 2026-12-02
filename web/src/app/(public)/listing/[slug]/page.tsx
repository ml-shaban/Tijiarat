import { config } from "@tijiarat/shared/config";
import { conditionLabel, formatDate, formatPrice, monthYear, placeLabel } from "@tijiarat/shared/lib/format";
import type { ListingDetail } from "@tijiarat/shared/marketplace";
import { Alert } from "@tijiarat/shared/ui/alert";
import { Avatar } from "@tijiarat/shared/ui/avatar";
import { Badge } from "@tijiarat/shared/ui/badge";
import { BadgeCheck, MapPin, Star } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ContactPanel } from "@/components/listings/contact-panel";
import { Gallery } from "@/components/listings/gallery";
import { ListingGrid } from "@/components/listings/listing-card";
import { ReportDialog } from "@/components/listings/report-dialog";
import { optional, orNotFound, publicData, visitorData } from "@/lib/server-api";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const listing = await orNotFound(visitorData.listing((await params).slug));
  const title = `${listing.title}, ${formatPrice(listing.price, listing.currency)}`;
  const description = listing.description.replace(/\s+/g, " ").slice(0, 160);
  const image = listing.images.find((i) => i.isCover)?.url ?? listing.images[0]?.url;
  return {
    title,
    description,
    alternates: { canonical: `/listing/${listing.slug}` },
    openGraph: { type: "website", title, description, url: `/listing/${listing.slug}`, ...(image && { images: [image] }) },
    ...(listing.status !== "ACTIVE" && { robots: { index: false } }),
  };
}

function structuredData(listing: ListingDetail) {
  const data = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: listing.title,
    description: listing.description.slice(0, 500),
    image: listing.images.flatMap((i) => (i.url ? [i.url] : [])),
    ...(listing.brand && { brand: { "@type": "Brand", name: listing.brand } }),
    offers: {
      "@type": "Offer",
      price: listing.price,
      priceCurrency: listing.currency,
      url: `${config.urls.web}/listing/${listing.slug}`,
      availability: `https://schema.org/${listing.status === "ACTIVE" ? "InStock" : "SoldOut"}`,
    },
  };
  // Escape "<" so seller-written text can never close the script element.
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export default async function ListingPage({ params }: Props) {
  const listing = await orNotFound(visitorData.listing((await params).slug));
  const [attributes, profile, sellerListings, similar] = await Promise.all([
    optional(publicData.attributes(listing.category.id)),
    optional(visitorData.profile(listing.seller.id)),
    optional(visitorData.sellerListings(listing.seller.id, 1, 5)),
    optional(publicData.search({ category: listing.category.id, sort: "recent", limit: 9 })),
  ]);
  const others = sellerListings?.items.filter((l) => l.id !== listing.id).slice(0, 4) ?? [];
  const related = similar?.items.filter((l) => l.id !== listing.id && !others.some((o) => o.id === l.id)).slice(0, 8) ?? [];

  const specs: [string, string][] = [
    ["Category", listing.category.name],
    ...(listing.condition ? [["Condition", conditionLabel[listing.condition]] as [string, string]] : []),
    ...(listing.brand ? [["Brand", listing.brand] as [string, string]] : []),
    ...Object.entries(listing.attributes ?? {}).map(([key, value]): [string, string] => {
      const definition = attributes?.find((a) => a.key === key);
      const text = typeof value === "boolean" ? (value ? "Yes" : "No") : String(value);
      return [definition?.label ?? key.replace(/_/g, " "), definition?.unit ? `${text} ${definition.unit}` : text];
    }),
  ];
  const card = "rounded-xl border border-border bg-card p-4 sm:p-5";

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-6 sm:px-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredData(listing) }} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr] lg:gap-x-6">
        <div className="min-w-0"><Gallery images={listing.images} title={listing.title} /></div>

        <aside className="grid content-start gap-4 lg:row-span-2">
          <div className={`${card} grid gap-3`}>
            {listing.status === "SOLD" && <Alert>This item has been sold.</Alert>}
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-display text-3xl font-bold">{formatPrice(listing.price, listing.currency)}</p>
              {listing.negotiable && <Badge>Negotiable</Badge>}
              {listing.featured && <Badge className="bg-primary text-primary-foreground">Featured</Badge>}
            </div>
            <h1 className="text-lg font-semibold leading-snug">{listing.title}</h1>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><MapPin className="size-4" aria-hidden /> {placeLabel(listing.location)}</p>
            <p className="text-sm text-muted-foreground">
              {listing.condition && `${conditionLabel[listing.condition]} · `}Posted {formatDate(listing.publishedAt ?? listing.createdAt)}
            </p>
            <ContactPanel listing={{ id: listing.id, title: listing.title, status: listing.status, sellerId: listing.seller.id, allowChat: listing.contact.allowChat }} />
          </div>
          <section className={`${card} grid gap-3`} aria-label="Seller">
            <Link href={`/user/${listing.seller.id}`} className="flex items-center gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Avatar name={listing.seller.fullName} src={listing.seller.avatarUrl} className="size-12" />
              <span className="min-w-0">
                <span className="block truncate font-semibold">{listing.seller.fullName}</span>
                <span className="block text-sm text-muted-foreground">Member since {monthYear(listing.seller.memberSince)}</span>
              </span>
            </Link>
            {listing.seller.phoneVerified && <p className="flex items-center gap-1.5 text-sm"><BadgeCheck className="size-4 text-primary" aria-hidden /> Phone number verified</p>}
            {!!profile?.rating.count && (
              <p className="flex items-center gap-1.5 text-sm"><Star className="size-4 fill-primary text-primary" aria-hidden /> {profile.rating.average} from {profile.rating.count} {profile.rating.count === 1 ? "review" : "reviews"}</p>
            )}
            {profile?.bio && <p className="line-clamp-3 text-sm text-muted-foreground">{profile.bio}</p>}
            <Link href={`/user/${listing.seller.id}`} className="text-sm font-semibold text-primary hover:underline">View profile</Link>
          </section>
          <p className="rounded-xl bg-mint p-4 text-sm text-primary-hover">Meet in a public place and check the item before you pay. Never send money in advance.</p>
          <ReportDialog targetType="LISTING" targetId={listing.id} label="Report this listing" />
        </aside>

        <div className="grid min-w-0 content-start gap-4">
          <section className={`${card} grid gap-3`}>
            <h2 className="font-display text-lg font-semibold">Description</h2>
            <p className="whitespace-pre-line break-words leading-relaxed">{listing.description}</p>
          </section>
          <section className={`${card} grid gap-3`}>
            <h2 className="font-display text-lg font-semibold">Details</h2>
            <dl className="grid gap-x-8 sm:grid-cols-2">
              {specs.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 border-b border-border py-2 text-sm">
                  <dt className="capitalize text-muted-foreground">{label}</dt><dd className="break-words text-right font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>

      {others.length > 0 && (
        <section className="grid gap-4"><h2 className="font-display text-xl font-bold">More from this seller</h2><ListingGrid listings={others} /></section>
      )}
      {related.length > 0 && (
        <section className="grid gap-4"><h2 className="font-display text-xl font-bold">Similar listings</h2><ListingGrid listings={related} /></section>
      )}
    </div>
  );
}
