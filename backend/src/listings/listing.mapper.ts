import { Prisma, Role } from '@prisma/client';
import { StorageProvider } from '../uploads/storage.provider';
import { fuzzCoordinate } from './listing-lifecycle';

export const FULL_INCLUDE = {
  seller: { select: { id: true, fullName: true, avatarUrl: true, createdAt: true, phone: true, phoneVerifiedAt: true } },
  category: { select: { id: true, name: true, slug: true } },
  location: { include: { parent: { include: { parent: true } } } },
  images: { where: { status: 'READY' as const }, orderBy: { position: 'asc' as const } },
} satisfies Prisma.ListingInclude;

export const CARD_INCLUDE = {
  location: { include: { parent: { include: { parent: true } } } },
  images: { where: { status: 'READY' as const }, orderBy: [{ isCover: 'desc' as const }, { position: 'asc' as const }], take: 1 },
} satisfies Prisma.ListingInclude;

export const OWNER_CARD_INCLUDE = {
  ...CARD_INCLUDE,
  category: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.ListingInclude;

export type FullListing = Prisma.ListingGetPayload<{ include: typeof FULL_INCLUDE }>;
export type CardListing = Prisma.ListingGetPayload<{ include: typeof CARD_INCLUDE }>;
export type OwnerCardListing = Prisma.ListingGetPayload<{ include: typeof OWNER_CARD_INCLUDE }>;
export interface Viewer { id?: string; role?: Role }

export const isStaff = (v: Viewer) => v.role === 'MODERATOR' || v.role === 'ADMIN' || v.role === 'SUPER_ADMIN';

function place(loc: CardListing['location']) {
  const chain = [loc, loc.parent, loc.parent?.parent].filter(Boolean) as { id: string; type: string; name: string }[];
  const find = (t: string) => chain.find((c) => c.type === t);
  return {
    id: loc.id,
    area: find('AREA') ? { id: find('AREA')!.id, name: find('AREA')!.name } : null,
    city: find('CITY') ? { id: find('CITY')!.id, name: find('CITY')!.name } : null,
    province: find('PROVINCE') ? { id: find('PROVINCE')!.id, name: find('PROVINCE')!.name } : null,
  };
}

export function toCard(l: CardListing, storage: StorageProvider) {
  const cover = l.images[0];
  return {
    id: l.id, slug: l.slug, title: l.title, price: Number(l.price), currency: l.currency, negotiable: l.negotiable,
    condition: l.condition, brand: l.brand, status: l.status, location: place(l.location),
    coverImage: cover?.thumbKey ? storage.publicUrl(cover.thumbKey) : null,
    featured: !!l.featuredUntil && l.featuredUntil > new Date(),
    publishedAt: l.publishedAt, expiresAt: l.expiresAt, createdAt: l.createdAt,
  };
}

/** A card for the listing's own seller: adds what only they need to manage it. */
export function toOwnerCard(l: OwnerCardListing, storage: StorageProvider) {
  return { ...toCard(l, storage), category: l.category, views: l.viewCount, favorites: l.favoriteCount, rejectionReason: l.rejectionReason };
}

export function toView(l: FullListing, viewer: Viewer, storage: StorageProvider) {
  const owner = viewer.id === l.sellerId;
  const privileged = owner || isStaff(viewer);
  const images = l.images.map((i) => ({
    id: i.id, url: i.key ? storage.publicUrl(i.key) : null, thumbUrl: i.thumbKey ? storage.publicUrl(i.thumbKey) : null,
    width: i.width, height: i.height, isCover: i.isCover, position: i.position,
  }));
  const cover = images.find((i) => i.isCover) ?? images[0];
  return {
    ...toCard({ ...l, images: l.images.slice(0, 1) } as unknown as CardListing, storage),
    coverImage: cover?.thumbUrl ?? null,
    description: l.description,
    attributes: l.attributes,
    category: l.category,
    images,
    coordinates: l.latitude != null && l.longitude != null
      ? { latitude: privileged ? l.latitude : fuzzCoordinate(l.latitude), longitude: privileged ? l.longitude : fuzzCoordinate(l.longitude), approximate: !privileged }
      : null,
    seller: { id: l.seller.id, fullName: l.seller.fullName, avatarUrl: l.seller.avatarUrl, memberSince: l.seller.createdAt, phoneVerified: !!l.seller.phoneVerifiedAt },
    contact: {
      allowChat: l.allowChat,
      // The phone is only shared with signed-in users, and only if the seller opted in.
      phone: l.showPhone && (viewer.id || privileged) ? l.seller.phone : null,
      ...(privileged && { showPhone: l.showPhone }),
    },
    stats: { views: l.viewCount, favorites: l.favoriteCount },
    ...(privileged && { rejectionReason: l.rejectionReason, soldAt: l.soldAt }),
    updatedAt: l.updatedAt,
  };
}
