/**
 * The words about price and paying, so every page says the same.
 * Ring sells the plan and takes the payment. Everkeep only says where, and asks Ring again.
 */
export const PRICE = '$2.99 per camera, per month';

export const START_IN_RING =
  'Open the Ring app, find Everkeep in the Ring Appstore and choose your cameras.';

/** Shown to someone who is not signed in. */
export const NEW_HERE = `<p class="sub">New to Everkeep? ${START_IN_RING}</p>`;

/** What the money buys, in one line. Only what Everkeep does today. */
export const WHAT_YOU_GET =
  'Everkeep saves new motion and doorbell clips from the cameras in your plan to your own Google Drive. They stay yours, even if you cancel.';

/** The customer does these in another app, so each step stands alone. */
const START_STEPS = [
  'Open the Ring app.',
  'Find Everkeep in the Ring Appstore.',
  'Choose your cameras.',
];
const RESTART_STEPS = ['Open Ring My Apps in the Ring app.', 'Restart your Everkeep plan.'];

/** Ring does not say why a plan ended, so this names what could stop a restart. */
const FIX_FIRST =
  '<p class="sub">If a payment failed or your Ring subscription ended, fix that in the Ring app first.</p>';

/** What Ring said about the plan when this page asked. */
export type PlanAnswer = 'active' | 'none' | 'no_answer';

/**
 * How to start or restart, and a way to have Ring asked after paying.
 * `asked`: this page already shows what Ring said. `look`: gold for the one next thing to do.
 */
export function planSteps(ended: boolean, page: string, asked: boolean, look = 'gold'): string {
  return `${stepList(ended)}
${checkButton(page, asked, look)}`;
}

function stepList(ended: boolean): string {
  const steps = [...(ended ? RESTART_STEPS : START_STEPS), 'Come back here and check.'];
  return `<ol class="ring-steps" role="list">${steps.map((step) => `<li>${step}</li>`).join('')}</ol>${ended ? `\n${FIX_FIRST}` : ''}`;
}

export const checkButton = (page: string, asked: boolean, look: string) =>
  `<div class="act"><a class="btn ${look}" href="${page}?checked=1"><span>${asked ? 'Check again' : 'Check my plan'}</span></a></div>`;

/** Said while Ring is silent. It promises no saving: a plan is only one of the things that takes. */
export const DO_NOT_PAY_AGAIN = 'If you already paid, do not pay again.';

/** The steps that fit every one of these Ring accounts. None when they differ, or could save nothing. */
export function offerFor(
  accounts: { until?: number; encrypted: boolean }[],
): 'start' | 'restart' | undefined {
  if (accounts.every(({ encrypted }) => encrypted)) return undefined;
  if (accounts.every(({ until }) => until === undefined)) return 'start';
  return accounts.every(({ until }) => until !== undefined) ? 'restart' : undefined;
}

/** Ring is silent, so this is what it said before. A plan alone would not save these. */
export const ENCRYPTED_BEFORE =
  'When Ring last answered, video encryption was on for every camera. Everkeep cannot save encrypted cameras.';

/**
 * Ring did not answer, so the plan may well be paid. Asking again comes first. How to pay is
 * closed, for someone who knows that they have no plan.
 */
export function planUnknown(options: {
  page: string;
  /** The day the plan ended, as far as Ring told us. */
  ended?: string;
  /** Which steps to offer. None when no camera could be saved, or when accounts differ. */
  offer?: 'start' | 'restart';
  /** Video encryption was on for every camera. */
  encrypted: boolean;
  /** The panel has the page's one gold button. */
  first?: boolean;
}): string {
  const { page, ended, offer, encrypted, first = true } = options;
  return `${checkedNotice('no_answer')}
<p>${ended ? `Ring last showed a plan that ended ${ended}. ` : ''}${DO_NOT_PAY_AGAIN}</p>
${encrypted ? `<p>${ENCRYPTED_BEFORE}</p>\n` : ''}${checkButton(page, true, first ? 'gold' : 'soft')}${
    offer
      ? `\n<details><summary>${offer === 'restart' ? 'If you have not restarted your plan' : 'If you have no plan yet'}</summary><div class="stack-sm"><p>${PRICE}. Billed by Ring.</p>
${stepList(offer === 'restart')}</div></details>`
      : ''
  }`;
}

/** Instead of the steps, while every camera is encrypted. */
export function planLater(ended?: string): string {
  return `<p>${ended ? `Your plan ended ${ended}. ` : ''}A plan would not save anything now. Once a camera can be saved, this page shows how to ${ended ? 'restart' : 'start'}.</p>`;
}

/** Said to someone whose plan ended, before what to do: what they already have is safe. */
export function clipsStay(saved: number): string {
  if (saved === 0) return '';
  return saved === 1
    ? 'Your saved clip stays where it is.'
    : `Your ${saved.toLocaleString('en-US')} saved clips stay where they are.`;
}

/**
 * After a check: without words, an unchanged page looks like a broken button.
 * `saving`: nothing else is left to do, so new clips are saved from now on.
 */
export function checkedNotice(
  /** `mixed`: one Ring account has a plan and another does not. Each is listed with its own answer. */
  answer: PlanAnswer | 'mixed',
  saving = false,
  plans = 1,
): string {
  const words = {
    active: `${plans === 1 ? 'Your plan is' : 'Your plans are'} active.${saving ? ' New clips from cameras in your plan are saved from now on.' : ''}`,
    mixed: 'Checked just now. Each Ring account has its own plan.',
    none: 'Checked just now. Ring shows no active plan yet.',
    no_answer: 'Ring did not answer. Try again in a few minutes.',
  }[answer];
  return `<p class="notice${answer === 'active' || answer === 'mixed' ? '' : ' warn'}" role="status">${words}</p>`;
}
