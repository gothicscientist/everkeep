/**
 * Short shared labels for Ring-controlled camera states.
 */
import { escapeHtml } from '../html.js';
import { START_IN_RING } from './plan.js';

export const OFFLINE_MEANS = 'Offline cameras cannot send new clips.';

/** What Ring says about the camera itself, under its name. Nothing when Ring did not say. */
export const cameraOnline = (online: boolean | undefined) =>
  online === undefined
    ? ''
    : `<div class="cam-online${online ? '' : ' off'}"><span>${online ? 'Online' : 'Offline'}</span></div>`;

export const offlineLine = (anyOffline: boolean) =>
  anyOffline ? `<p class="sub">${OFFLINE_MEANS}</p>` : '';

/** Without one, Ring reports motion but keeps no video of it. */
export const RING_RECORDS = 'Cameras need a Ring Protect plan to record.';

export const WORKS_WITH = 'Works with unencrypted Ring cameras and doorbells.';

export const ALL_ENCRYPTED = 'Video encryption is on for all cameras.';

export const THESE_ENCRYPTED = 'Video encryption is on for these cameras.';

export function noCameras(page?: string): string {
  return `<p class="sub">No cameras shared from Ring.${page ? ` ${START_IN_RING}` : ''}</p>${
    page ? `\n<p><a href="${page}?checked=1">Check again</a></p>` : ''
  }`;
}

export const MISSING_CLIPS =
  'Check Motion Settings, Motion Zones and Smart Alerts in the Ring app.';

/** What is wrong, what it costs, and where to change it. Only Ring can change it. */
export function motionOffNotice(names: string[]): string {
  if (names.length === 0) return '';
  const list = new Intl.ListFormat('en-US').format(names);
  return `<aside class="slim-bar warn"><span class="slim-bar-text"><span class="slim-bar-dot" aria-hidden="true"></span><span class="offer-text"><span>Motion off: ${escapeHtml(list)}</span><span class="offer-why">No motion clips. Ring app → Device Settings → Motion Settings and Motion Zones.</span></span></span></aside>`;
}
