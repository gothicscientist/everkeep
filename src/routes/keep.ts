/**
 * The "Keep clips" setting. A longer time counts at once. A shorter one takes files away, so
 * the customer first sees how many clips go, and nothing is stored before they say yes.
 */
import express, { type Request, Router } from 'express';
import type { Keep } from '../backup/keep.js';
import { escapeHtml } from '../html.js';
import type { Logger } from '../log.js';
import type { Sessions } from '../session.js';
import { KEEP_MONTHS, type KeepMonths, type Stores } from '../store/types.js';
import { send, SIGN_IN } from './account.js';
import { inWords, KEEP_WORDS } from './archive.js';

export interface KeepRouterDeps {
  sessions: Sessions;
  stores: Stores;
  logger: Logger;
  publicBaseUrl: string;
  keep: Pick<Keep, 'count' | 'chosen'>;
  drive: boolean;
  pc: boolean;
}

const BACK = '<p><a href="/settings">Back to Settings</a></p>';
const FOREVER = 'forever';

export const keepWords = (months: KeepMonths | undefined): string =>
  months ? KEEP_WORDS[months] : 'Forever';

/**
 * The choices, for the Settings page. `longest` is how long the only place in use keeps clips,
 * where "Forever" would not be true.
 */
export function keepSelect(saved: KeepMonths | undefined, longest?: string): string {
  const options = [undefined, ...KEEP_MONTHS]
    .map(
      (months) =>
        `<option value="${months ?? FOREVER}"${months === saved ? ' selected' : ''}>${months ? keepWords(months) : (longest ?? keepWords(months))}</option>`,
    )
    .join('');
  return `<label>Keep clips for <select name="months">${options}</select></label>`;
}

/** Undefined for anything that is not one of the choices. */
function parseMonths(value: unknown): KeepMonths | typeof FOREVER | undefined {
  return value === FOREVER ? FOREVER : KEEP_MONTHS.find((months) => String(months) === value);
}

const lasts = (months: KeepMonths | undefined) => months ?? Number.POSITIVE_INFINITY;

export function keepRouter(deps: KeepRouterDeps): Router {
  const { sessions, stores, keep } = deps;
  const router = Router();
  const form = express.urlencoded({ extended: false, limit: '4kb' });

  async function signedIn(req: Request) {
    const userId = sessions.read(req);
    return userId ? await stores.users.findById(userId) : undefined;
  }

  const accountsOf = async (userId: string) =>
    (await stores.connections.listByUser(userId)).map(({ accountId }) => accountId);

  router.get('/settings/keep', async (req, res) => {
    const user = await signedIn(req);
    if (!user) return send(res, 401, 'Not signed in', SIGN_IN, { standalone: true });
    const months = parseMonths(req.query.months);
    if (!months || months === FOREVER || lasts(months) >= lasts(user.keepMonths)) {
      return res.redirect(303, '/settings');
    }
    const accountIds = await accountsOf(user.id);
    const computers = deps.pc
      ? (await Promise.all(accountIds.map((id) => stores.companions.listByAccount(id)))).flat()
      : [];
    const outdated = computers.filter(({ canRemove }) => !canRemove);
    const inDrive =
      deps.drive &&
      (await Promise.all(accountIds.map((id) => stores.drive.get(id)))).some(Boolean);
    const inCloud = (
      await Promise.all(accountIds.map((id) => stores.cloud.holdsFiles(id)))
    ).some(Boolean);
    const ways = [
      ...(inDrive ? ['go to the trash in Google Drive'] : []),
      ...(inCloud ? ['are deleted from Everkeep cloud'] : []),
      ...(computers.length > outdated.length ? ['are deleted from your PC or NAS'] : []),
    ];
    const count = await keep.count(user, accountIds, months);
    const clips = `${count.toLocaleString('en-US')} older ${count === 1 ? 'clip' : 'clips'}`;
    const names = outdated.map(({ name }) => escapeHtml(name)).join(', ');
    // With "no-referrer" browsers send "Origin: null" on form posts.
    res.set('Referrer-Policy', 'same-origin');
    send(
      res,
      200,
      count > 0 ? `Remove ${clips}?` : `Keep clips for ${KEEP_WORDS[months]}?`,
      `<section class="panel stack-sm">
<p>Clips older than ${KEEP_WORDS[months]} ${inWords(ways) || 'are removed'}. Clips in an incident stay.</p>
${names ? `<p class="sub">Clips on ${names} stay until you update Everkeep there.</p>` : ''}
<form class="row" method="post" action="/api/settings/keep">
<input type="hidden" name="months" value="${months}">
<button class="btn danger" type="submit" name="confirm" value="yes"><span>${count > 0 ? `Remove ${count === 1 ? 'clip' : 'clips'}` : `Keep for ${KEEP_WORDS[months]}`}</span></button>
<a class="btn soft" href="/settings"><span>Cancel</span></a>
</form>
</section>`,
      { nav: 'settings' },
    );
  });

  router.post('/api/settings/keep', form, async (req, res) => {
    const user = await signedIn(req);
    if (!user || req.get('origin') !== deps.publicBaseUrl) {
      return send(res, 403, 'Request refused', SIGN_IN);
    }
    const chosen = parseMonths(req.body?.months);
    if (!chosen) return send(res, 400, 'Invalid choice', BACK);
    const months = chosen === FOREVER ? undefined : chosen;
    if (lasts(months) < lasts(user.keepMonths) && req.body?.confirm !== 'yes') {
      return res.redirect(303, `/settings/keep?months=${months}`);
    }
    await stores.users.setKeepMonths(user.id, months);
    keep.chosen(await accountsOf(user.id));
    deps.logger.info('keep clips chosen', { months: months ?? 0 });
    res.redirect(303, '/settings?keep=1');
  });

  return router;
}
