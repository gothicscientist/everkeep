/**
 * Shared pricing and Ring plan steps.
 * Ring handles billing; Everkeep keeps steps crisp and minimal.
 */
import { createHash } from 'node:crypto';

export const PRICE = '$2.99/camera/mo';

/** The plan as the Ring Appstore names it. */
export const PLAN_NAME = 'Automatic backup';

/** Target the right account's Ring instructions without putting its id in the URL. */
export const addCamerasAnchor = (accountId: string) =>
  'add-' + createHash('sha256').update(accountId).digest('base64url').slice(0, 16);

/** The price on a line of its own, where the customer is about to pay it. */
export const PRICE_LINE = `<p class="price"><strong>${PRICE}</strong> <span class="sub">Billed by Ring</span></p>`;

export const START_IN_RING = 'Open Ring Appstore, find Everkeep, and pick your cameras.';

export const NEW_HERE = `<p class="sub">New here? ${START_IN_RING}</p>`;

export const WHAT_YOU_GET = 'Automatic MP4 backup to your Google Drive.';

/** What cameras outside the plan recorded and Everkeep did not save. */
export const clipsNotSaved = (count: number) =>
  `${count.toLocaleString('en-US')} ${count === 1 ? 'clip' : 'clips'} not saved`;

const START_STEPS = [
  'Open the Ring app',
  'Find Everkeep in the Ring Appstore',
  'Choose your cameras',
];
const RESTART_STEPS = ['Open Ring My Apps', 'Restart Everkeep'];
/** Ring ends app plans together with its own, and does not tell us which of the two was cancelled. */
const RING_PLAN_ENDED = 'Ring subscription cancelled too? Reactivate it first in the Ring app.';
const ADD_STEPS = ['Open the Ring app', 'Go to My Apps, then Everkeep', 'Add the cameras you want'];

export type PlanAnswer = 'active' | 'none' | 'no_answer';

export function planSteps(ended: boolean, page: string, asked: boolean, look = 'gold'): string {
  return `${stepList(ended)}
${ended ? `<p class="sub">${RING_PLAN_ENDED}</p>\n` : ''}${checkButton(page, asked, look)}`;
}

/** Where every offer of another camera leads. Ring describes no link to My Apps, so this says the way. */
export const addCameras = (accountId: string) =>
  `<div class="add-cameras"><h3 id="${addCamerasAnchor(accountId)}">Add cameras in Ring My Apps</h3>
${numbered(ADD_STEPS)}
<p class="sub">${PRICE} · Billed by Ring</p></div>`;

const stepList = (ended: boolean) =>
  numbered([...(ended ? RESTART_STEPS : START_STEPS), 'Come back and check']);

function numbered(steps: string[]): string {
  return `<ol class="ring-steps" role="list">${steps.map((step) => `<li>${step}</li>`).join('')}</ol>`;
}

export const checkButton = (page: string, asked: boolean, look: string) =>
  `<div class="act"><a class="btn ${look}" href="${page}?checked=1"><span>${asked ? 'Check again' : 'Check my plan'}</span></a></div>`;

export const DO_NOT_PAY_AGAIN = 'Already paid? Do not pay again.';

export function offerFor(
  accounts: { until?: number; encrypted: boolean }[],
): 'start' | 'restart' | undefined {
  if (accounts.every(({ encrypted }) => encrypted)) return undefined;
  if (accounts.every(({ until }) => until === undefined)) return 'start';
  return accounts.every(({ until }) => until !== undefined) ? 'restart' : undefined;
}

export const ENCRYPTED_BEFORE = 'All cameras had encryption on.';

export function planUnknown(options: {
  page: string;
  ended?: string;
  offer?: 'start' | 'restart';
  encrypted: boolean;
  first?: boolean;
}): string {
  const { page, ended, offer, encrypted, first = true } = options;
  return `${checkedNotice('no_answer')}
<p class="sub">${ended ? `Ended ${ended}. ` : ''}${DO_NOT_PAY_AGAIN}${encrypted ? ` ${ENCRYPTED_BEFORE}` : ''}</p>
${checkButton(page, true, first ? 'gold' : 'soft')}${
    offer
      ? `\n<details class="quiet-disclosure"><summary>${offer === 'restart' ? 'Need to restart?' : 'Need a plan?'}</summary><div class="quiet-disclosure-body"><p class="sub">${PRICE} · Billed by Ring</p>
${stepList(offer === 'restart')}</div></details>`
      : ''
  }`;
}

export function planLater(ended?: string): string {
  return `<p class="sub">${ended ? `Ended ${ended}. ` : ''}Turn off video encryption in Ring to start saving.</p>`;
}

export interface SavedPlaces {
  drive: boolean;
  pc: boolean;
  /** We hold them, so after the plan they do not stay for good. */
  cloud?: boolean;
}

/** Where saved clips are. Someone who saves only to a computer has nothing in Drive. */
export const placeWords = ({ drive, pc }: SavedPlaces): string =>
  !pc ? 'in Drive' : drive ? 'in your Drive, PC or NAS' : 'on your PC or NAS';

/** What happens to saved clips once the plan is over. */
export const afterPlan = (places: SavedPlaces, count?: number): string => {
  const own = places.drive || places.pc;
  const cloud =
    'Clips in Everkeep cloud can be downloaded for a limited time after the plan ends. We email you the date they are deleted.';
  if (places.cloud && !own) return cloud;
  const words =
    count === undefined
      ? `Saved clips stay ${placeWords(places)}.`
      : count === 1
        ? `Your saved clip stays ${placeWords(places)}.`
        : `Your ${count.toLocaleString('en-US')} saved clips stay ${placeWords(places)}.`;
  // The number counts every clip, so it is not said of two places that differ.
  return places.cloud ? `Clips stay ${placeWords(places)}. ${cloud}` : words;
};

export function clipsStay(saved: number, places: SavedPlaces): string {
  return saved === 0 ? '' : afterPlan(places, saved);
}

export function checkedNotice(
  answer: PlanAnswer | 'mixed',
  saving = false,
  plans = 1,
): string {
  const words = {
    active: `${plans === 1 ? 'Plan' : 'Plans'} active.${saving ? ' Saving new clips.' : ''}`,
    mixed: 'Checked. Each Ring account has its own plan.',
    none: 'No active plan found yet.',
    no_answer: 'Ring did not answer. Try again shortly.',
  }[answer];
  return `<p class="notice${answer === 'active' || answer === 'mixed' ? '' : ' warn'}" role="status">${words}</p>`;
}
