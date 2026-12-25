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
      `${BILLING}
<p>We erase your account and clip history, and end our access to Ring and Google Drive. This cannot be undone.</p>
<p>Clips already saved to your Google Drive, PC or NAS stay there.</p>
<form method="post" action="/api/account/delete">
${
  driveActive
    ? '<p><label><input type="checkbox" name="trashDrive" value="yes"> Also move the Everkeep folder in my Google Drive to the trash, with everything in it</label></p>'
    : ''
}
<p><label><input type="checkbox" name="confirm" value="yes" required> Delete my Everkeep account</label></p>
<button type="submit">Delete my account</button>
</form>${KEEP}`,
    );
  });

  router.post('/api/account/delete', form, async (req, res) => {
    const userId = sessions.read(req);
    // The origin check stops another site from posting this form for the customer.
    if (!userId || req.get('origin') !== publicBaseUrl) {
      send(res, 403, 'Request refused', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    if (req.body?.confirm !== 'yes') {
      send(res, 400, 'Nothing was deleted', `<p>Tick the box to confirm.</p>${KEEP}`);
      return;
    }

    // A second click finds nothing left to do and ends on the same page. The loop
    // also catches a Ring account that finishes linking meanwhile.
    for (;;) {
      const [connection] = await stores.connections.listByUser(userId);
      if (!connection) break;
      const { accountId } = connection;
      if (
        drive &&
        req.body?.trashDrive === 'yes' &&
        (await drive.status(accountId)) === 'active'
      ) {
        try {
          // First, because afterwards we no longer have access.
          await drive.trashFolder(accountId);
        } catch (error) {
          // Removed by a second click: that request does the rest.
          if (!(await stores.connections.get(accountId))) continue;
          logger.error('drive folder not trashed', {
            accountId,
            error: error instanceof Error ? error.name : 'unknown',
          });
          send(
            res,
            502,
            'Your account is not deleted yet',
            `<p>Google Drive did not answer. Try again, or leave the Google Drive box unticked and remove the Everkeep folder yourself.</p>
<p><a href="/account/delete">Try again</a></p>`,
          );
          return;
        }
      }
      await connections.remove(accountId, 'customer');
    }
    await stores.users.delete(userId);
    sessions.end(res);
    res.redirect(303, '/account/deleted');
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
<p>To stop Ring sharing your cameras with Everkeep, remove Everkeep in Ring My Apps too.</p>`,
    );
  });

  return router;
}
