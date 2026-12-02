import { DomainEvents } from './domain-events.service';

describe('DomainEvents', () => {
  const payload = { userId: 'u', listingId: 'l', sellerId: 's' };

  it('delivers events to subscribers', () => {
    const events = new DomainEvents();
    const seen: unknown[] = [];
    events.on('favorite.added', (p) => seen.push(p));
    events.emit('favorite.added', payload);
    expect(seen).toEqual([payload]);
  });

  it('a throwing or rejecting subscriber never breaks the emitter or other subscribers', async () => {
    const events = new DomainEvents();
    const seen: unknown[] = [];
    events.on('favorite.added', () => { throw new Error('boom'); });
    events.on('favorite.added', async () => { throw new Error('async boom'); });
    events.on('favorite.added', (p) => seen.push(p));
    expect(() => events.emit('favorite.added', payload)).not.toThrow();
    await new Promise((r) => setImmediate(r));
    expect(seen).toHaveLength(1);
  });
});
