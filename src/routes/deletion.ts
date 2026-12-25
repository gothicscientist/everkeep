/**
 * "Delete my account". It erases what Everkeep holds. It cannot stop Ring's
 * charge or unlink the app at Ring (Ring refuses both to apps linked from its
 * store), so every page says so and names where the customer does that.
 */
import express, { type Request, Router } from 'express';
import type { DriveDestination } from '../drive/destination.js';
import type { Logger } from '../log.js';
import type { RingConnections } from '../ring/connections.js';
import type { Sessions } from '../session.js';
import type { Stores } from '../store/types.js';
import { CANCEL_STEPS, send } from './account.js';

export interface DeletionRouterDeps {
  sessions: Sessions;
  stores: Stores;
  connections: RingConnections;
  logger: Logger;
  publicBaseUrl: string;
  /** Absent until Google credentials are configured. */
  drive?: DriveDestination;
  /** True only when PC/NAS companion is enabled. */
  pc?: boolean;
}

const BILLING = `<p><strong>Deleting your account does not stop Ring from charging you.</strong> ${CANCEL_STEPS}</p>`;
const KEEP = '<p><a href="/ring/linked">Keep my account</a></p>';

export function deletionRouter(deps: DeletionRouterDeps): Router {
  const { sessions, stores, connections, logger, publicBaseUrl, drive } = deps;
  const router = Router();
  const form = express.urlencoded({ extended: false, limit: '4kb' });

  async function signedIn(req: Request) {
    const userId = sessions.read(req);
    return userId ? await stores.users.findById(userId) : undefined;
  }

  router.get('/account/delete', async (req, res) => {
    const user = await signedIn(req);
    if (!user) {
      send(res, 401, 'Not signed in', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    let driveActive = false;
    for (const { accountId } of await stores.connections.listByUser(user.id)) {
      driveActive ||= (await drive?.status(accountId)) === 'active';
    }
    // With "no-referrer" browsers send "Origin: null" on form posts.
    res.set('Referrer-Policy', 'same-origin');
    send(
      res,
      200,
      'Delete your account',
      `<div class="notice warn">${BILLING}</div>
<section class="panel">
<p>We erase your account and clip history, and end our access to Ring and Google Drive. This cannot be undone.</p>
<p>Clips already saved to ${deps.pc ? 'your Google Drive, PC or NAS' : 'your Google Drive'} stay there.</p>
<form class="stack-sm" method="post" action="/api/account/delete">
${
  driveActive
    ? '<label class="check"><input type="checkbox" name="trashDrive" value="yes"><span>Also move the Everkeep folder in my Google Drive to the trash, with everything in it</span></label>'
    : ''
}
<label class="check"><input type="checkbox" name="confirm" value="yes" required><span>Delete my Everkeep account</span></label>
<div class="row"><button class="btn danger" type="submit"><span>Delete my account</span></button> ${KEEP}</div>
</form>
</section>`,
      { nav: 'settings' },
    );
  });

  router.post('/api/account/delete', form, async (req, res) => {
    const userId = sessions.read(req, true); // Permit only an idempotent retry after erasure.
    // The origin check stops another site from posting this form for the customer.
    if (!userId || req.get('origin') !== publicBaseUrl) {
      send(res, 403, 'Request refused', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    if (req.body?.confirm !== 'yes') {
      send(res, 400, 'Nothing was deleted', `<p>Tick the box to confirm.</p>${KEEP}`);
      return;
    }

    // First, because afterwards we have no access. Google being down must not
    // keep anyone from deleting their account, so a failure is only reported.
    let folderLeft = false;
    if (drive && req.body?.trashDrive === 'yes') {
      for (const { accountId } of await stores.connections.listByUser(userId)) {
        if ((await drive.status(accountId)) === 'none') continue;
        try {
          await drive.trashFolder(accountId);
        } catch (error) {
          // Gone means that a second click got here first, and did this too.
          folderLeft ||= (await stores.connections.get(accountId)) !== undefined;
          logger.error('drive folder not trashed', {
            error: error instanceof Error ? error.name : 'unknown',
          });
        }
      }
    }
    // All of it or nothing. A second click finds nothing and ends on the same page.
    if (sessions.read(req, true) !== userId) {
      send(res, 403, 'Login changed', '<p>Open Everkeep again.</p>');
      return;
    }
    await connections.removeCustomer(userId);
    sessions.end(res);
    res.redirect(303, `/account/deleted${folderLeft ? '?folder=left' : ''}`);
  });

  router.get('/account/deleted', async (req, res) => {
    if (await signedIn(req)) {
      res.redirect(303, '/ring/linked');
      return;
    }
    send(
      res,
      200,
      'Your Everkeep account is deleted',
      `${BILLING}
<p>To stop Ring sharing your cameras with Everkeep, remove Everkeep in Ring My Apps too.</p>${
        req.query.folder === 'left'
          ? '<p>We could not move an Everkeep folder in your Google Drive to the trash. You can delete it there yourself.</p>'
          : ''
      }`,
    );
  });

  return router;
}
