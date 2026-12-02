import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';

/** Runtime-tunable platform settings. A row in `platform_settings` overrides the default. */
export const SETTING_DEFAULTS = {
  'listing.maxActivePerUser': 50,
  'listing.maxPerDay': 20,
  'listing.expiryDays': 30,
  'listing.maxImages': 10,
  'listing.minImages': 1,
  'listing.requireReview': true,
  'listing.requireVerifiedPhone': false,
  'upload.maxImageBytes': 5 * 1024 * 1024,
  'search.cacheTtlSeconds': 30,
  'search.historyRetentionDays': 90,
  'views.dedupeMinutes': 30,
  'views.retentionDays': 90,
  'chat.messagesPerMinute': 30,
  'chat.newConversationsPerDay': 20,
  'notifications.retentionDays': 90,
  'devices.maxPerUser': 10,
  'reports.maxPerDay': 20,
  'reports.chatSnapshotMessages': 20,
  'reviews.maxPerDay': 10,
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;

/** Human description and allowed range of every setting (numbers must be integers within [min, max]). */
export const SETTING_META: Record<SettingKey, { description: string; min?: number; max?: number }> = {
  'listing.maxActivePerUser': { description: 'Maximum live listings per user', min: 1, max: 10_000 },
  'listing.maxPerDay': { description: 'Maximum listings a user can create per day', min: 1, max: 1000 },
  'listing.expiryDays': { description: 'Days a listing stays live before expiring', min: 1, max: 365 },
  'listing.maxImages': { description: 'Maximum photos per listing', min: 1, max: 30 },
  'listing.minImages': { description: 'Minimum photos needed to publish', min: 0, max: 30 },
  'listing.requireReview': { description: 'New listings wait for moderator approval' },
  'listing.requireVerifiedPhone': { description: 'Only users with a verified phone can publish' },
  'upload.maxImageBytes': { description: 'Maximum size of one uploaded photo (bytes)', min: 100_000, max: 20 * 1024 * 1024 },
  'search.cacheTtlSeconds': { description: 'Seconds search result ids are cached (0 = off)', min: 0, max: 3600 },
  'search.historyRetentionDays': { description: 'Days search history is kept', min: 1, max: 3650 },
  'views.dedupeMinutes': { description: 'Minutes before the same viewer counts again', min: 0, max: 1440 },
  'views.retentionDays': { description: 'Days raw listing view rows are kept', min: 1, max: 3650 },
  'chat.messagesPerMinute': { description: 'Messages a user may send per minute', min: 1, max: 600 },
  'chat.newConversationsPerDay': { description: 'New conversations a buyer may start per day', min: 1, max: 1000 },
  'notifications.retentionDays': { description: 'Days notifications are kept', min: 1, max: 3650 },
  'devices.maxPerUser': { description: 'Push devices remembered per user', min: 1, max: 100 },
  'reports.maxPerDay': { description: 'Reports a user may send per day', min: 1, max: 1000 },
  'reports.chatSnapshotMessages': { description: 'Chat messages frozen as evidence in a conversation report', min: 1, max: 200 },
  'reviews.maxPerDay': { description: 'Reviews a user may post per day', min: 1, max: 1000 },
};
const CACHE_MS = 30_000;

@Injectable()
export class SettingsService {
  private cache = new Map<string, { value: unknown; at: number }>();
  constructor(private readonly prisma: PrismaService) {}

  async get<K extends SettingKey>(key: K): Promise<(typeof SETTING_DEFAULTS)[K] extends boolean ? boolean : number> {
    const def = SETTING_DEFAULTS[key];
    const hit = this.cache.get(key);
    let raw: unknown;
    if (hit && Date.now() - hit.at < CACHE_MS) raw = hit.value;
    else {
      raw = (await this.prisma.platformSetting.findUnique({ where: { key } }))?.value;
      this.cache.set(key, { value: raw, at: Date.now() });
    }
    // A malformed stored value must never break the platform: fall back to the default.
    return (typeof raw === typeof def && (typeof raw !== 'number' || Number.isFinite(raw)) ? raw : def) as never;
  }

  invalidate(): void {
    this.cache.clear();
  }

  // ---------------------------------------------------------------- admin API

  /** Every known setting with its default, effective value and whether an override is stored. */
  async describeAll() {
    const rows = await this.prisma.platformSetting.findMany({ where: { key: { in: Object.keys(SETTING_DEFAULTS) } } });
    const byKey = new Map(rows.map((r) => [r.key, r]));
    return (Object.keys(SETTING_DEFAULTS) as SettingKey[]).map((key) => {
      const row = byKey.get(key);
      const valid = row !== undefined && typeof row.value === typeof SETTING_DEFAULTS[key];
      return {
        key, description: SETTING_META[key].description, type: typeof SETTING_DEFAULTS[key], default: SETTING_DEFAULTS[key],
        value: valid ? row.value : SETTING_DEFAULTS[key], overridden: valid, min: SETTING_META[key].min ?? null, max: SETTING_META[key].max ?? null,
        updatedAt: valid ? row.updatedAt : null, updatedBy: valid ? row.updatedBy : null,
      };
    });
  }

  /** Returns an error message when the value is not acceptable for the key, otherwise null. */
  validate(key: SettingKey, value: unknown): string | null {
    const def = SETTING_DEFAULTS[key];
    if (typeof value !== typeof def) return `${key} must be a ${typeof def}`;
    if (typeof value === 'number') {
      const { min, max } = SETTING_META[key];
      if (!Number.isInteger(value)) return `${key} must be a whole number`;
      if (min !== undefined && value < min) return `${key} must be at least ${min}`;
      if (max !== undefined && value > max) return `${key} must be at most ${max}`;
    }
    return null;
  }

  async set(key: SettingKey, value: boolean | number, actorId: string): Promise<{ previous: unknown }> {
    const previous = (await this.prisma.platformSetting.findUnique({ where: { key } }))?.value ?? null;
    await this.prisma.platformSetting.upsert({
      where: { key }, create: { key, value, description: SETTING_META[key].description, updatedBy: actorId }, update: { value, updatedBy: actorId },
    });
    this.invalidate();
    return { previous };
  }

  async reset(key: SettingKey): Promise<{ previous: unknown }> {
    const previous = (await this.prisma.platformSetting.findUnique({ where: { key } }))?.value ?? null;
    await this.prisma.platformSetting.deleteMany({ where: { key } });
    this.invalidate();
    return { previous };
  }

  isKey(key: string): key is SettingKey {
    return Object.prototype.hasOwnProperty.call(SETTING_DEFAULTS, key);
  }
}
