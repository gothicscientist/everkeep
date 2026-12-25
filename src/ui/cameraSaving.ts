/**
 * Whether new clips of a camera are being saved, and if not, why.
 * Being in the plan is not enough, so every page asks here instead of guessing from the plan.
 */
import { escapeHtml } from '../html.js';
import type { DriveDestination } from '../drive/destination.js';
import type { CameraRecord, Stores } from '../store/types.js';
import { PRICE } from './plan.js';

/** Where clips of a Ring account go. Only 'ready' saves anything. */
export type Place = 'ready' | 'full' | 'signed_out' | 'none';

export type SavingState =
  | 'saving'
  | 'encrypted'
  | 'not_in_plan'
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
  paid: boolean,
  /** Ring answered the latest check. */
  current: boolean,
  place: Place,
): SavingState {
  if (camera.encrypted) return 'encrypted';
  if (!paid) return 'not_in_plan';
  if (!current) return 'no_answer';
  if (camera.encrypted === undefined) return 'unconfirmed';
  if (place !== 'ready') return 'no_place';
  if (camera.online === false) return 'offline';
  return camera.motionOff ? 'motion_off' : 'saving';
}

const DAY_MS = 24 * 60 * 60_000;

/** Where new clips of one Ring account go right now. A computer keeps working while Google Drive does not. */
export async function readPlace(
  deps: {
    stores: Pick<Stores, 'clips' | 'companions'>;
    drive?: Pick<DriveDestination, 'status'>;
    pc: boolean;
  },
  accountId: string,
  at: number,
): Promise<Place> {
  if (deps.pc && (await deps.stores.companions.listByAccount(accountId)).length > 0) return 'ready';
  const status = (await deps.drive?.status(accountId)) ?? 'none';
  if (status !== 'active') return status === 'none' ? 'none' : 'signed_out';
  // Clips wait for up to a day, so an older one is not about now.
  return (await deps.stores.clips.waitingForSpace(accountId, at - 3 * DAY_MS)) ? 'full' : 'ready';
}

/** Why there is no place to save to. `pc` is true where a computer could be one too. */
export function noPlace(place: Exclude<Place, 'ready'>, pc: boolean): string {
  if (place === 'full') return 'Google Drive is full';
  if (place === 'signed_out') return 'Google Drive is signed out';
  return pc ? 'No Google Drive or computer is connected' : 'Google Drive is not connected';
}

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
