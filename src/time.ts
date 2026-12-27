/** Dates and times as the customer reads and types them, in their time zone. */
import { localDateTime } from './backup/naming.js';
import type { TimeRange } from './store/types.js';

/** Until the customer's browser told us theirs. */
export const DEFAULT_TIME_ZONE = 'America/New_York';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Such as "Dec 25, 2026" and "2:14 PM". */
export function dateAndTime(at: number, timeZone: string): { date: string; time: string } {
  return {
    date: new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'medium' }).format(at),
    time: new Intl.DateTimeFormat('en-US', { timeZone, timeStyle: 'short' }).format(at),
  };
}

/** How far the zone's clocks are ahead of UTC at this moment. */
function offsetAt(at: number, timeZone: string): number {
  const { date, time } = localDateTime(at, timeZone);
  return Date.parse(`${date}T${time.replaceAll('-', ':')}Z`) - Math.floor(at / 1000) * 1000;
}

/** Every moment a clock on the wall shows this time: one, two when clocks go back, or none. */
function moments(wall: number, timeZone: string): number[] {
  const offsets = new Set([offsetAt(wall - DAY, timeZone), offsetAt(wall + DAY, timeZone)]);
  return [...offsets]
    .map((offset) => wall - offset)
    .filter((at) => at + offsetAt(at, timeZone) === wall)
    .sort((a, b) => a - b);
}

/** The moment the clocks changed, within a day of this time. */
function clockChange(wall: number, timeZone: string): number {
  let [before, after] = [wall - DAY, wall + DAY];
  const offset = offsetAt(before, timeZone);
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (offsetAt(middle, timeZone) === offset) before = middle;
    else after = middle;
  }
  return after;
}

/** "2026-12-25" and "14:14" as UTC, or undefined if there is no such date or time. */
function parseWall(date: string, time: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return undefined;
  const wall = Date.parse(`${date}T${time}:00Z`);
  // "2026-02-30" would quietly become March.
  return new Date(wall || 0).toISOString().startsWith(`${date}T${time}`) ? wall : undefined;
}

const FOREVER = Number.MAX_SAFE_INTEGER;

/** When the clock on the wall shows less than this time, and when it shows this or more. */
function split(wall: number, timeZone: string): { less: TimeRange[]; more: TimeRange[] } {
  const [first, second] = moments(wall, timeZone);
  if (first === undefined || second === undefined) {
    const at = first ?? clockChange(wall, timeZone);
    return { less: [{ from: 0, before: at }], more: [{ from: at, before: FOREVER }] };
  }
  // Clocks went back in between, so the wall showed less than this time again.
  const back = clockChange(wall, timeZone);
  return {
    less: [
      { from: 0, before: first },
      { from: back, before: second },
    ],
    more: [
      { from: first, before: back },
      { from: second, before: FOREVER },
    ],
  };
}

/** The moments that are in both. */
export function intersect(a: TimeRange[], b: TimeRange[]): TimeRange[] {
  return a
    .flatMap((x) =>
      b.map((y) => ({ from: Math.max(x.from, y.from), before: Math.min(x.before, y.before) })),
    )
    .filter(({ from, before }) => from < before);
}

/**
 * The moments when the customer's clock shows a time from the first date and time
 * through the last minute asked for. Undefined for a date or time that never was.
 */
export function timeRanges(
  asked: { from?: string; fromTime?: string; to?: string; toTime?: string },
  timeZone: string,
): TimeRange[] | undefined {
  let ranges: TimeRange[] = [{ from: 0, before: FOREVER }];
  for (const [date, time, side] of [
    [asked.from, asked.fromTime, 'more'],
    [asked.to, asked.toTime, 'less'],
  ] as const) {
    if (!date) continue;
    const wall = parseWall(date, time || '00:00');
    if (wall === undefined) return undefined;
    // Clocks went forward past it. A whole day can still begin with such a jump.
    if (time && moments(wall, timeZone).length === 0) return undefined;
    const edge = side === 'more' ? wall : wall + (time ? MINUTE : DAY);
    ranges = intersect(ranges, split(edge, timeZone)[side]);
  }
  return ranges;
}
