import { monthYear, formatDate } from "@tijiarat/shared/lib/format";
import { EmptyState } from "@tijiarat/shared/layout/states";
import { Avatar } from "@tijiarat/shared/ui/avatar";
import { BadgeCheck, Star } from "lucide-react";
import type { Metadata } from "next";
import { ListingGrid } from "@/components/listings/listing-card";
import { Pagination } from "@/components/listings/pagination";
import { ReportDialog } from "@/components/listings/report-dialog";
import { optional, orNotFound, visitorData } from "@/lib/server-api";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const profile = await orNotFound(visitorData.profile((await params).id));
  return { title: `${profile.fullName}'s listings`, description: profile.bio?.slice(0, 160) };
}

export default async function ProfilePage({ params, searchParams }: Props) {
  const { id } = await params;
  const page = Math.max(1, Math.floor(Number((await searchParams).page)) || 1);
  const profile = await orNotFound(visitorData.profile(id));
  const [listings, reviews] = await Promise.all([visitorData.sellerListings(id, page, 24), profile.rating.count ? optional(visitorData.reviews(id)) : null]);

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-8 sm:px-6">
      <header className="grid gap-3 rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={profile.fullName} src={profile.avatarUrl} className="size-16 text-lg" />
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold">{profile.fullName}</h1>
            <p className="text-sm text-muted-foreground">Member since {monthYear(profile.memberSince)}{profile.city && ` · ${profile.city}`}</p>
          </div>
        </div>
        {profile.phoneVerified && <p className="flex items-center gap-1.5 text-sm"><BadgeCheck className="size-4 text-primary" aria-hidden /> Phone number verified</p>}
        {!!profile.rating.count && <p className="flex items-center gap-1.5 text-sm"><Star className="size-4 fill-primary text-primary" aria-hidden /> {profile.rating.average} from {profile.rating.count} {profile.rating.count === 1 ? "review" : "reviews"}</p>}
        {profile.bio && <p className="max-w-prose whitespace-pre-line text-sm">{profile.bio}</p>}
        <ReportDialog targetType="USER" targetId={profile.id} label="Report this user" />
      </header>
      <section className="grid gap-4">
        <h2 className="font-display text-xl font-bold">Listings</h2>
        {listings.items.length ? (
          <>
            <ListingGrid listings={listings.items} />
            <Pagination meta={listings.meta} href={(n) => `/user/${id}${n > 1 ? `?page=${n}` : ""}`} />
          </>
        ) : <EmptyState title="No listings right now" />}
      </section>
      {!!reviews?.items.length && (
        <section className="grid gap-4">
          <h2 className="font-display text-xl font-bold">Reviews</h2>
          <ul className="grid gap-3">
            {reviews.items.map((review) => (
              <li key={review.id} className="grid gap-2 rounded-xl border border-border bg-card p-4">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold">{review.reviewer.fullName}</span>
                  <span aria-label={`${review.rating} out of 5`} className="flex">{[1, 2, 3, 4, 5].map((n) => <Star key={n} aria-hidden className={n <= review.rating ? "size-4 fill-primary text-primary" : "size-4 text-border"} />)}</span>
                  <span className="text-muted-foreground">{formatDate(review.createdAt)}{review.verified && " · Verified purchase"}</span>
                </p>
                {review.comment && <p className="text-sm">{review.comment}</p>}
                {review.reply && <p className="rounded-lg bg-muted p-3 text-sm"><span className="font-semibold">Seller replied: </span>{review.reply}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
