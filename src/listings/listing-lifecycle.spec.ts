import { ConflictException } from '@nestjs/common';
import { ListingStatus } from '@prisma/client';
import { RULES, assertStatus, contentHash, fuzzCoordinate } from './listing-lifecycle';

describe('listing lifecycle rules', () => {
  const all: ListingStatus[] = ['DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'REJECTED', 'SOLD', 'EXPIRED', 'ARCHIVED', 'REMOVED'];

  it('only allows the documented transitions', () => {
    for (const action of Object.keys(RULES) as (keyof typeof RULES)[]) {
      for (const status of all) {
        const allowed = (RULES[action] as readonly string[]).includes(status);
        if (allowed) expect(() => assertStatus(action, status)).not.toThrow();
        else expect(() => assertStatus(action, status)).toThrow(ConflictException);
      }
    }
  });

  it('never lets owners touch SOLD or REMOVED listings, or publish live ones', () => {
    for (const a of ['edit', 'publish', 'pause', 'renew', 'markSold'] as const) {
      expect(() => assertStatus(a, 'REMOVED')).toThrow();
    }
    expect(() => assertStatus('edit', 'SOLD')).toThrow();
    expect(() => assertStatus('publish', 'ACTIVE')).toThrow();
    expect(() => assertStatus('markSold', 'EXPIRED')).toThrow();
  });
});

describe('contentHash', () => {
  const base = { sellerId: 's1', categoryId: 'c1', title: 'Honda Civic', description: 'Great car', price: 100 };
  it('ignores case and whitespace', () => {
    expect(contentHash({ ...base, title: '  honda   CIVIC ' })).toBe(contentHash(base));
  });
  it('differs by seller, category, text and price', () => {
    const h = contentHash(base);
    expect(contentHash({ ...base, sellerId: 's2' })).not.toBe(h);
    expect(contentHash({ ...base, categoryId: 'c2' })).not.toBe(h);
    expect(contentHash({ ...base, description: 'Other' })).not.toBe(h);
    expect(contentHash({ ...base, price: 101 })).not.toBe(h);
  });
});

describe('fuzzCoordinate', () => {
  it('rounds to ~1km', () => {
    expect(fuzzCoordinate(31.469712)).toBe(31.47);
    expect(fuzzCoordinate(-74.2728)).toBe(-74.27);
  });
});
