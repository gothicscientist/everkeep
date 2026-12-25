/**
 * What Clips says at the top: one status, and at most one thing to do.
 * Every sentence rests on something the server knows. Nothing here guesses.
 */
import type { BillingRecord, CameraRecord } from '../store/types.js';
import { DO_NOT_PAY_AGAIN, ENCRYPTED_BEFORE, PRICE } from './plan.js';
import { ALL_ENCRYPTED, THESE_ENCRYPTED } from './ringSettings.js';

/** Whether an active Ring subscription pays for this camera. */
export function isPaid(
  camera: Pick<CameraRecord, 'deviceId' | 'locationId'>,
  billing: BillingRecord | undefined,
  now: number,
): boolean {
  return (billing?.coverage ?? []).some(
    (entry) =>
      entry.expiresAt > now &&
      (entry.deviceIds.includes(camera.deviceId) ||
        (camera.locationId !== undefined && entry.locationIds.includes(camera.locationId))),
  );
}

/**
 * Whether video encryption is on for every camera that we know of. No plan can save these, so
 * nobody should be told to pay first. Silence from Ring is not encryption.
 */
export function allEncrypted(cameras: Pick<CameraRecord, 'isCamera' | 'encrypted'>[]): boolean {
  const known = cameras.filter((camera) => camera.isCamera || camera.encrypted);
  return known.length > 0 && known.every((camera) => camera.encrypted === true);
}

export interface Situation {
  /** The server can save right now: plan, destination and space are fine. */
  live: boolean;
  driveStatus: 'none' | 'active' | 'needs_reconnect';
  driveFull: boolean;
  planActive: boolean;
  /** Ring did not answer the latest question about the plan, so "no plan" is not known. */
  planUnknown?: boolean;
  /** The plan's last day, when it is over. */
  planEnded?: string;
  /** Ring no longer accepts our access, so no clip can be fetched. */
  ringSignedOut: boolean;
  /** No camera that we know of is both paid for and readable. */
  nothingToSave: boolean;
  /** Video encryption is on for every camera. */
  allEncrypted?: boolean;
  /** The customer has more Ring accounts than this one. */
  several?: boolean;
  /** Ring shares none, removed them all, or has not told us about any yet. */
  noCameras: boolean;
  /** Every camera that would be saved is offline. */
  allOffline: boolean;
  /** Ring stopped answering after it said so, so some may be back. */
  offlineUnsure?: boolean;
  kept: number;
  copying: number;
  /** The newest saved clip. */
  last?: {
    /** Such as "Front Door, Dec 2, 4:47 PM". */
    label: string;
    /** Where it opens. Absent for a copy that is only on a computer. */
    url?: string;
    recent: boolean;
    /** Ring has reported nothing after it. */
    newest: boolean;
  };
}

export interface NextStep {
  /** The aurora is lit only while this is true. */
  live: boolean;
  status: string;
  /** Said instead of the count, while there is nothing to count or for the first clip. */
  headline?: string;
  detail?: string;
  action?: { label: string; href: string };
  /** The first clip is saved. */
  first?: boolean;
}

/** Google's own page that shows what fills the account. */
export const GOOGLE_STORAGE = 'https://one.google.com/storage';

function problem(now: Situation): NextStep | undefined {
  const waiting =
    now.copying === 0
      ? undefined
      : now.copying === 1
        ? '1 clip is waiting.'
        : `${now.copying.toLocaleString('en-US')} clips are waiting.`;
  const say = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' ');

  if (now.ringSignedOut) {
    return {
      live: false,
      status: 'Ring is signed out',
      headline: 'Link Ring again',
      detail: say(waiting, 'Open Everkeep from the Ring app to start saving again.'),
    };
  }
  if (!now.planActive && now.planUnknown) {
    return {
      live: false,
      status: 'Plan not confirmed',
      headline: 'Check your plan again',
      detail: say(
        `Ring did not answer. ${DO_NOT_PAY_AGAIN}`,
        now.allEncrypted ? ENCRYPTED_BEFORE : undefined,
      ),
      action: { label: 'Check again', href: '/ring/linked?checked=1' },
    };
  }
  const noCamera = (detail: string): NextStep => ({
    live: false,
    status: 'No camera to save',
    headline: 'Check your cameras',
    detail,
    action: { label: 'Review cameras', href: '/ring/linked' },
  });
  const encrypted = now.several ? THESE_ENCRYPTED : ALL_ENCRYPTED;
  // Before the plan: paying would save nothing.
  if (!now.planActive && now.allEncrypted) return noCamera(encrypted);
  if (!now.planActive) {
    return {
      live: false,
      status: now.planEnded ? `Your plan ended ${now.planEnded}` : 'No active plan',
      headline: now.planEnded ? 'Restart your plan' : 'Start your plan',
      detail: `New clips are not saved. ${now.planEnded ? 'Restart your plan in Ring My Apps' : 'Start your plan in the Ring Appstore'}, ${PRICE}.`,
      action: { label: now.planEnded ? 'How to restart' : 'How to start', href: '/ring/linked' },
    };
  }
  // Before the first connection too: Google Drive alone would save nothing.
  if (now.nothingToSave && (now.live || (now.driveStatus === 'none' && !waiting))) {
    return noCamera(
      now.noCameras
        ? 'Everkeep has no camera from Ring right now.'
        : now.allEncrypted
          ? encrypted
          : 'None of them can be saved right now.',
    );
  }
  if (now.live) {
    // What is wrong with which camera is in the notice below.
    if (!now.allOffline) return undefined;
    return now.offlineUnsure
      ? { live: false, status: 'Cameras may be offline', headline: 'Waiting for Ring to answer' }
      : { live: false, status: 'Cameras are offline', headline: 'Waiting for your cameras' };
  }
  if (now.driveStatus === 'needs_reconnect') {
    return {
      live: false,
      status: 'Google Drive signed out',
      headline: 'Reconnect Google Drive',
      detail: say(waiting, 'Reconnect today to keep saving.'),
      action: { label: 'Reconnect Drive', href: '/ring/linked' },
    };
  }
  if (now.driveFull) {
    return {
      live: false,
      status: 'Google Drive is full',
      headline: 'Free up space',
      detail: say(waiting, 'Free up space today. Everkeep tries again every hour.'),
      action: { label: 'See what fills it', href: GOOGLE_STORAGE },
    };
  }
  return {
    live: false,
    status: 'Not saving yet',
    headline: 'One step left',
    detail: waiting
      ? say(waiting, `Connect today to save ${now.copying === 1 ? 'it' : 'them'}.`)
      : 'Then new clips save themselves.',
    action: { label: 'Connect Google Drive', href: '/ring/linked' },
  };
}

export function nextStep(now: Situation): NextStep {
  const wrong = problem(now);
  if (wrong) return now.kept > 0 ? { ...wrong, headline: undefined } : wrong;

  const status = now.copying > 0 ? 'Copying new clip' : 'Saving new clips';
  if (now.kept === 0) {
    return now.copying > 0
      ? { live: true, status, headline: 'Your first clip is on its way' }
      : {
          live: true,
          status,
          headline: 'Ready for your first clip',
          detail: 'Press your doorbell or walk past a camera. The clip shows up here in a few minutes.',
        };
  }
  const { last } = now;
  if (!last) return { live: true, status };
  if (now.kept === 1 && last.recent) {
    return {
      live: true,
      status,
      headline: 'Your first clip is saved',
      detail: `${last.label}.`,
      action: last.url ? { label: 'Watch it', href: last.url } : undefined,
      first: true,
    };
  }
  return {
    live: true,
    status,
    detail: `Last clip: ${last.label}.${!last.recent && last.newest ? ' Nothing new from Ring since.' : ''}`,
  };
}
