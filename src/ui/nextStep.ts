/**
 * What Clips shows in the hero card: one calm status, and at most one next step.
 */
import type { BillingRecord, CameraRecord } from '../store/types.js';
import { MONTH_USED } from './cloud.js';
import { DO_NOT_PAY_AGAIN, ENCRYPTED_BEFORE, PRICE } from './plan.js';
import { ALL_ENCRYPTED, RING_RECORDS, THESE_ENCRYPTED } from './ringSettings.js';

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

export function allEncrypted(cameras: Pick<CameraRecord, 'isCamera' | 'encrypted'>[]): boolean {
  const known = cameras.filter((camera) => camera.isCamera || camera.encrypted);
  return known.length > 0 && known.every((camera) => camera.encrypted === true);
}

/**
 * Ring reports no motion for a camera that has motion detection off, so walking past it does
 * nothing. `off` names those, and `walkPast` one that works. Nothing to say when none is off.
 */
export function motionOff(
  cameras: Pick<CameraRecord & { online?: boolean }, 'name' | 'motionOff' | 'online'>[],
): { off: string[]; walkPast?: string } {
  const online = cameras.filter((camera) => camera.online !== false);
  const off = online.filter((camera) => camera.motionOff).map(({ name }) => name);
  return { off, walkPast: off.length > 0 ? online.find((c) => !c.motionOff)?.name : undefined };
}

export interface Situation {
  live: boolean;
  driveStatus: 'none' | 'active' | 'needs_reconnect';
  driveFull: boolean;
  /** No place is used yet, and Google Drive is one of several to choose from. */
  choosePlace?: boolean;
  /** The only place for clips is a PC or NAS that stopped saving. This says why. */
  pcStopped?: string;
  /** The only place for clips is a PC or NAS that is off, as at night. Nothing is wrong. */
  pcResting?: boolean;
  /** The only place for clips is Everkeep cloud, and this month's space is used until then. */
  monthUsedUntil?: string;
  planActive: boolean;
  planUnknown?: boolean;
  planEnded?: string;
  ringSignedOut: boolean;
  nothingToSave: boolean;
  allEncrypted?: boolean;
  several?: boolean;
  noCameras: boolean;
  allOffline: boolean;
  /** Ring did not answer the latest question about the cameras. */
  camerasUnsure?: boolean;
  kept: number;
  copying: number;
  /** Nothing was saved yet, because Ring had no recording of the newest event. */
  noRecording?: boolean;
  /** How to make the first clip, when walking past any camera is not it. */
  firstClip?: string;
  last?: {
    label: string;
    url?: string;
    recent: boolean;
    newest: boolean;
  };
}

export interface NextStep {
  live: boolean;
  status: string;
  headline?: string;
  detail?: string;
  action?: { label: string; href: string };
  first?: boolean;
}

export const GOOGLE_STORAGE = 'https://one.google.com/storage';
/** The status while the cameras of an account are not known yet. */
export const WAITING_FOR_RING = 'Waiting for Ring';

const clipsWaiting = ({ copying }: Situation): string | undefined =>
  copying === 0
    ? undefined
    : copying === 1
      ? '1 clip waiting.'
      : `${copying.toLocaleString('en-US')} clips waiting.`;

function problem(now: Situation): NextStep | undefined {
  const waiting = clipsWaiting(now);
  const say = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' ');

  if (now.ringSignedOut) {
    return {
      live: false,
      status: 'Ring signed out',
      headline: 'Link Ring again',
      detail: say(waiting, 'Open Everkeep from the Ring app.'),
    };
  }
  if (!now.planActive && now.planUnknown) {
    return {
      live: false,
      status: 'Unconfirmed',
      headline: 'Check your plan',
      detail: say(`Ring did not answer. ${DO_NOT_PAY_AGAIN}`, now.allEncrypted ? ENCRYPTED_BEFORE : undefined),
      action: { label: 'Check again', href: '/ring/linked?checked=1' },
    };
  }
  const noCamera = (detail: string): NextStep => ({
    live: false,
    status: 'No camera',
    headline: 'Check cameras',
    detail,
    action: { label: 'Review cameras', href: '/ring/linked' },
  });
  const encrypted = now.several ? THESE_ENCRYPTED : ALL_ENCRYPTED;
  if (!now.planActive && now.allEncrypted) return noCamera(encrypted);
  if (!now.planActive) {
    return {
      live: false,
      status: now.planEnded ? `Ended ${now.planEnded}` : 'No plan',
      headline: now.planEnded ? 'Restart plan' : 'Start your plan',
      detail: `${now.planEnded ? 'Ring My Apps' : 'Ring Appstore'} · ${PRICE}`,
      action: { label: now.planEnded ? 'How to restart' : 'How to start', href: '/ring/linked' },
    };
  }
  if (now.nothingToSave && (now.live || (now.driveStatus === 'none' && !waiting))) {
    // Only Ring can say that it shares none.
    if (now.noCameras && now.camerasUnsure) {
      return { live: false, status: WAITING_FOR_RING, headline: 'Checking cameras' };
    }
    return noCamera(
      now.noCameras ? 'No cameras shared from Ring.' : now.allEncrypted ? encrypted : 'No cameras ready to save.',
    );
  }
  if (now.live) {
    if (!now.allOffline) {
      return now.monthUsedUntil
        ? {
            live: false,
            status: MONTH_USED,
            headline: 'Doorbell presses still save',
            // With clips there is no headline, so this says it all.
            detail: `${now.kept > 0 ? 'Doorbell presses still save. ' : ''}Everything again ${now.monthUsedUntil}.`,
            action: { label: 'Add another place', href: '/ring/linked' },
          }
        : undefined;
    }
    return now.camerasUnsure
      ? { live: false, status: 'Offline', headline: WAITING_FOR_RING }
      : { live: false, status: 'Offline', headline: 'Cameras offline' };
  }
  if (now.driveStatus === 'needs_reconnect') {
    return {
      live: false,
      status: 'Drive signed out',
      headline: 'Reconnect Drive',
      detail: waiting ?? 'Reconnect to keep saving.',
      action: { label: 'Reconnect Drive', href: '/ring/linked' },
    };
  }
  if (now.driveFull) {
    return {
      live: false,
      status: 'Drive full',
      headline: 'Free up space',
      detail: waiting ?? 'Google Drive is out of space.',
      action: { label: 'Manage storage', href: GOOGLE_STORAGE },
    };
  }
  if (now.pcStopped) {
    return {
      live: false,
      status: `PC or NAS: ${now.pcStopped}`,
      headline: 'Check your PC or NAS',
      detail: waiting ?? 'New clips are not being saved.',
      action: { label: 'Check PC or NAS', href: '/ring/linked' },
    };
  }
  return {
    live: false,
    status: 'Setup',
    headline: now.choosePlace ? 'Where should we keep your clips?' : 'Connect Google Drive',
    detail: waiting ?? 'One step left to start saving.',
    action: { label: now.choosePlace ? 'Choose' : 'Connect Drive', href: '/ring/linked' },
  };
}

export function nextStep(now: Situation): NextStep {
  const wrong = problem(now);
  if (wrong) return now.kept > 0 ? { ...wrong, headline: undefined } : wrong;

  if (now.kept === 0 && now.noRecording) {
    return { live: false, status: WAITING_FOR_RING, headline: 'No recording from Ring', detail: RING_RECORDS };
  }
  const status = now.pcResting ? 'PC or NAS: Off' : now.copying > 0 ? 'Copying' : 'Saving';
  if (now.kept === 0) {
    if (now.pcResting) {
      return { live: true, status, headline: 'Turn on your PC or NAS', detail: clipsWaiting(now) };
    }
    return now.copying > 0
      ? { live: true, status, headline: 'First clip on its way' }
      : {
          live: true,
          status,
          headline: 'Ready for your first clip',
          detail: now.firstClip ?? 'Walk past a camera or press your doorbell.',
        };
  }
  const { last } = now;
  if (now.kept === 1 && last?.recent) {
    return {
      live: true,
      status,
      headline: 'First clip saved',
      detail: last.label,
      action: last.url ? { label: 'Watch clip', href: last.url } : undefined,
      first: true,
    };
  }
  return { live: true, status };
}
