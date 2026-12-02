// Mirrors listing.mapper.ts, categories/locations services, users.publicProfile and reviews.service in the backend.

export type ListingStatus = "DRAFT" | "PENDING_REVIEW" | "ACTIVE" | "REJECTED" | "SOLD" | "EXPIRED" | "ARCHIVED" | "REMOVED";
export type ListingCondition = "NEW" | "USED" | "REFURBISHED";
export type SearchSort = "relevance" | "recent" | "price_asc" | "price_desc" | "popular";

export interface NamedRef {
  id: string;
  name: string;
}

export interface ListingPlace {
  id: string;
  area: NamedRef | null;
  city: NamedRef | null;
  province: NamedRef | null;
}

export interface ListingCard {
  id: string;
  slug: string;
  title: string;
  price: number;
  currency: string;
  negotiable: boolean;
  condition: ListingCondition | null;
  brand: string | null;
  status: ListingStatus;
  location: ListingPlace;
  coverImage: string | null;
  featured: boolean;
  publishedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface ListingImage {
  id: string;
  url: string | null;
  thumbUrl: string | null;
  width: number | null;
  height: number | null;
  isCover: boolean;
  position: number;
}

export interface ListingDetail extends ListingCard {
  description: string;
  attributes: Record<string, string | number | boolean> | null;
  category: { id: string; name: string; slug: string };
  images: ListingImage[];
  coordinates: { latitude: number; longitude: number; approximate: boolean } | null;
  seller: { id: string; fullName: string; avatarUrl: string | null; memberSince: string; phoneVerified: boolean };
  contact: { allowChat: boolean; phone: string | null };
  stats: { views: number; favorites: number };
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
  image: string | null;
  sortOrder: number;
  listingCount: number;
  children: Category[];
}

export interface CategoryDetail {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
  image: string | null;
  breadcrumbs: { id: string; name: string; slug: string }[];
  children: { id: string; name: string; slug: string; icon: string | null; image: string | null }[];
}

export interface CategoryAttribute {
  key: string;
  label: string;
  type: "TEXT" | "NUMBER" | "SELECT" | "BOOLEAN";
  required: boolean;
  options: string[] | null;
  min: number | null;
  max: number | null;
  unit: string | null;
}

export type LocationType = "COUNTRY" | "PROVINCE" | "CITY" | "AREA";

export interface Location {
  id: string;
  type: LocationType;
  name: string;
  slug: string;
  latitude: number | null;
  longitude: number | null;
}

export interface LocationWithPath extends Location {
  path: Location[];
}

export interface LocationMatch extends Location {
  label: string;
}

export interface RatingSummary {
  average: number | null;
  count: number;
  verifiedCount: number;
  verifiedAverage: number | null;
  distribution: Record<string, number>;
}

export interface PublicProfile {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  bio: string | null;
  memberSince: string;
  phoneVerified: boolean;
  city: string | null;
  rating: RatingSummary;
}

export interface Review {
  id: string;
  rating: number;
  comment: string | null;
  verified: boolean;
  reply: string | null;
  createdAt: string;
  reviewer: { id: string | null; fullName: string; avatarUrl: string | null };
  listing: { id: string; slug: string; title: string } | null;
}

export type ReportTargetType = "LISTING" | "USER" | "CONVERSATION" | "REVIEW";
export type ReportReason = "SPAM" | "SCAM" | "PROHIBITED_ITEM" | "INAPPROPRIATE" | "HARASSMENT" | "FAKE_LISTING" | "WRONG_CATEGORY" | "OTHER";

export interface SessionInfo {
  id: string;
  deviceName: string | null;
  userAgent: string | null;
  ip: string | null;
  lastUsedAt: string;
  createdAt: string;
  current: boolean;
}

export interface PresignedUpload {
  uploadId: string;
  upload: { url: string; fields: Record<string, string> };
  maxBytes: number;
}
