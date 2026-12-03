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

/** `GET /listings/mine`: a card plus what only the seller needs. */
export interface OwnerListingCard extends ListingCard {
  category: { id: string; name: string; slug: string };
  views: number;
  favorites: number;
  rejectionReason: string | null;
}

/** `GET /listings/{id}/preview` and every owner write. */
export interface OwnerListing extends ListingDetail {
  rejectionReason: string | null;
  soldAt: string | null;
  contact: ListingDetail["contact"] & { showPhone: boolean };
}

export interface SellerSummary {
  total: number;
  byStatus: Record<ListingStatus, number>;
  views: number;
  favorites: number;
  topViewed: OwnerListingCard[];
  topFavorited: OwnerListingCard[];
}

export interface DailyViews {
  days: number;
  total: number;
  points: { date: string; views: number }[];
}

export interface ListingStats {
  id: string;
  status: ListingStatus;
  views: number;
  favorites: number;
  publishedAt: string | null;
  expiresAt: string | null;
  daysRemaining: number | null;
}

/** What `POST /listings` and `PATCH /listings/{id}` accept. */
export interface ListingInput {
  title: string;
  description: string;
  categoryId: string;
  price: number;
  negotiable: boolean;
  condition: ListingCondition | null;
  brand?: string | null;
  attributes: Record<string, string | number | boolean>;
  locationId: string;
  showPhone: boolean;
  allowChat: boolean;
}

export interface Conversation {
  id: string;
  role: "buyer" | "seller";
  listing: { id: string; slug: string; title: string; price: number; currency: string; status: ListingStatus; available: boolean; coverImage: string | null };
  otherUser: { id: string; fullName: string; avatarUrl: string | null };
  lastMessage: { preview: string; senderId: string | null; at: string } | null;
  unreadCount: number;
  otherLastReadAt: string | null;
  archived: boolean;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  clientMessageId: string | null;
  createdAt: string;
}

export type NotificationType =
  | "NEW_MESSAGE" | "LISTING_APPROVED" | "LISTING_REJECTED" | "LISTING_REMOVED" | "LISTING_EXPIRED"
  | "LISTING_FAVORITED" | "FAVORITE_PRICE_DROP" | "FAVORITE_SOLD" | "REVIEW_RECEIVED" | "SYSTEM";

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, string> | null;
  read: boolean;
  createdAt: string;
}

export interface NotificationPreferences {
  push: boolean;
  email: boolean;
  mutedTypes: NotificationType[];
  mutableTypes: NotificationType[];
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

/** A place a person picked: browsing allows a province; listings and profiles need a city or area. */
export interface SelectedLocation {
  id: string;
  type: Exclude<LocationType, "COUNTRY">;
  label: string;
}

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

export interface PresignedImage {
  imageId: string;
  upload: { url: string; fields: Record<string, string> };
  maxBytes: number;
}

export interface PresignedUpload {
  uploadId: string;
  upload: { url: string; fields: Record<string, string> };
  maxBytes: number;
}
