/**
 * What a screen or an email needs to know about Everkeep cloud, the place where we hold
 * the video ourselves. Pure: no clock, no database, no AWS.
 */
export const GB = 1_000_000_000;
const DAY = 24 * 60 * 60_000;

export interface CloudLimits {
  /** New video a month for each paid camera, shared across the account. */
  bytesPerCamera: number;
  /** From this share of the month's space on, the owner is warned. */
  warnPercent: number;
  /** After the plan ends: how long clips can still be downloaded before they are deleted. */
  daysAfterPlan: number;
}

/**
 * off        = the customer has not chosen Everkeep cloud
 * saving     = new clips are saved here
 * almost_full = still saving, but 80% of this month's space is used
 * full       = this month's space is used: only doorbell presses, or a clip saved by hand
 * stopped    = the customer stopped saving here. Saved clips stay and still play
 * plan_ended = nothing new. Clips can be downloaded until `deletesAt`, then they are deleted
 */
export type CloudState = 'off' | 'saving' | 'almost_full' | 'full' | 'stopped' | 'plan_ended';

export interface CloudSummary {
  state: CloudState;
  usedBytes: number;
  limitBytes: number;
  /** Rounded down, so 100 only when the space is really used. Can pass 100. */
  percent: number;
  /** When the next month's space starts: the first of the month, UTC. */
  resetsAt: number;
  /** Only with plan_ended: when the clips are deleted for good. */
  deletesAt?: number;
}

/** The month that `at` is in, as YYYY-MM in UTC. Usage is counted per month. */
export const monthOf = (at: number): string => new Date(at).toISOString().slice(0, 7);

export function nextMonth(at: number): number {
  const day = new Date(at);
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1);
}

export function deletesAt(planEndedAt: number, limits: CloudLimits): number {
  return planEndedAt + limits.daysAfterPlan * DAY;
}

export function summarize(input: {
  /** Undefined when the customer never chose Everkeep cloud, or deleted everything in it. */
  place?: { saving: boolean; planEndedAt?: number };
  usedBytes: number;
  cameras: number;
  limits: CloudLimits;
  now: number;
}): CloudSummary {
  const { place, usedBytes, limits, now } = input;
  const limitBytes = input.cameras * limits.bytesPerCamera;
  const percent = limitBytes > 0 ? Math.floor((usedBytes / limitBytes) * 100) : 0;
  const base = { usedBytes, limitBytes, percent, resetsAt: nextMonth(now) };
  if (!place) return { state: 'off', ...base };
  if (place.planEndedAt !== undefined) {
    return { state: 'plan_ended', ...base, deletesAt: deletesAt(place.planEndedAt, limits) };
  }
  if (!place.saving) return { state: 'stopped', ...base };
  // No paid camera: then nothing is saved anyway, and it is not the space that is missing.
  if (limitBytes > 0 && usedBytes >= limitBytes) return { state: 'full', ...base };
  return { state: percent >= limits.warnPercent ? 'almost_full' : 'saving', ...base };
}
