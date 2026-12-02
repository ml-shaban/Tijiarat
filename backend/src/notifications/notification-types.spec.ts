import { NotificationType } from '@prisma/client';
import { MUTABLE_TYPES, TYPE_CONFIG, texts } from './notification-types';

describe('notification types', () => {
  it('configures every type in the database enum', () => {
    expect(Object.keys(TYPE_CONFIG).sort()).toEqual(Object.values(NotificationType).sort());
  });

  it('never lets users mute moderation notices or system messages', () => {
    expect(MUTABLE_TYPES).not.toContain('SYSTEM');
    expect(MUTABLE_TYPES).not.toContain('LISTING_REMOVED');
    expect(MUTABLE_TYPES).toContain('NEW_MESSAGE');
  });

  it('keeps chat out of the notification centre (it has its own unread counters)', () => {
    expect(TYPE_CONFIG.NEW_MESSAGE.inApp).toBe(false);
    expect(TYPE_CONFIG.NEW_MESSAGE.push).toBe(true);
  });

  it('every type uses at least one channel', () => {
    for (const c of Object.values(TYPE_CONFIG)) expect(c.inApp || c.push || c.email).toBe(true);
  });

  it('formats prices and shortens long titles', () => {
    expect(texts.priceDrop('Phone', 1200, 999.5, 'PKR').body).toBe('"Phone" dropped from PKR 1,200 to PKR 999.5.');
    expect(texts.approved('x'.repeat(200)).body.length).toBeLessThan(120);
    expect(texts.newMessage('Ali', 'y'.repeat(500)).body.length).toBeLessThanOrEqual(120);
  });
});
