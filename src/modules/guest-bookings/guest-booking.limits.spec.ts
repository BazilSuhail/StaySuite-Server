import { MAX_STAY_NIGHTS } from './guest-booking.service';
import {
  BLOCKED_WINDOW_DAYS,
  clampBlockedRange,
  enumerateDays,
} from './blocked-dates.util';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-06T00:00:00Z');

describe('booking limits', () => {
  it('MAX_STAY_NIGHTS is 90', () => {
    expect(MAX_STAY_NIGHTS).toBe(90);
  });
});

describe('blocked-dates helpers', () => {
  it('BLOCKED_WINDOW_DAYS is no more than 366 days', () => {
    expect(BLOCKED_WINDOW_DAYS).toBeLessThanOrEqual(366);
  });

  it('clampBlockedRange caps a 1900 to 9999 range at no more than 367 days', () => {
    const { start, end } = clampBlockedRange(
      new Date('1900-01-01T00:00:00Z'),
      new Date('9999-12-31T00:00:00Z'),
      NOW,
    );
    const days = enumerateDays(start, end);
    expect(days.length).toBeLessThanOrEqual(367);
    expect(days.length).toBeGreaterThan(0);
  });

  it('clampBlockedRange returns start after end for a range entirely in the past', () => {
    const { start, end } = clampBlockedRange(
      new Date('2020-01-01T00:00:00Z'),
      new Date('2020-02-01T00:00:00Z'),
      NOW,
    );
    expect(start.getTime()).toBeGreaterThan(end.getTime());
    expect(enumerateDays(start, end)).toEqual([]);
  });

  it('enumerateDays yields UTC midnight for each day, inclusive of both ends', () => {
    const days = enumerateDays(
      new Date('2027-03-01T05:00:00Z'),
      new Date('2027-03-03T19:00:00Z'),
    );
    expect(days.map((d) => d.toISOString())).toEqual([
      '2027-03-01T00:00:00.000Z',
      '2027-03-02T00:00:00.000Z',
      '2027-03-03T00:00:00.000Z',
    ]);
  });

  it('enumerateDays returns [] for a reversed range', () => {
    expect(
      enumerateDays(
        new Date('2027-03-10T00:00:00Z'),
        new Date('2027-03-01T00:00:00Z'),
      ),
    ).toEqual([]);
  });

  it('enumerateDays spans whole days across a 90-night stay', () => {
    const start = new Date('2027-01-01T00:00:00Z');
    const end = new Date(start.getTime() + 90 * DAY_MS);
    expect(enumerateDays(start, end)).toHaveLength(91);
  });
});
