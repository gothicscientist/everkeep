/**
 * Short shared labels for Ring-controlled camera states.
 */
import { escapeHtml } from '../html.js';
import { START_IN_RING } from './plan.js';

export const OFFLINE_MEANS = 'Offline cameras cannot send new clips.';

export const ALL_ENCRYPTED = 'Video encryption is on for all cameras.';

export const THESE_ENCRYPTED = 'Video encryption is on for these cameras.';

export function noCameras(page?: string): string {
  return `<p class="sub">No cameras shared from Ring.${page ? ` ${START_IN_RING}` : ''}</p>${
    page ? `\n<p><a href="${page}?checked=1">Check again</a></p>` : ''
  }`;
}

export const MISSING_CLIPS =
  'Check Motion Settings and Smart Alerts in the Ring app.';

export function motionOffNotice(names: string[]): string {
  if (names.length === 0) return '';
  const list = new Intl.ListFormat('en-US').format(names);
  return `<aside class="slim-bar warn"><span class="slim-bar-text"><span class="slim-bar-dot" aria-hidden="true"></span><span>Motion off: ${escapeHtml(list)}</span></span></aside>`;
}
