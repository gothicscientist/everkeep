/** Dates and times as the customer reads and types them, in their time zone. */
import { localDateTime } from './backup/naming.js';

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

/** Every moment a clock on the wall shows this time: usually one, two when clocks go back. */
function moments(wall: number, timeZone: string): number[] {
  const offsets = [offsetAt(wall - DAY, timeZone), offsetAt(wall + DAY, timeZone)];
  const exact = offsets
    .filter((offset) => offsetAt(wall - offset, timeZone) === offset)
    .map((offset) => wall - offset);
  // Clocks went forward past it: no wall ever showed this time.
  return exact.length > 0 ? exact : [wall - offsets[0]!];
}

/** "2026-12-25" and "14:14" as UTC, or undefined if there is no such date or time. */
function parseWall(date: string, time: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return undefined;
  const wall = Date.parse(`${date}T${time}:00Z`);
  // "2026-02-30" would quietly become March.
  return new Date(wall || 0).toISOString().startsWith(`${date}T${time}`) ? wall : undefined;
}

/** The first moment of a date, or of a minute in it. */
export function startOf(date: string, time: string, timeZone: string): number | undefined {
  const wall = parseWall(date, time || '00:00');
  return wall === undefined ? undefined : Math.min(...moments(wall, timeZone));
}

/** The moment just after a date, or after a minute in it. */
export function endOf(date: string, time: string, timeZone: string): number | undefined {
  const wall = parseWall(date, time || '00:00');
  if (wall === undefined) return undefined;
  return time
    ? Math.max(...moments(wall, timeZone)) + MINUTE
    : Math.min(...moments(wall + DAY, timeZone));
}
