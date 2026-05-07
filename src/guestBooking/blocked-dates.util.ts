// Pure date helpers for the public blocked-dates calendar. All arithmetic is UTC.

const DAY_MS = 86_400_000;

// How far past today the blocked-dates calendar is returned.
export const BLOCKED_WINDOW_DAYS = 366;

function startOfUtcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

// Intersects [rangeStart, rangeEnd] with [today, today + BLOCKED_WINDOW_DAYS] (UTC days).
// An empty intersection yields start > end.
export function clampBlockedRange(
  rangeStart: Date,
  rangeEnd: Date,
  now: Date = new Date(),
): { start: Date; end: Date } {
  const today = startOfUtcDay(now).getTime();
  const windowEnd = today + BLOCKED_WINDOW_DAYS * DAY_MS;
  const start = Math.max(startOfUtcDay(rangeStart).getTime(), today);
  const end = Math.min(startOfUtcDay(rangeEnd).getTime(), windowEnd);
  return { start: new Date(start), end: new Date(end) };
}

// Every UTC-midnight day from start to end, inclusive. Returns [] when start > end.
export function enumerateDays(start: Date, end: Date): Date[] {
  const days: Date[] = [];
  const last = startOfUtcDay(end).getTime();
  for (
    const day = startOfUtcDay(start);
    day.getTime() <= last;
    day.setUTCDate(day.getUTCDate() + 1)
  ) {
    days.push(new Date(day));
  }
  return days;
}
