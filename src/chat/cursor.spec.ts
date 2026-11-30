import { decodeCursor, encodeCursor } from './cursor';

describe('message cursor', () => {
  const cur = { at: new Date('2026-11-30T10:20:30.123Z'), id: '3f2b8c1e-5d4a-4b6f-9a1c-0e7d8f9a2b3c' };

  it('round-trips with millisecond precision', () => expect(decodeCursor(encodeCursor(cur))).toEqual(cur));
  it('is URL-safe', () => expect(encodeCursor(cur)).toMatch(/^[A-Za-z0-9_-]+$/));

  it.each(['', 'garbage', '!!!', Buffer.from('not-a-date|3f2b8c1e-5d4a-4b6f-9a1c-0e7d8f9a2b3c').toString('base64url'), Buffer.from('2026-11-30T10:20:30.123Z|short').toString('base64url'), Buffer.from('2026-11-30T10:20:30.123Z').toString('base64url')])(
    'rejects %p', (raw) => expect(decodeCursor(raw)).toBeNull(),
  );
});
