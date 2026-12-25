/**
 * The words about what only the Ring app can change, so every page says the same.
 * Everkeep can read some of these settings but never change them.
 */
import { escapeHtml } from '../html.js';
import { START_IN_RING } from './plan.js';

/** Also true for a camera that is encrypted or not paid for: it promises no saving later. */
export const OFFLINE_MEANS =
  'An offline camera sends no live video or motion events, so Everkeep gets no new clips from it. Check its power and Wi-Fi.';

/** Said before anything about paying. It takes no side: keeping encryption on is fine. */
export const ALL_ENCRYPTED =
  'Everkeep cannot save any of your cameras while video encryption is on.';

/** The same, for one of several Ring accounts. */
export const THESE_ENCRYPTED =
  'Everkeep cannot save these cameras while video encryption is on.';

/**
 * Ring shared no camera: why, and how to connect one. `page` is where "Check again" leads.
 * Leave it out where the page already says how to start the plan: those are the same steps.
 */
export function noCameras(page?: string): string {
  return `<p>Ring shared no cameras with Everkeep.${page ? ` ${START_IN_RING} Then come back here.` : ''}</p>
<p>Ring does not share cameras with end-to-end encryption. To use one, turn that off for the camera in the Ring app first.</p>${
    page ? `\n<p><a href="${page}?checked=1">Check again</a></p>` : ''
  }`;
}

/** Ring does not say whether Smart Alerts filter events, so this cannot be a warning. */
export const MISSING_CLIPS =
  "Everkeep saves only what Ring reports. In the Ring app, open the camera's Device Settings and " +
  'check that motion detection is on, Smart Alerts are not filtering clips out, and Motion Zones cover the area.';

/**
 * What is wrong, why it matters, where to fix it. Empty when no camera has it. Ring still reports
 * button presses, but does not tell us which camera is a doorbell. `canSave`: there is a place for them.
 */
export function motionOffNotice(names: string[], canSave: boolean): string {
  if (names.length === 0) return '';
  const list = new Intl.ListFormat('en-US').format(names);
  const [camera, settings] =
    names.length === 1
      ? ['this camera', "the camera's Device Settings"]
      : ['these cameras', "each camera's Device Settings"];
  return `<aside class="notice warn"><strong>Motion detection is off: ${escapeHtml(list)}</strong><p>Ring reports no motion from ${camera}, so Everkeep has no motion clips to save.${canSave ? ' Doorbell button presses can still be saved.' : ''} To turn motion detection back on, open the Ring app, go to ${settings}, then Motion Settings.</p></aside>`;
}
