/** How saving goes on a customer's PC or NAS, as far as Everkeep can tell from here. */
import type { Companion } from '../store/types.js';
import type { SaverState } from './protocol.js';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * A program that runs is never silent for longer: one large download can take 30 minutes, and
 * after trouble it waits up to 10. Everything it asks for counts, not only the list of clips.
 */
const SILENT_MS = 35 * MINUTE_MS;

/**
 * How long saving can stand still before it is a problem. Clips are not lost meanwhile: they
 * wait at Ring, for as long as the customer set there. That is 60 days for most cameras in the
 * US and 30 for 4K ones, and the customer can choose 1, 3, 7, 14, 21, 30, 60, 90, 120 or 180.
 * https://ring.com/support/articles/1nce1/Understanding-and-Adjusting-Your-Video-Storage-Time
 *
 * Three days let a computer sleep every night and be off for a weekend (Friday evening to
 * Monday morning is about 63 hours) without a word. With 7 days at Ring that leaves four to put
 * it right. Ring does not tell us what the customer set, so with 1 or 3 days this is too late.
 */
export const STOPPED_AFTER_MS = 3 * DAY_MS;

export type PcProblem = 'off' | Exclude<SaverState, 'ok'>;

export interface PcStatus {
  problem?: PcProblem;
  label: string;
  /** Needs the customer. A computer that is only asleep does not. */
  bad: boolean;
}

/**
 * "Can't save to folder", not "Read only": the folder is there and has room, but the computer
 * does not let Everkeep write in it. The way out is a permission, not a cable or a tidy-up.
 * "Can't save to drive": writing fails for any other reason, as when the drive is dying.
 */
const LABELS: Record<PcProblem, string> = {
  off: 'Off',
  folder_missing: 'Folder missing',
  disk_full: 'Disk full',
  read_only: "Can't save to folder",
  drive_failing: "Can't save to drive",
};

/** The last time this computer could save. Older records only know when it was last there. */
export const lastWorked = ({ workingAt, lastSeenAt, pairedAt }: Companion): number =>
  workingAt ?? lastSeenAt ?? pairedAt;

export function pcStatus(computer: Companion, now: number): PcStatus {
  const silent = now - (computer.lastSeenAt ?? computer.pairedAt) > SILENT_MS;
  const { state = 'ok' } = computer;
  const problem = silent ? 'off' : state === 'ok' ? undefined : state;
  if (!problem) return { label: 'Working', bad: false };
  return {
    problem,
    label: LABELS[problem],
    bad: problem !== 'off' || now - lastWorked(computer) >= STOPPED_AFTER_MS,
  };
}

/** The computer that saved last, which stands for the others when none of them works. */
export const latestOf = (computers: Companion[]): Companion | undefined =>
  [...computers].sort((a, b) => lastWorked(b) - lastWorked(a))[0];

/** One status for all of a customer's computers. One that works is enough to save clips. */
export function placeStatus(computers: Companion[], now: number): PcStatus | undefined {
  const all = computers.map((computer) => pcStatus(computer, now));
  const latest = latestOf(computers);
  return (
    all.find(({ problem }) => !problem) ??
    all.find(({ bad }) => !bad) ??
    (latest && pcStatus(latest, now))
  );
}

/** The mark in front of a status. The words next to it say the same. */
export const pcTick = ({ problem, bad }: PcStatus): string =>
  bad
    ? '<span class="tick gap" aria-hidden="true">!</span>'
    : problem
      ? '<span class="tick muted" aria-hidden="true">·</span>'
      : '<span class="tick" aria-hidden="true">✓</span>';
