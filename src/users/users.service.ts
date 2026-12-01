import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { User, UserProfile } from '@prisma/client';
import { randomUUID } from 'crypto';
import Redis from 'ioredis';
import { ErrorCode } from '../common/constants/error-codes';
import { PasswordService } from '../auth/password.service';
import { TokenService } from '../auth/token.service';
import { toSafeUser } from '../auth/auth.service';
import { ReviewsService } from '../reviews/reviews.service';
import { PrismaService } from '../database/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { SettingsService } from '../settings/settings.service';
import { ImageService } from '../uploads/image.service';
import { STORAGE_PROVIDER, StorageProvider } from '../uploads/storage.provider';
import { LocationsService } from '../locations/locations.service';
import { ChangePasswordDto, NotificationPrefsDto, UpdateProfileDto } from './dto/user.dto';

export const DEFAULT_NOTIFICATION_PREFS = { push: true, email: true, sms: true, messages: true, listingUpdates: true, marketing: false };

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly locations: LocationsService,
    private readonly settings: SettingsService,
    private readonly images: ImageService,
    private readonly reviews: ReviewsService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}
  private readonly logger = new Logger(UsersService.name);

  private prefs(profile: UserProfile | null) {
    return { ...DEFAULT_NOTIFICATION_PREFS, ...((profile?.notificationPrefs as object) ?? {}) };
  }

  private async privateView(user: User) {
    const profile = await this.prisma.userProfile.findUnique({ where: { userId: user.id } });
    let location: { id: string; city: string; area: string | null; province: string } | null = null;
    if (profile?.locationId) {
      const r = await this.locations.resolveForListing(profile.locationId).catch(() => null);
      if (r) location = { id: r.locationId, city: r.city, area: r.area, province: r.province };
    }
    return { ...toSafeUser(user), bio: profile?.bio ?? null, location, notificationPrefs: this.prefs(profile) };
  }

  async getMe(userId: string) {
    return this.privateView(await this.prisma.user.findUniqueOrThrow({ where: { id: userId } }));
  }

  async updateMe(userId: string, dto: UpdateProfileDto) {
    if (dto.locationId) await this.locations.resolveForListing(dto.locationId);
    const user = dto.fullName ? await this.prisma.user.update({ where: { id: userId }, data: { fullName: dto.fullName } }) : await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (dto.bio !== undefined || dto.locationId !== undefined) {
      const data = { ...(dto.bio !== undefined && { bio: dto.bio || null }), ...(dto.locationId !== undefined && { locationId: dto.locationId }) };
      await this.prisma.userProfile.upsert({ where: { userId }, update: data, create: { userId, ...data } });
    }
    return this.privateView(user);
  }

  async updateNotificationPrefs(userId: string, dto: NotificationPrefsDto) {
    const current = this.prefs(await this.prisma.userProfile.findUnique({ where: { userId } }));
    const merged = { ...current, ...Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) };
    await this.prisma.userProfile.upsert({ where: { userId }, update: { notificationPrefs: merged }, create: { userId, notificationPrefs: merged } });
    return merged;
  }

  async changePassword(userId: string, sessionId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.passwordHash) {
      if (!dto.currentPassword || !(await this.passwords.verify(user.passwordHash, dto.currentPassword))) {
        throw new UnauthorizedException({ message: 'Current password is incorrect', code: ErrorCode.INVALID_CREDENTIALS });
      }
    }
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await this.passwords.hash(dto.newPassword) } });
    // Sign out every other device after a password change.
    const { count } = await this.prisma.userSession.updateMany({ where: { userId, revokedAt: null, NOT: { id: sessionId } }, data: { revokedAt: new Date() } });
    return { otherSessionsRevoked: count };
  }

  /** Soft-deletes and anonymizes the account, freeing the email/phone for re-registration. */
  async deleteAccount(userId: string, password?: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.passwordHash && (!password || !(await this.passwords.verify(user.passwordHash, password)))) {
      throw new UnauthorizedException({ message: 'Password is incorrect', code: ErrorCode.INVALID_CREDENTIALS });
    }
    if (user.role !== 'USER') {
      throw new ForbiddenException({ message: 'Staff accounts must be removed by a super admin', code: ErrorCode.FORBIDDEN });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { deletedAt: new Date(), status: 'DEACTIVATED', email: null, phone: null, passwordHash: null, avatarUrl: null, fullName: 'Deleted user' },
      });
      await tx.userProfile.deleteMany({ where: { userId } });
      await tx.oAuthAccount.deleteMany({ where: { userId } });
      await tx.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      // Their listings disappear with the account.
      await tx.listing.updateMany({ where: { sellerId: userId, deletedAt: null }, data: { status: 'ARCHIVED', deletedAt: new Date() } });
    });
  }

  // ---------- avatar (presigned upload, same two-step flow as listing photos) ----------

  async presignAvatar(userId: string, dto: { contentType: string; sizeBytes: number }) {
    const maxBytes = await this.settings.get('upload.maxImageBytes');
    if (dto.sizeBytes > maxBytes) {
      throw new BadRequestException({ message: 'Validation failed', code: ErrorCode.VALIDATION_ERROR, details: [{ field: 'sizeBytes', messages: [`Image must be at most ${Math.floor(maxBytes / 1024 / 1024)} MB`] }] });
    }
    const uploadId = randomUUID();
    const key = `uploads/avatars/${userId}/${uploadId}`;
    await this.redis.set(`avatar:pending:${userId}:${uploadId}`, key, 'EX', 900);
    return { uploadId, upload: await this.storage.createUpload(key, dto.contentType, maxBytes, 600), expiresInSeconds: 600, maxBytes, method: 'POST' as const };
  }

  async confirmAvatar(userId: string, uploadId: string) {
    const pendingKey = `avatar:pending:${userId}:${uploadId}`;
    const key = await this.redis.get(pendingKey);
    if (!key) throw new NotFoundException({ message: 'Upload not found or expired', code: ErrorCode.NOT_FOUND });
    const maxBytes = await this.settings.get('upload.maxImageBytes');
    const head = await this.storage.head(key);
    if (!head) throw new BadRequestException({ message: 'No uploaded file found. Upload the image first, then confirm.', code: ErrorCode.BAD_REQUEST });
    if (head.size > maxBytes) {
      await this.storage.delete([key]);
      await this.redis.del(pendingKey);
      throw new BadRequestException({ message: 'Image is too large', code: ErrorCode.VALIDATION_ERROR });
    }
    let processed;
    try {
      processed = await this.images.process(await this.storage.get(key, maxBytes), 'avatar');
    } catch (e) {
      await this.storage.delete([key]).catch(() => undefined);
      await this.redis.del(pendingKey);
      throw e;
    }
    const avatarKey = `media/avatars/${userId}/${randomUUID()}.webp`;
    await this.storage.put(avatarKey, processed.main, 'image/webp');

    const previous = (await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { avatarUrl: true } })).avatarUrl;
    const user = await this.prisma.user.update({ where: { id: userId }, data: { avatarUrl: this.storage.publicUrl(avatarKey) } });
    await this.redis.del(pendingKey);
    const stale = [key, previous ? this.storage.keyFromPublicUrl(previous) : null].filter((k): k is string => !!k);
    await this.storage.delete(stale).catch((err) => this.logger.warn({ err }, 'Could not delete old avatar objects'));
    return { avatarUrl: user.avatarUrl };
  }

  async removeAvatar(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { avatarUrl: true } });
    if (!user.avatarUrl) throw new ConflictException({ message: 'No profile picture to remove', code: ErrorCode.CONFLICT });
    await this.prisma.user.update({ where: { id: userId }, data: { avatarUrl: null } });
    const key = this.storage.keyFromPublicUrl(user.avatarUrl);
    if (key) await this.storage.delete([key]).catch((err) => this.logger.warn({ err }, 'Could not delete avatar'));
  }

  /** Recent sign-ins (sessions incl. revoked) so users can spot suspicious access. */
  async activity(userId: string) {
    const [user, sessions] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { createdAt: true, lastActiveAt: true } }),
      this.prisma.userSession.findMany({
        where: { userId }, orderBy: { createdAt: 'desc' }, take: 20,
        select: { id: true, deviceName: true, userAgent: true, ip: true, createdAt: true, lastUsedAt: true, revokedAt: true },
      }),
    ]);
    return { memberSince: user.createdAt, lastActiveAt: user.lastActiveAt, recentSessions: sessions };
  }

  /** Public seller profile: no email, phone, or any auth fields. */
  async publicProfile(id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null, status: { in: ['ACTIVE', 'SUSPENDED'] } },
      select: { id: true, fullName: true, avatarUrl: true, createdAt: true, phoneVerifiedAt: true, profile: { select: { bio: true, locationId: true } } },
    });
    if (!user) throw new NotFoundException({ message: 'User not found', code: ErrorCode.NOT_FOUND });
    let city: string | null = null;
    if (user.profile?.locationId) city = (await this.locations.resolveForListing(user.profile.locationId).catch(() => null))?.city ?? null;
    return {
      id: user.id,
      fullName: user.fullName,
      avatarUrl: user.avatarUrl,
      bio: user.profile?.bio ?? null,
      memberSince: user.createdAt,
      phoneVerified: !!user.phoneVerifiedAt,
      city,
      rating: await this.reviews.summary(id),
    };
  }
}
