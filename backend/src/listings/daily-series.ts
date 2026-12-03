const DAY_MS = 86_400_000;
/** Pakistan has no daylight saving time, so a fixed offset is exact. */
const PKT_MS = 5 * 3_600_000;

/** The last `days` calendar dates in Pakistan (oldest first, ending today) and the instant the first one began. */
export function dailySeries(days: number, now: Date) {
  const today = Math.floor((now.getTime() + PKT_MS) / DAY_MS) * DAY_MS;
  const first = today - (days - 1) * DAY_MS;
  return {
    since: new Date(first - PKT_MS),
    dates: Array.from({ length: days }, (_, i) => new Date(first + i * DAY_MS).toISOString().slice(0, 10)),
  };
}
