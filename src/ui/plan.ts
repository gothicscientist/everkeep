/**
 * The words about price and paying, so every page says the same.
 * Ring sells the plan and takes the payment. Everkeep only says where, and asks Ring again.
 */
export const PRICE = '$2.99 per camera, per month';

export const START_IN_RING =
  'Open the Ring app, find Everkeep in the Ring Appstore and choose your cameras.';

/** Shown to someone who is not signed in. */
export const NEW_HERE = `<p class="sub">New to Everkeep? ${START_IN_RING}</p>`;

const RESTART_IN_RING = 'Open Ring My Apps in the Ring app and restart your Everkeep plan.';

/** What Ring said about the plan when this page asked. */
export type PlanAnswer = 'active' | 'none' | 'no_answer';

/** How to start or restart, and a way to have Ring asked again after paying. */
export function planSteps(ended: boolean, page: string): string {
  return `<p>${ended ? RESTART_IN_RING : START_IN_RING} Then come back here.</p>${
    ended ? '\n<p class="sub">If your Ring subscription ended too, restart that one first.</p>' : ''
  }
<div class="act"><a class="btn gold" href="${page}?checked=1"><span>Check again</span></a></div>`;
}

/** After "Check again": without words, an unchanged page looks like a broken button. */
export function checkedNotice(answer: PlanAnswer): string {
  const words = {
    active: 'Your plan is active.',
    none: 'Checked just now. Ring shows no active plan yet.',
    no_answer: 'Ring did not answer. Try again in a few minutes.',
  }[answer];
  return `<p class="notice${answer === 'active' ? '' : ' warn'}" role="status">${words}</p>`;
}
