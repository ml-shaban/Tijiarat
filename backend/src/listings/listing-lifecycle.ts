import { ConflictException } from '@nestjs/common';
import { ListingStatus } from '@prisma/client';
import { createHash } from 'crypto';
import { ErrorCode } from '../common/constants/error-codes';

/**
 * Status rules ("paused" is ARCHIVED, since the spec has no separate PAUSED state):
 *
 *   DRAFT ──publish──► PENDING_REVIEW ──approve──► ACTIVE ──mark-sold──► SOLD
 *     ▲                     │ reject                │  ▲ │ expire(auto)
 *     │                     ▼                       │  │ ▼
 *   (edit, publish)      REJECTED            pause  │  │ renew      EXPIRED ──renew──► ACTIVE
 *                                                   ▼  │
 *                                                ARCHIVED ──publish(resume)
 *   Any status ──admin remove──► REMOVED (terminal for owners)
 */
export const RULES = {
  edit: ['DRAFT', 'REJECTED', 'ARCHIVED', 'ACTIVE', 'PENDING_REVIEW'],
  publish: ['DRAFT', 'REJECTED', 'ARCHIVED'],
  pause: ['ACTIVE', 'PENDING_REVIEW'],
  markSold: ['ACTIVE'],
  renew: ['ACTIVE', 'EXPIRED'],
  manageImages: ['DRAFT', 'REJECTED', 'ARCHIVED', 'ACTIVE', 'PENDING_REVIEW'],
  approve: ['PENDING_REVIEW'],
  reject: ['PENDING_REVIEW'],
} as const satisfies Record<string, readonly ListingStatus[]>;

export function assertStatus(action: keyof typeof RULES, status: ListingStatus): void {
  if (!(RULES[action] as readonly ListingStatus[]).includes(status)) {
    throw new ConflictException({
      message: `A listing that is ${status.toLowerCase().replace('_', ' ')} cannot be ${ACTION_LABEL[action]}`,
      code: ErrorCode.INVALID_STATE,
    });
  }
}

const ACTION_LABEL: Record<keyof typeof RULES, string> = {
  edit: 'edited', publish: 'published', pause: 'paused', markSold: 'marked as sold', renew: 'renewed',
  manageImages: 'changed (images)', approve: 'approved', reject: 'rejected',
};

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Fingerprint for duplicate-listing detection (same seller, category, text and price). */
export function contentHash(p: { sellerId: string; categoryId: string; title: string; description: string; price: number }): string {
  return createHash('sha256').update([p.sellerId, p.categoryId, norm(p.title), norm(p.description), p.price.toFixed(2)].join('|')).digest('hex');
}

/** Public coordinates are rounded to ~1 km so a seller's exact address is never exposed. */
export const fuzzCoordinate = (n: number) => Math.round(n * 100) / 100;
