/**
 * Everkeep cloud, the third place for clips, as the pages see it.
 * Without a `CloudPlace` the pages do not name it anywhere.
 */
import { escapeHtml } from '../html.js';
import type { ClipRecord } from '../store/types.js';

export interface CloudStatus {
  /** The customer tapped to use it, and did not stop since. */
  chosen: boolean;
  /** Some of this account's clips are there now, also after the customer stopped. */
  hasClips: boolean;
  /** New video since this month started. */
  monthBytes: number;
  /** For all paid cameras of this Ring account together. */
  monthLimitBytes: number;
  /**
   * "high": time to tell the owner. "used": doorbell presses still save, and other clips
   * when the owner asks for them. Nothing saved is ever deleted because of it.
   */
  month: 'ok' | 'high' | 'used';
  /** When the next month starts. */
  monthEnds: number;
  /** Only after the plan ended, while clips are left: they can be downloaded until then. */
  downloadUntil?: number;
}

export interface CloudPlace {
  /** What customers are told before they choose. */
  limits: { gbPerCamera: number; downloadDays: number };
  /** The page or file that hands out every clip in the cloud. */
  downloadPath: string;
  status(accountId: string): Promise<CloudStatus>;
  /** New clips go there from now on. Only ever called for a tap of the customer. */
  start(accountId: string): Promise<void>;
  /** New clips do not go there any more. What is saved stays while the plan runs. */
  stop(accountId: string): Promise<void>;
  /** Saves one clip that the monthly space left out. False when Ring has it no longer. */
  save(clip: ClipRecord): Promise<boolean>;
}

export const CLOUD = 'Everkeep cloud';

/** How long it keeps clips, as the end of "Keep clips for". */
export const PLAN_LONG = 'as long as your plan';

export const MONTH_USED = 'Monthly space used';

/** The clip was left out because the month's space was used. It can still be saved by hand. */
export const leftOut = ({ status, reason }: Pick<ClipRecord, 'status' | 'reason'>): boolean =>
  // The backup worker gets this reason together with the cloud itself (T034).
  status === 'not_saved' && (reason as string | undefined) === 'month_used';

/** New clips are saved there. */
export const inCloud = (cloud: CloudStatus | undefined): boolean =>
  cloud?.chosen === true && cloud.downloadUntil === undefined;

/** Such as "12.4 of 40 GB this month". */
export function spaceUsed({ monthBytes, monthLimitBytes }: CloudStatus): string {
  const gb = (bytes: number) => {
    const value = bytes / 1e9;
    // A few clips are not "0 GB".
    return value > 0 && value < 0.1 ? 'under 0.1' : String(Number(value.toFixed(value < 100 ? 1 : 0)));
  };
  return `${gb(monthBytes)} of ${gb(monthLimitBytes)} GB this month`;
}

/** Rounded down, so it is not 100% while something is left. */
const percentOf = ({ monthBytes, monthLimitBytes }: CloudStatus) =>
  monthLimitBytes > 0 ? Math.min(100, Math.floor((monthBytes / monthLimitBytes) * 100)) : 0;

/** "80% of this month used". `what` names it where the page has no title for it. */
export const percentUsed = (cloud: CloudStatus, what = '') =>
  `${percentOf(cloud)}% of this month${what} used`;

/** The page forbids inline styles, so the width is a class. The words beside it say the same. */
function spaceBar(cloud: CloudStatus): string {
  const width = cloud.monthBytes > 0 ? `w-${Math.max(6, percentOf(cloud))}` : 'none';
  return `<div class="space ${cloud.month}" aria-hidden="true"><i class="${width}"></i></div>`;
}

const hidden = (accountId: string) =>
  `<input type="hidden" name="accountId" value="${escapeHtml(accountId)}">`;

/** The cloud of one Ring account that uses it, or did until its plan ended. */
export function cloudPanel(
  place: CloudPlace,
  accountId: string,
  cloud: CloudStatus,
  label: string,
  /** A date in the customer's time zone. */
  day: (time: number) => string,
): string {
  const head = (chip: string, warn = false) =>
    `<div class="spread"><h2>${CLOUD}</h2><span class="chip${warn ? ' warn' : ''}">${chip}</span></div>${label}`;
  if (cloud.downloadUntil !== undefined) {
    return `${head('Plan ended', true)}<p class="sub"><strong class="whole">Download your clips by ${day(cloud.downloadUntil)}.</strong> <span class="whole">Then they are deleted.</span></p>
<div class="act"><a class="btn soft" href="${escapeHtml(place.downloadPath)}"><span>Download clips</span></a></div>`;
  }
  // Two taps, because it stops the backup.
  const stop = `<details class="quiet-disclosure">
<summary>Stop using ${CLOUD}</summary>
<form class="quiet-disclosure-body" method="post" action="/api/cloud/stop">
${hidden(accountId)}
<p class="sub">New clips stop saving here. Saved clips stay ${PLAN_LONG}. Ring billing continues.</p>
<div><button class="btn danger sm" type="submit"><span>Stop</span></button></div>
</form>
</details>`;
  const used = cloud.month === 'used';
  const again = `<span class="whole">Starts again ${day(cloud.monthEnds)}.</span>`;
  const words = {
    ok: spaceUsed(cloud),
    high: `${percentUsed(cloud)}. ${again}`,
    used: `Doorbell presses still save. Save others by hand in Clips. ${again}`,
  }[cloud.month];
  return `${head(used ? 'Limit reached' : 'On', used)}
<div class="space-line">${spaceBar(cloud)}<p class="sub">${used ? `<strong>${MONTH_USED}.</strong> ` : ''}${words}</p></div>${stop}`;
}

export interface PlaceChoice {
  accountId: string;
  /** The time zone field, for the form posts that start saving. */
  zone: string;
  cloud?: CloudPlace['limits'];
  drive: boolean;
  /** What stands behind "Set up": the program and its code. */
  computer?: string;
  /** The first one gets the page's one gold button. Nothing is chosen before a tap. */
  lead: boolean;
}

/** One row for each place that is not used yet. All look the same, and each says what it takes. */
export function placeRows({ accountId, zone, cloud, drive, computer, lead }: PlaceChoice): string {
  const row = (name: string, words: string) =>
    `<div class="grow"><strong>${name}</strong><div class="sub">${words}</div></div>`;
  const form = (action: string, name: string, words: string, look: string, verb: string) =>
    `<li><form class="place" method="post" action="${action}">
${hidden(accountId)}
${zone}
${row(name, words)}
<button class="btn ${look} sm" type="submit"><span>${verb}<span class="sr-only"> ${name}</span></span></button>
</form></li>`;
  return `<ul class="rows bare places">${[
    cloud
      ? form(
          '/api/cloud/start',
          CLOUD,
          `<span class="whole">Kept while your plan runs.</span> <span class="whole">${cloud.gbPerCamera} GB a month per camera.</span>`,
          lead ? 'gold' : 'soft',
          'Choose',
        )
      : '',
    drive
      ? form('/api/drive/connect', 'Your Google Drive', 'Uses your Google storage.', 'soft', 'Choose')
      : '',
    computer
      ? `<li><details><summary class="place">${row('Your computer or NAS', 'Needs our small program.')}<span class="btn soft sm"><span>Choose</span></span></summary>
<div class="place-setup">${computer}</div></details></li>`
      : '',
  ].join('')}</ul>`;
}
