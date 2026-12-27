/** Readable folders and file names, such as "Front Door / 2027-03-12 / 14-14-05 Motion.mp4". */
import type { ClipRecord } from '../store/types.js';

/** The most a name can hold, in UTF-16 units, which is how Windows counts. */
const MAX_NAME = 60;

/** Cuts between characters as people see them, so an emoji is kept whole or left out. */
function shorten(value: string): string {
  if (value.length <= MAX_NAME) return value;
  let kept = '';
  for (const { segment } of new Intl.Segmenter().segment(value)) {
    if (kept.length + segment.length > MAX_NAME) break;
    kept += segment;
  }
  return kept;
}

/** Safe on Windows, on a NAS and in Drive. */
export function safeName(value: string, fallback: string): string {
  const oneLine = value
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return shorten(oneLine).replace(/[. ]+$/, '') || fallback;
}

export function localDateTime(time: number, timeZone = 'UTC'): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(time)
      .map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}-${parts.minute}-${parts.second}`,
  };
}

/** Ring serves at most 15 minutes per download. */
export const MAX_CHUNK_MS = 15 * 60_000;

/** A recording as the downloads it takes. */
export function clipRanges(start: number, end: number): { start: number; duration: number }[] {
  const ranges = [];
  for (let from = start; from < end; from += MAX_CHUNK_MS) {
    ranges.push({ start: from, duration: Math.min(end - from, MAX_CHUNK_MS) });
  }
  return ranges;
}

/** The folder of a camera, under the name that it had when this clip was saved. */
export const cameraFolder = ({ deviceId, deviceName }: ClipRecord) => ({
  key: `camera:${deviceId}`,
  name: safeName(deviceName ?? '', 'Camera'),
});

export const dayFolder = ({ deviceId }: ClipRecord, date: string) => ({
  key: `day:${deviceId}:${date}`,
  name: date,
});

export function clipPath(record: ClipRecord, timeZone: string | undefined, part: number) {
  const { date, time } = localDateTime(record.eventTime, timeZone);
  const label = [
    time,
    record.kind === 'ding' ? 'Doorbell' : 'Motion',
    record.componentId === undefined ? '' : `camera ${safeName(record.componentId, '?')}`,
    part > 1 ? `(part ${part})` : '',
  ];
  return {
    folders: [cameraFolder(record), dayFolder(record, date)],
    name: `${label.filter(Boolean).join(' ')}.mp4`,
  };
}
