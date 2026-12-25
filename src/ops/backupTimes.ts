const HOUR_MS = 60 * 60_000;
export const BACKUP_EVERY_MS = 6 * HOUR_MS;
/** The privacy page promises 14 days. */
export const KEEP_MS = 13 * 24 * HOUR_MS;

/** 2026-12-25T20:00:00.000Z is 20261225T200000 in a file name. */
export const stamp = (time: number) =>
  new Date(time).toISOString().slice(0, 19).replace(/[-:]/g, '');

export function fromStamp(text: string): number {
  return Date.parse(text.replace(/^(....)(..)(..)T(..)(..)(..)$/, '$1-$2-$3T$4:$5:$6Z'));
}
