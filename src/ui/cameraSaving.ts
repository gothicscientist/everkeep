/**
 * Whether new clips of a camera are being saved, and if not, why.
 * Being in the plan is not enough, so every page asks here instead of guessing from the plan.
 */
import { escapeHtml } from '../html.js';
import type { DriveDestination } from '../drive/destination.js';
import type { CameraRecord, Stores } from '../store/types.js';
import { PRICE } from './plan.js';

export interface Place {
  driveStatus: 'none' | 'active' | 'needs_reconnect';
  /** Clips are waiting because Google Drive has no room for them. */
  driveFull: boolean;
  pcPaired: number;
  /** In one word. Only 'ready' saves anything. */
  state: 'ready' | 'full' | 'signed_out' | 'none';
  /** New clips have somewhere to go right now. */
  ready: boolean;
}

export type SavingState =
  | 'saving'
  | 'encrypted'
  | 'not_in_plan'
  /** Ring did not answer about the plan, so this camera may be paid for by now. */
  | 'plan_unknown'
  /** Ring did not answer, so what it said last may no longer be true. */
  | 'no_answer'
  /** Ring did not say whether video encryption is on. */
  | 'unconfirmed'
  /** No Google Drive or computer to save to. */
  | 'no_place'
  | 'offline'
  /** Doorbell presses can still be saved, so this is not "not saving". */
  | 'motion_off';

type Facts = Pick<CameraRecord, 'encrypted' | 'motionOff'> & { online?: boolean };

/** The first broken link, in the order that the customer has to fix it. */
export function savingState(
  camera: Facts,
  known: {
    paid: boolean;
    /** Ring answered the latest question about the plan. */
    planKnown: boolean;
    /** Ring answered the latest check of the cameras. */
    current: boolean;
    place: Place['state'];
  },
): SavingState {
  const { paid, planKnown, current, place } = known;
  if (camera.encrypted) return 'encrypted';
  if (!paid) return planKnown ? 'not_in_plan' : 'plan_unknown';
  if (!current) return 'no_answer';
  if (camera.encrypted === undefined) return 'unconfirmed';
  if (place !== 'ready') return 'no_place';
  if (camera.online === false) return 'offline';
  return camera.motionOff ? 'motion_off' : 'saving';
}

const DAY_MS = 24 * 60 * 60_000;

/**
 * Where new clips of one Ring account go right now. A computer keeps working while Google Drive
 * does not. Every page and email reads it here, so no two can disagree.
 */
export async function readPlace(
  deps: {
    stores: Pick<Stores, 'clips' | 'companions'>;
    drive?: Pick<DriveDestination, 'status'>;
    pc: boolean;
  },
  accountId: string,
  now: number,
): Promise<Place> {
  const driveStatus = (await deps.drive?.status(accountId)) ?? 'none';
  // Clips wait for up to a day, so an older one is not about now.
  const driveFull =
    driveStatus === 'active' && (await deps.stores.clips.waitingForSpace(accountId, now - 3 * DAY_MS));
  const pcPaired = deps.pc ? (await deps.stores.companions.listByAccount(accountId)).length : 0;
  const drive = { none: 'none', needs_reconnect: 'signed_out', active: driveFull ? 'full' : 'ready' } as const;
  const state = pcPaired > 0 ? 'ready' : drive[driveStatus];
  return { driveStatus, driveFull, pcPaired, state, ready: state === 'ready' };
}

/** Why there is no place to save to. `pc` is true where a computer could be one too. */
export function noPlace(place: Exclude<Place['state'], 'ready'>, pc: boolean): string {
  if (place === 'full') return 'Google Drive is full';
  if (place === 'signed_out') return 'Google Drive is signed out';
  return pc ? 'No Google Drive or computer is connected' : 'Google Drive is not connected';
}

/** What to do about it, before anything else about a camera. Without a price: nothing could be saved yet. */
export function placeFirst(place: Exclude<Place['state'], 'ready'>, pc: boolean): string {
  const fix = {
    full: 'free up space in Google Drive',
    signed_out: 'reconnect Google Drive',
    none: `connect Google Drive${pc ? ' or a computer' : ''}`,
  }[place];
  return `First ${fix}. Until then, no camera can be saved.`;
}

/** Ring may still report these, so "nothing is saved" would not be true. */
export const PRESSES_ONLY =
  'Motion detection is off in Ring, so only doorbell button presses can be saved.';

/** Never suggest paying for a sensor, or for a camera that is or may turn out to be encrypted. */
export const isWorthAdding = (
  camera: { isCamera: boolean; encrypted?: boolean },
  paid: boolean,
): boolean => !paid && camera.isCamera && camera.encrypted === false;

const nameList = (names: string[]) =>
  escapeHtml(new Intl.ListFormat('en-US').format(names));

/** The one step to add a camera that Ring already shares. Ring changes the plan, not Everkeep. */
export function howToAdd(names: string[]): string {
  const one = names.length === 1;
  return `${nameList(names)} ${one ? 'is' : 'are'} not in your plan. To add ${one ? 'it' : 'one'}, open Ring My Apps in the Ring app and change your Everkeep plan. ${PRICE}. Billed by Ring.`;
}

/** Ring tells us only about cameras that the customer shares, so a missing one cannot be named. */
export const NOT_SHARED =
  'Everkeep sees only the cameras you share with it in Ring My Apps. One that is not in this list is not saved.';
