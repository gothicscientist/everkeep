/** The offline lines of the monthly summary, counted by the customer's own days. */
import { localDateTime } from '../backup/naming.js';
import type { OfflineGap } from '../store/types.js';
import { dateAndTime, intersect, timeRanges } from '../time.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const SHOWN = 3;

export function formatDuration(ms: number): string {
  const totalMin = Math.max(1, Math.round(ms / MINUTE));
  if (totalMin < 60) return `${totalMin} min`;
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hours} hr ${mins} min` : `${hours} hr`;
}

/** What one camera missed on one day, or on several whole days in a row. */
interface Line {
  deviceId: string;
  from: number;
  /** A moment on the last day. */
  last: number;
  ms: number;
  wholeDay: boolean;
  /** The camera was already offline when the day began. */
  continued: boolean;
  gaps: OfflineGap[];
}

const nextDate = (date: string) => new Date(Date.parse(date) + DAY).toISOString().slice(0, 10);

/** The part of one gap inside `month`, cut at each midnight on the customer's clock. */
function byDay(gap: OfflineGap, month: { from: number; before: number }, timeZone: string): Line[] {
  const from = Math.max(gap.startedAt, month.from);
  const before = Math.min(gap.endedAt ?? month.before, month.before);
  if (from >= before) return [];
  const lines: Line[] = [];
  const lastDate = localDateTime(before - 1, timeZone).date;
  for (let { date } = localDateTime(from, timeZone); date <= lastDate; date = nextDate(date)) {
    // A day is 23 or 25 hours long when the clocks change.
    const day = timeRanges({ from: date, to: date }, timeZone) ?? [];
    const parts = intersect(day, [{ from, before }]);
    if (parts.length === 0) continue;
    const length = (ranges: typeof day) => ranges.reduce((sum, r) => sum + r.before - r.from, 0);
    const wholeDay = length(parts) === length(day);
    const previous = lines.at(-1);
    if (wholeDay && previous?.wholeDay) {
      previous.last = parts[0]!.from;
      continue;
    }
    lines.push({
      deviceId: gap.deviceId,
      from: parts[0]!.from,
      last: parts[0]!.from,
      ms: length(parts),
      wholeDay,
      continued: gap.startedAt < parts[0]!.from,
      gaps: [gap],
    });
  }
  return lines;
}

/**
 * One line per camera and day, because a flaky camera would fill the list with the same line.
 * The first three are named. After them: how long a named outage went on, then a count of the others.
 */
export function offlineNotes(
  gaps: OfflineGap[],
  month: { from: number; before: number },
  timeZone: string,
  nameOf: (deviceId: string) => string,
): string[] {
  const dateOf = (at: number) => dateAndTime(at, timeZone).date;
  const lines = new Map<string, Line>();
  for (const part of gaps.flatMap((gap) => byDay(gap, month, timeZone))) {
    const key = `${part.deviceId} ${dateOf(part.from)}`;
    const line = lines.get(key);
    if (!line) {
      lines.set(key, part);
      continue;
    }
    line.ms += part.ms;
    line.continued ||= part.continued;
    line.gaps.push(...part.gaps);
  }
  const inOrder = [...lines.values()].sort((a, b) => a.from - b.from);
  const shown = inOrder.slice(0, SHOWN);
  const notes = shown.map((line) => {
    const name = nameOf(line.deviceId);
    const [date, last] = [dateOf(line.from), dateOf(line.last)];
    const since = 'continuing from the day before';
    if (line.gaps.length > 1) {
      return `${name} was offline ${line.gaps.length} times on ${date}, ${formatDuration(line.ms)} in total${line.continued ? `, the first ${since}` : ''}.`;
    }
    const when = !line.wholeDay
      ? `for ${formatDuration(line.ms)} on ${date}`
      : date === last
        ? `all day on ${date}`
        : `all day from ${date} to ${last}`;
    return `${name} was offline ${when}${line.continued ? `, ${since}` : ''}.`;
  });
  const named = new Set(shown.flatMap((line) => line.gaps));
  /** Each outage that has a day after the named lines, with its last such day. */
  const later = new Map(inOrder.slice(SHOWN).flatMap((line) => line.gaps.map((gap) => [gap, line.last])));
  for (const [gap, last] of later) {
    if (!named.has(gap)) continue;
    // "This outage" is only clear right after a line about that one outage.
    const above = shown.at(-1)!.gaps;
    const who = above.length === 1 && above[0] === gap ? 'This outage continued' : `${nameOf(gap.deviceId)} stayed offline`;
    notes.push(`${who} into ${dateOf(last)}.`);
  }
  const more = [...later.keys()].filter((gap) => !named.has(gap)).length;
  if (more > 0) {
    notes.push(`There ${more === 1 ? 'was 1 more offline time' : `were ${more} more offline times`}.`);
  }
  return notes;
}
