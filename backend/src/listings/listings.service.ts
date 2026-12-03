import { BadRequestException, ConflictException, ForbiddenException, HttpException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Listing, ListingStatus, Prisma, Role } from '@prisma/client';
import { randomUUID } from 'crypto';
import { AuditService } from '../audit/audit.service';
import { DomainEvents } from '../common/events/domain-events.service';
import { CategoriesService } from '../categories/categories.service';
import { ErrorCode } from '../common/constants/error-codes';
import { pageMeta } from '../common/utils/pagination.dto';
import { Paginated } from '../common/utils/paginated';
import { slugify } from '../common/utils/slug';
import { PrismaService } from '../database/prisma.service';
import { LocationsService } from '../locations/locations.service';
import { SettingsService } from '../settings/settings.service';
import { STORAGE_PROVIDER, StorageProvider } from '../uploads/storage.provider';
import { AdminListingsQueryDto, CreateListingDto, MyListingsQueryDto, UpdateListingDto } from './dto/listing.dto';
import { assertStatus, contentHash } from './listing-lifecycle';
import { CARD_INCLUDE, FULL_INCLUDE, FullListing, OWNER_CARD_INCLUDE, Viewer, isStaff, toCard, toOwnerCard, toView } from './listing.mapper';

const DAY_MS = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_STATUSES: ListingStatus[] = ['ACTIVE', 'SOLD'];

const fail = (status: number, code: ErrorCode, message: string, details: unknown[] = []) => new HttpException({ message, code, details }, status);

@Injectable()
export class ListingsService {
  private readonly logger = new Logger(ListingsService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly categories: CategoriesService,
    private readonly locations: LocationsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly events: DomainEvents,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  // ---------------------------------------------------------------- create / update

  async create(userId: string, dto: CreateListingDto) {
    const since = new Date(Date.now() - DAY_MS);
    if ((await this.prisma.listing.count({ where: { sellerId: userId, createdAt: { gte: since } } })) >= (await this.settings.get('listing.maxPerDay'))) {
      throw fail(429, ErrorCode.LISTING_LIMIT, 'You have reached the daily limit for new listings. Please try again tomorrow.');
    }
    this.assertCoordinates(dto.latitude, dto.longitude);
    await this.categories.assertAssignable(dto.categoryId);
    const loc = await this.locations.resolveForListing(dto.locationId);
    const attributes = await this.categories.validateAttributes(dto.categoryId, dto.attributes, false);

    const id = randomUUID();
    const created = await this.prisma.listing.create({
      data: {
        id, sellerId: userId, title: dto.title, slug: `${slugify(dto.title)}-${id.slice(0, 8)}`, description: dto.description,
        categoryId: dto.categoryId, price: dto.price, currency: dto.currency ?? 'PKR', negotiable: dto.negotiable ?? false,
        condition: dto.condition ?? undefined, brand: dto.brand ?? undefined, attributes, locationId: loc.locationId, cityId: loc.cityId,
        latitude: dto.latitude, longitude: dto.longitude, showPhone: dto.showPhone ?? false, allowChat: dto.allowChat ?? true,
        contentHash: contentHash({ sellerId: userId, categoryId: dto.categoryId, title: dto.title, description: dto.description, price: dto.price }),
      },
      include: FULL_INCLUDE,
    });
    return toView(created, { id: userId }, this.storage);
  }

  async update(id: string, userId: string, dto: UpdateListingDto) {
    const l = await this.owned(id, userId);
    assertStatus('edit', l.status);
    if (dto.latitude !== undefined || dto.longitude !== undefined) this.assertCoordinates(dto.latitude ?? l.latitude ?? undefined, dto.longitude ?? l.longitude ?? undefined);

    const data: Prisma.ListingUncheckedUpdateInput = {};
    const next = { ...l, ...stripUndefined(dto) } as typeof l & UpdateListingDto;

    if (dto.categoryId !== undefined && dto.categoryId !== l.categoryId) await this.categories.assertAssignable(dto.categoryId);
    if (dto.categoryId !== undefined || dto.attributes !== undefined) {
      // Changing category without sending attributes re-validates the existing values against the new schema.
      data.attributes = await this.categories.validateAttributes(next.categoryId, dto.attributes ?? (dto.categoryId ? (l.attributes as object) : {}), false);
      if (dto.attributes === undefined && dto.categoryId === undefined) delete data.attributes;
    }
    if (dto.locationId !== undefined) {
      const loc = await this.locations.resolveForListing(dto.locationId);
      data.locationId = loc.locationId;
      data.cityId = loc.cityId;
    }
    for (const k of ['title', 'description', 'categoryId', 'currency', 'negotiable', 'latitude', 'longitude', 'showPhone', 'allowChat'] as const) {
      if (dto[k] !== undefined) (data as Record<string, unknown>)[k] = dto[k];
    }
    if (dto.price !== undefined) data.price = dto.price;
    if (dto.condition !== undefined) data.condition = dto.condition;
    if (dto.brand !== undefined) data.brand = dto.brand;
    data.contentHash = contentHash({ sellerId: userId, categoryId: next.categoryId, title: next.title, description: next.description, price: Number(dto.price ?? l.price) });

    // Material edits to a live/paused listing must be re-reviewed (when review is enabled).
    const material = (dto.title !== undefined && dto.title !== l.title) || (dto.description !== undefined && dto.description !== l.description) || (dto.categoryId !== undefined && dto.categoryId !== l.categoryId);
    if (material && (await this.settings.get('listing.requireReview'))) {
      if (l.status === 'ACTIVE') data.status = 'PENDING_REVIEW';
      if (l.status === 'ARCHIVED') data.publishedAt = null;
    }

    const updated = await this.prisma.listing.update({ where: { id }, data, include: FULL_INCLUDE });
    if (dto.price !== undefined && l.status === 'ACTIVE' && Number(l.price) !== Number(updated.price)) {
      this.events.emit('listing.priceChanged', { listingId: id, sellerId: userId, title: updated.title, oldPrice: Number(l.price), newPrice: Number(updated.price), currency: updated.currency });
    }
    return toView(updated, { id: userId }, this.storage);
  }

  // ---------------------------------------------------------------- lifecycle

  async publish(id: string, userId: string) {
    const l = await this.owned(id, userId);
    assertStatus('publish', l.status);

    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { status: true, phoneVerifiedAt: true } });
    if (user.status !== 'ACTIVE') throw fail(403, ErrorCode.ACCOUNT_RESTRICTED, 'Your account is restricted and cannot publish listings');
    if ((await this.settings.get('listing.requireVerifiedPhone')) && !user.phoneVerifiedAt) {
      throw fail(403, ErrorCode.PHONE_NOT_VERIFIED, 'Verify your phone number before publishing');
    }

    // Re-validate everything: categories, locations and attribute schemas may have changed since the draft.
    await this.categories.assertAssignable(l.categoryId);
    await this.locations.resolveForListing(l.locationId);
    await this.categories.validateAttributes(l.categoryId, l.attributes, true);

    const imageCount = await this.prisma.listingImage.count({ where: { listingId: id, status: 'READY' } });
    const minImages = await this.settings.get('listing.minImages');
    if (imageCount < minImages) {
      throw new BadRequestException({ message: 'Validation failed', code: ErrorCode.VALIDATION_ERROR, details: [{ field: 'images', messages: [`Add at least ${minImages} photo${minImages > 1 ? 's' : ''} before publishing`] }] });
    }

    const live: ListingStatus[] = ['ACTIVE', 'PENDING_REVIEW'];
    if ((await this.prisma.listing.count({ where: { sellerId: userId, status: { in: live }, deletedAt: null, NOT: { id } } })) >= (await this.settings.get('listing.maxActivePerUser'))) {
      throw fail(409, ErrorCode.LISTING_LIMIT, 'You have reached the maximum number of active listings');
    }
    if (await this.prisma.listing.findFirst({ where: { sellerId: userId, contentHash: l.contentHash, status: { in: live }, deletedAt: null, NOT: { id } }, select: { id: true } })) {
      throw fail(409, ErrorCode.DUPLICATE_LISTING, 'You already have an identical listing. Change the title, description or price to post another.');
    }

    // Resuming a previously approved, unedited listing skips review.
    const approvedBefore = l.status === 'ARCHIVED' && l.publishedAt !== null;
    const needsReview = !approvedBefore && (await this.settings.get('listing.requireReview'));
    const days = await this.settings.get('listing.expiryDays');
    const now = new Date();
    const data: Prisma.ListingUncheckedUpdateInput = needsReview
      ? { status: 'PENDING_REVIEW', rejectionReason: null }
      : { status: 'ACTIVE', rejectionReason: null, publishedAt: l.publishedAt ?? now, expiresAt: l.expiresAt && l.expiresAt > now ? l.expiresAt : new Date(now.getTime() + days * DAY_MS) };
    return this.view(await this.prisma.listing.update({ where: { id }, data, include: FULL_INCLUDE }), userId);
  }

  async pause(id: string, userId: string) {
    const l = await this.owned(id, userId);
    assertStatus('pause', l.status);
    return this.view(await this.prisma.listing.update({ where: { id }, data: { status: 'ARCHIVED' }, include: FULL_INCLUDE }), userId);
  }

  /** `buyerId` (optional) names who bought it; that buyer's later review is then "verified". Must be someone who chatted about this listing. */
  async markSold(id: string, userId: string, buyerId?: string) {
    const l = await this.owned(id, userId);
    assertStatus('markSold', l.status);
    if (buyerId) {
      const chatted = await this.prisma.conversation.count({ where: { listingId: id, buyerId, sellerId: userId } });
      if (!chatted) throw fail(400, ErrorCode.BAD_REQUEST, 'The buyer must be someone who messaged you about this listing');
    }
    const sold = await this.prisma.listing.update({ where: { id }, data: { status: 'SOLD', soldAt: new Date(), soldToId: buyerId ?? null }, include: FULL_INCLUDE });
    this.events.emit('listing.sold', { listingId: id, sellerId: userId, title: sold.title });
    return this.view(sold, userId);
  }

  async renew(id: string, userId: string) {
    const l = await this.owned(id, userId);
    assertStatus('renew', l.status);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { status: true } });
    if (user.status !== 'ACTIVE') throw fail(403, ErrorCode.ACCOUNT_RESTRICTED, 'Your account is restricted and cannot renew listings');
    if (l.status === 'EXPIRED' && (await this.prisma.listing.count({ where: { sellerId: userId, status: { in: ['ACTIVE', 'PENDING_REVIEW'] }, deletedAt: null } })) >= (await this.settings.get('listing.maxActivePerUser'))) {
      throw fail(409, ErrorCode.LISTING_LIMIT, 'You have reached the maximum number of active listings');
    }
    const days = await this.settings.get('listing.expiryDays');
    const now = new Date();
    return this.view(
      await this.prisma.listing.update({ where: { id }, data: { status: 'ACTIVE', publishedAt: l.publishedAt ?? now, expiresAt: new Date(now.getTime() + days * DAY_MS) }, include: FULL_INCLUDE }),
      userId,
    );
  }

  /** Creates a DRAFT copy (including photos) that the seller can tweak and publish. */
  async duplicate(id: string, userId: string) {
    const src = await this.prisma.listing.findFirst({ where: { id, sellerId: userId, deletedAt: null, status: { not: 'REMOVED' } }, include: { images: { where: { status: 'READY' }, orderBy: { position: 'asc' } } } });
    if (!src) throw new NotFoundException({ message: 'Listing not found', code: ErrorCode.NOT_FOUND });
    const since = new Date(Date.now() - DAY_MS);
    if ((await this.prisma.listing.count({ where: { sellerId: userId, createdAt: { gte: since } } })) >= (await this.settings.get('listing.maxPerDay'))) {
      throw fail(429, ErrorCode.LISTING_LIMIT, 'You have reached the daily limit for new listings. Please try again tomorrow.');
    }
    const newId = randomUUID();
    const copiedKeys: string[] = [];
    try {
      const rows = [];
      for (const img of src.images) {
        if (!img.key || !img.thumbKey) continue;
        const imageId = randomUUID();
        const key = `media/listings/${newId}/${imageId}.webp`;
        const thumbKey = `media/listings/${newId}/${imageId}_thumb.webp`;
        await this.storage.copy(img.key, key); copiedKeys.push(key);
        await this.storage.copy(img.thumbKey, thumbKey); copiedKeys.push(thumbKey);
        rows.push({ id: imageId, status: 'READY' as const, key, thumbKey, width: img.width, height: img.height, sizeBytes: img.sizeBytes, position: img.position, isCover: img.isCover });
      }
      const created = await this.prisma.listing.create({
        data: {
          id: newId, sellerId: userId, title: src.title, slug: `${slugify(src.title)}-${newId.slice(0, 8)}`, description: src.description, categoryId: src.categoryId,
          price: src.price, currency: src.currency, negotiable: src.negotiable, condition: src.condition, brand: src.brand, attributes: src.attributes as Prisma.InputJsonValue,
          locationId: src.locationId, cityId: src.cityId, latitude: src.latitude, longitude: src.longitude, showPhone: src.showPhone, allowChat: src.allowChat,
          contentHash: src.contentHash, images: { create: rows },
        },
        include: FULL_INCLUDE,
      });
      return toView(created, { id: userId }, this.storage);
    } catch (e) {
      await this.storage.delete(copiedKeys).catch((err) => this.logger.warn({ err }, 'Cleanup after failed duplicate failed'));
      throw e;
    }
  }

  /** Soft delete. Photos are removed from storage. */
  async remove(id: string, userId: string) {
    const l = await this.owned(id, userId);
    const images = await this.prisma.listingImage.findMany({ where: { listingId: id } });
    await this.prisma.$transaction([
      this.prisma.listingImage.deleteMany({ where: { listingId: id } }),
      this.prisma.listing.update({ where: { id: l.id }, data: { deletedAt: new Date(), status: 'ARCHIVED' } }),
    ]);
    await this.storage
      .delete(images.flatMap((i) => [i.key, i.thumbKey, i.uploadKey]).filter((k): k is string => !!k))
      .catch((err) => this.logger.warn({ err, listingId: id }, 'Could not delete listing media'));
  }

  // ---------------------------------------------------------------- reads

  async getOne(idOrSlug: string, viewer: Viewer) {
    const l = await this.prisma.listing.findFirst({ where: { deletedAt: null, ...(UUID.test(idOrSlug) ? { id: idOrSlug } : { slug: idOrSlug }) }, include: { ...FULL_INCLUDE, seller: { select: { ...FULL_INCLUDE.seller.select, status: true } } } });
    const visible = l && (l.sellerId === viewer.id || isStaff(viewer) || (PUBLIC_STATUSES.includes(l.status) && ['ACTIVE', 'SUSPENDED'].includes(l.seller.status) && (!l.expiresAt || l.expiresAt > new Date() || l.status === 'SOLD')));
    if (!l || !visible) throw new NotFoundException({ message: 'Listing not found', code: ErrorCode.NOT_FOUND });
    return toView(l, viewer, this.storage);
  }

  async preview(id: string, userId: string) {
    return this.view(await this.ownedFull(id, userId), userId);
  }

  async stats(id: string, userId: string) {
    const l = await this.owned(id, userId);
    return {
      id: l.id, status: l.status, views: l.viewCount, favorites: l.favoriteCount, publishedAt: l.publishedAt, expiresAt: l.expiresAt,
      daysRemaining: l.expiresAt && l.status === 'ACTIVE' ? Math.max(0, Math.ceil((l.expiresAt.getTime() - Date.now()) / DAY_MS)) : null,
    };
  }

  async mine(userId: string, q: MyListingsQueryDto) {
    const where: Prisma.ListingWhereInput = { sellerId: userId, deletedAt: null, ...(q.status && { status: q.status }) };
    const [rows, total] = await Promise.all([
      this.prisma.listing.findMany({ where, include: OWNER_CARD_INCLUDE, orderBy: { createdAt: 'desc' }, skip: q.skip, take: q.limit }),
      this.prisma.listing.count({ where }),
    ]);
    return new Paginated(rows.map((r) => toOwnerCard(r, this.storage)), pageMeta(q, total));
  }

  async publicBySeller(sellerId: string, q: { page: number; limit: number; skip: number }) {
    const seller = await this.prisma.user.findFirst({ where: { id: sellerId, deletedAt: null, status: { in: ['ACTIVE', 'SUSPENDED'] } }, select: { id: true } });
    if (!seller) throw new NotFoundException({ message: 'User not found', code: ErrorCode.NOT_FOUND });
    const where: Prisma.ListingWhereInput = { sellerId, deletedAt: null, status: 'ACTIVE', OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] };
    const [rows, total] = await Promise.all([
      this.prisma.listing.findMany({ where, include: CARD_INCLUDE, orderBy: { publishedAt: 'desc' }, skip: q.skip, take: q.limit }),
      this.prisma.listing.count({ where }),
    ]);
    return new Paginated(rows.map((r) => toCard(r, this.storage)), pageMeta(q, total));
  }

  // ---------------------------------------------------------------- moderation (staff)

  async adminList(q: AdminListingsQueryDto) {
    const where: Prisma.ListingWhereInput = {
      deletedAt: null,
      ...(q.status && { status: q.status }),
      ...(q.sellerId && { sellerId: q.sellerId }),
      ...(q.q && { OR: [{ title: { contains: q.q, mode: 'insensitive' } }, { slug: { contains: q.q.toLowerCase() } }] }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.listing.findMany({ where, include: { ...CARD_INCLUDE, seller: { select: { id: true, fullName: true } } }, orderBy: { createdAt: 'asc' }, skip: q.skip, take: q.limit }),
      this.prisma.listing.count({ where }),
    ]);
    return new Paginated(rows.map((r) => ({ ...toCard(r, this.storage), seller: r.seller, rejectionReason: r.rejectionReason })), pageMeta(q, total));
  }

  async adminGet(id: string, viewer: Viewer) {
    const l = await this.prisma.listing.findFirst({ where: { id, deletedAt: null }, include: FULL_INCLUDE });
    if (!l) throw new NotFoundException({ message: 'Listing not found', code: ErrorCode.NOT_FOUND });
    return toView(l, viewer, this.storage);
  }

  async approve(id: string, actor: { id: string; role: Role }, ip?: string | null) {
    const l = await this.anyListing(id);
    assertStatus('approve', l.status);
    const days = await this.settings.get('listing.expiryDays');
    const now = new Date();
    const updated = await this.prisma.listing.update({
      where: { id },
      data: { status: 'ACTIVE', rejectionReason: null, publishedAt: l.publishedAt ?? now, expiresAt: l.expiresAt && l.expiresAt > now ? l.expiresAt : new Date(now.getTime() + days * DAY_MS) },
      include: FULL_INCLUDE,
    });
    await this.audit.log({ actorId: actor.id, action: 'listing.approve', targetType: 'Listing', targetId: id, ip });
    this.events.emit('listing.approved', { listingId: id, sellerId: l.sellerId, title: l.title });
    return toView(updated, actor, this.storage);
  }

  async reject(id: string, reason: string, actor: { id: string; role: Role }, ip?: string | null) {
    const l = await this.anyListing(id);
    assertStatus('reject', l.status);
    const updated = await this.prisma.listing.update({ where: { id }, data: { status: 'REJECTED', rejectionReason: reason }, include: FULL_INCLUDE });
    await this.audit.log({ actorId: actor.id, action: 'listing.reject', targetType: 'Listing', targetId: id, metadata: { reason }, ip });
    this.events.emit('listing.rejected', { listingId: id, sellerId: l.sellerId, title: l.title, reason });
    return toView(updated, actor, this.storage);
  }

  async adminRemove(id: string, reason: string, actor: { id: string; role: Role }, ip?: string | null) {
    const l = await this.anyListing(id);
    if (l.status === 'REMOVED') throw fail(409, ErrorCode.INVALID_STATE, 'Listing is already removed');
    const updated = await this.prisma.listing.update({ where: { id }, data: { status: 'REMOVED', rejectionReason: reason }, include: FULL_INCLUDE });
    await this.audit.log({ actorId: actor.id, action: 'listing.remove', targetType: 'Listing', targetId: id, metadata: { reason, previousStatus: l.status }, ip });
    this.events.emit('listing.removed', { listingId: id, sellerId: l.sellerId, title: l.title, reason });
    return toView(updated, actor, this.storage);
  }

  async feature(id: string, days: number | null, actor: { id: string; role: Role }, ip?: string | null) {
    const l = await this.anyListing(id);
    if (days !== null && l.status !== 'ACTIVE') throw fail(409, ErrorCode.INVALID_STATE, 'Only active listings can be featured');
    const updated = await this.prisma.listing.update({ where: { id }, data: { featuredUntil: days === null ? null : new Date(Date.now() + days * DAY_MS) }, include: FULL_INCLUDE });
    await this.audit.log({ actorId: actor.id, action: days === null ? 'listing.unfeature' : 'listing.feature', targetType: 'Listing', targetId: id, metadata: days === null ? undefined : { days }, ip });
    return toView(updated, actor, this.storage);
  }

  // ---------------------------------------------------------------- background

  /** Marks ACTIVE listings past their expiry as EXPIRED. Safe to run repeatedly and from several instances. */
  async expireDue(now = new Date()): Promise<number> {
    const due = await this.prisma.listing.findMany({ where: { status: 'ACTIVE', expiresAt: { lt: now } }, select: { id: true, sellerId: true, title: true }, take: 1000 });
    if (!due.length) return 0;
    // Re-check the status in the update so a listing that changed meanwhile (or another instance) is neither flipped nor announced twice.
    const flipped = await this.prisma.listing.updateManyAndReturn({ where: { id: { in: due.map((d) => d.id) }, status: 'ACTIVE', expiresAt: { lt: now } }, data: { status: 'EXPIRED' }, select: { id: true, sellerId: true, title: true } });
    for (const l of flipped) this.events.emit('listing.expired', { listingId: l.id, sellerId: l.sellerId, title: l.title });
    return flipped.length;
  }

  // ---------------------------------------------------------------- helpers

  private view(l: FullListing, userId: string) {
    return toView(l, { id: userId }, this.storage);
  }

  private async owned(id: string, userId: string): Promise<Listing> {
    const l = await this.prisma.listing.findFirst({ where: { id, deletedAt: null } });
    // 404 (not 403) so existence of other users' listings is not revealed
    if (!l || l.sellerId !== userId) throw new NotFoundException({ message: 'Listing not found', code: ErrorCode.NOT_FOUND });
    if (l.status === 'REMOVED') throw new ForbiddenException({ message: 'This listing was removed by a moderator', code: ErrorCode.FORBIDDEN });
    return l;
  }

  private async ownedFull(id: string, userId: string): Promise<FullListing> {
    await this.owned(id, userId);
    return this.prisma.listing.findUniqueOrThrow({ where: { id }, include: FULL_INCLUDE });
  }

  private async anyListing(id: string): Promise<Listing> {
    const l = await this.prisma.listing.findFirst({ where: { id, deletedAt: null } });
    if (!l) throw new NotFoundException({ message: 'Listing not found', code: ErrorCode.NOT_FOUND });
    return l;
  }

  private assertCoordinates(lat?: number, lng?: number) {
    if ((lat === undefined) !== (lng === undefined)) {
      throw new BadRequestException({ message: 'Validation failed', code: ErrorCode.VALIDATION_ERROR, details: [{ field: 'latitude', messages: ['latitude and longitude must be provided together'] }] });
    }
  }
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
