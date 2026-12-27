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

export const whatYouGet = (cloud: boolean) =>
  cloud
    ? 'Every new clip saved where you choose.'
    : 'Automatic MP4 backup to your Google Drive.';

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
  /** Some are in Everkeep cloud, which keeps them for a while after the plan. */
  cloud?: {
    days: number;
    /** The last day to download, once the plan ended. */
    until?: number;
  };
}

/** Where saved clips are. Someone who saves only to a computer has nothing in Drive. */
const placeWords = ({ drive, pc }: SavedPlaces): string =>
  !pc ? 'in Drive' : drive ? 'in your Drive, PC or NAS' : 'on your PC or NAS';

/** What a customer who cancels has to know about the clips saved so far. */
export function clipsAfterPlan(places: SavedPlaces): string {
  if (!places.cloud) return `Saved clips stay ${placeWords(places)}.`;
  const days = `${places.cloud.days} days to download`;
  return places.drive || places.pc
    ? `Saved clips stay ${placeWords(places)}. In Everkeep cloud, you have ${days}.`
    : `Then you have ${days} your clips.`;
}

/** `day` writes a date in the customer's time zone. */
export function clipsStay(
  saved: number,
  places: SavedPlaces,
  day: (time: number) => string,
): string {
  if (saved === 0) return '';
  if (places.cloud) {
    const { until } = places.cloud;
    const by = until === undefined ? '' : `Download your Everkeep cloud clips by ${day(until)}.`;
    return places.drive || places.pc ? `Clips ${placeWords(places)} stay. ${by}`.trim() : by;
  }
  return saved === 1
    ? `Your saved clip stays ${placeWords(places)}.`
    : `Your ${saved.toLocaleString('en-US')} saved clips stay ${placeWords(places)}.`;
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
