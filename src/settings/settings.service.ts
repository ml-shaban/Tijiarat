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
}
