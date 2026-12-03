import { dailySeries } from './daily-series';

describe('dailySeries', () => {
  it('ends on the current date in Pakistan, not in UTC', () => {
    // 20:00 UTC on the 2nd is already 01:00 on the 3rd in Karachi.
    const { dates, since } = dailySeries(3, new Date('2026-12-02T20:00:00Z'));
    expect(dates).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(since.toISOString()).toBe('2026-11-30T19:00:00.000Z');
  });

  it('returns exactly one date for a single day', () => {
    expect(dailySeries(1, new Date('2026-12-02T10:00:00Z')).dates).toEqual(['2026-12-02']);
  });
});
