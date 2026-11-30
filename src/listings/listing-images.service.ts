import { BadRequestException, ConflictException, HttpException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { ErrorCode } from '../common/constants/error-codes';
import { PrismaService } from '../database/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ImageService } from '../uploads/image.service';
import { STORAGE_PROVIDER, StorageProvider } from '../uploads/storage.provider';
import { PresignImageDto } from './dto/listing.dto';
import { assertStatus } from './listing-lifecycle';

const UPLOAD_TTL_SECONDS = 600;
const PENDING_GRACE_MS = 60 * 60 * 1000;

@Injectable()
export class ListingImagesService {
  private readonly logger = new Logger(ListingImagesService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly images: ImageService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  private notFound(what = 'Listing') {
    return new NotFoundException({ message: `${what} not found`, code: ErrorCode.NOT_FOUND });
  }

  private async editableListing(listingId: string, userId: string) {
    const l = await this.prisma.listing.findFirst({ where: { id: listingId, sellerId: userId, deletedAt: null } });
    if (!l) throw this.notFound();
    assertStatus('manageImages', l.status);
    return l;
  }

  private present(i: { id: string; key: string | null; thumbKey: string | null; width: number | null; height: number | null; isCover: boolean; position: number }) {
    return { id: i.id, url: i.key ? this.storage.publicUrl(i.key) : null, thumbUrl: i.thumbKey ? this.storage.publicUrl(i.thumbKey) : null, width: i.width, height: i.height, isCover: i.isCover, position: i.position };
  }

  /** Step 1: reserve an image slot and hand the client a presigned POST (upload goes straight to storage). */
  async presign(listingId: string, userId: string, dto: PresignImageDto) {
    await this.editableListing(listingId, userId);
    const maxBytes = await this.settings.get('upload.maxImageBytes');
    if (dto.sizeBytes > maxBytes) {
      throw new BadRequestException({ message: 'Validation failed', code: ErrorCode.VALIDATION_ERROR, details: [{ field: 'sizeBytes', messages: [`Image must be at most ${Math.floor(maxBytes / 1024 / 1024)} MB`] }] });
    }
    const max = await this.settings.get('listing.maxImages');
    const used = await this.prisma.listingImage.count({
      where: { listingId, OR: [{ status: 'READY' }, { status: 'PENDING', createdAt: { gt: new Date(Date.now() - PENDING_GRACE_MS) } }] },
    });
    if (used >= max) throw new HttpException({ message: `A listing can have at most ${max} photos`, code: ErrorCode.LISTING_LIMIT }, 409);

    const imageId = randomUUID();
    const uploadKey = `uploads/listings/${listingId}/${imageId}`;
    await this.prisma.listingImage.create({ data: { id: imageId, listingId, uploadKey, status: 'PENDING' } });
    const upload = await this.storage.createUpload(uploadKey, dto.contentType, maxBytes, UPLOAD_TTL_SECONDS);
    return { imageId, upload, expiresInSeconds: UPLOAD_TTL_SECONDS, maxBytes, method: 'POST' as const };
  }

  /** Step 2: after the client uploaded, verify + process the object and attach it to the listing. */
  async confirm(listingId: string, imageId: string, userId: string) {
    await this.editableListing(listingId, userId);
    const row = await this.prisma.listingImage.findFirst({ where: { id: imageId, listingId } });
    if (!row) throw this.notFound('Image');
    if (row.status === 'READY') return this.present(row); // idempotent
    if (!row.uploadKey) throw new ConflictException({ message: 'Upload already processed', code: ErrorCode.INVALID_STATE });

    const maxBytes = await this.settings.get('upload.maxImageBytes');
    const reject = async (message: string): Promise<never> => {
      await this.prisma.listingImage.delete({ where: { id: imageId } }).catch(() => undefined);
      await this.storage.delete([row.uploadKey!]).catch(() => undefined);
      throw new BadRequestException({ message, code: ErrorCode.VALIDATION_ERROR, details: [{ field: 'image', messages: [message] }] });
    };

    const head = await this.storage.head(row.uploadKey);
    if (!head) throw new BadRequestException({ message: 'No uploaded file found. Upload the image first, then confirm.', code: ErrorCode.BAD_REQUEST });
    if (head.size > maxBytes) return reject('Image is too large');

    let processed;
    try {
      processed = await this.images.process(await this.storage.get(row.uploadKey, maxBytes), 'listing');
    } catch (e) {
      if (e instanceof BadRequestException) return reject(((e.getResponse() as any).details?.[0]?.messages?.[0]) ?? 'Invalid image');
      throw e;
    }

    const key = `media/listings/${listingId}/${imageId}.webp`;
    const thumbKey = `media/listings/${listingId}/${imageId}_thumb.webp`;
    await this.storage.put(key, processed.main, 'image/webp');
    await this.storage.put(thumbKey, processed.thumb, 'image/webp');

    const ready = await this.attach(listingId, imageId, { key, thumbKey, width: processed.width, height: processed.height, sizeBytes: processed.main.length });
    await this.storage.delete([row.uploadKey]).catch((err) => this.logger.warn({ err }, 'Could not delete raw upload'));
    return this.present(ready);
  }

  private async attach(listingId: string, imageId: string, data: { key: string; thumbKey: string; width: number; height: number; sizeBytes: number }) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const [last, cover] = await Promise.all([
            tx.listingImage.findFirst({ where: { listingId, status: 'READY' }, orderBy: { position: 'desc' }, select: { position: true } }),
            tx.listingImage.findFirst({ where: { listingId, status: 'READY', isCover: true }, select: { id: true } }),
          ]);
          return tx.listingImage.update({ where: { id: imageId }, data: { ...data, status: 'READY', uploadKey: null, position: (last?.position ?? -1) + 1, isCover: !cover } });
        });
      } catch (e) {
        // Two images confirmed at once both tried to become the cover: retry, the loser becomes a normal image.
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && attempt < 2) continue;
        throw e;
      }
    }
    throw new ConflictException({ message: 'Could not attach image, please retry', code: ErrorCode.CONFLICT });
  }

  async list(listingId: string, userId: string) {
    const l = await this.prisma.listing.findFirst({ where: { id: listingId, sellerId: userId, deletedAt: null }, select: { id: true } });
    if (!l) throw this.notFound();
    const rows = await this.prisma.listingImage.findMany({ where: { listingId, status: 'READY' }, orderBy: { position: 'asc' } });
    return rows.map((r) => this.present(r));
  }

  async reorder(listingId: string, userId: string, imageIds: string[]) {
    await this.editableListing(listingId, userId);
    const ready = await this.prisma.listingImage.findMany({ where: { listingId, status: 'READY' }, select: { id: true } });
    const same = ready.length === imageIds.length && ready.every((r) => imageIds.includes(r.id));
    if (!same) throw new BadRequestException({ message: 'Validation failed', code: ErrorCode.VALIDATION_ERROR, details: [{ field: 'imageIds', messages: ['imageIds must list every photo of this listing exactly once'] }] });
    await this.prisma.$transaction(imageIds.map((id, position) => this.prisma.listingImage.update({ where: { id }, data: { position } })));
    return this.list(listingId, userId);
  }

  async setCover(listingId: string, imageId: string, userId: string) {
    await this.editableListing(listingId, userId);
    const img = await this.prisma.listingImage.findFirst({ where: { id: imageId, listingId, status: 'READY' } });
    if (!img) throw this.notFound('Image');
    await this.prisma.$transaction([
      this.prisma.listingImage.updateMany({ where: { listingId, isCover: true }, data: { isCover: false } }),
      this.prisma.listingImage.update({ where: { id: imageId }, data: { isCover: true } }),
    ]);
    return this.list(listingId, userId);
  }

  async remove(listingId: string, imageId: string, userId: string) {
    const listing = await this.editableListing(listingId, userId);
    const img = await this.prisma.listingImage.findFirst({ where: { id: imageId, listingId } });
    if (!img) throw this.notFound('Image');
    if (img.status === 'READY' && ['ACTIVE', 'PENDING_REVIEW'].includes(listing.status)) {
      const min = await this.settings.get('listing.minImages');
      if ((await this.prisma.listingImage.count({ where: { listingId, status: 'READY' } })) <= min) {
        throw new ConflictException({ message: `A live listing needs at least ${min} photo${min > 1 ? 's' : ''}. Pause it first or add another photo.`, code: ErrorCode.INVALID_STATE });
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.listingImage.delete({ where: { id: imageId } });
      if (img.isCover) {
        const next = await tx.listingImage.findFirst({ where: { listingId, status: 'READY' }, orderBy: { position: 'asc' } });
        if (next) await tx.listingImage.update({ where: { id: next.id }, data: { isCover: true } });
      }
    });
    await this.storage.delete([img.key, img.thumbKey, img.uploadKey].filter((k): k is string => !!k)).catch((err) => this.logger.warn({ err }, 'Could not delete image objects'));
  }

  /** Removes reservations whose upload never completed (and any raw object left behind). */
  async cleanupOrphans(olderThanMs = PENDING_GRACE_MS): Promise<number> {
    const stale = await this.prisma.listingImage.findMany({ where: { status: 'PENDING', createdAt: { lt: new Date(Date.now() - olderThanMs) } }, take: 500 });
    if (!stale.length) return 0;
    await this.storage.delete(stale.map((s) => s.uploadKey).filter((k): k is string => !!k));
    await this.prisma.listingImage.deleteMany({ where: { id: { in: stale.map((s) => s.id) } } });
    return stale.length;
  }
}
