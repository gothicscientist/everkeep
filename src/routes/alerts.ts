/**
 * Email alert preferences & one-click CAN-SPAM / RFC 8058 unsubscribe routes:
 * - GET  /settings/emails         (granular email notification toggles)
 * - POST /api/alerts/preferences  (save email notification toggles; HTML redirect or JSON)
 * - GET  /alerts/unsubscribe      (scanner-safe confirm form; never mutates on GET)
 * - POST /alerts/unsubscribe      (supports both browser confirm form & RFC 8058 One-Click POST)
 */
import express, { type Request, Router } from 'express';
import type { UnsubscribeCategory, UnsubscribeTokens } from '../alerts/unsubscribe.js';
import { escapeHtml } from '../html.js';
import type { Sessions } from '../session.js';
import type { AlertPreferences, Stores } from '../store/types.js';
import { send, SIGN_IN } from './account.js';

export interface AlertsRouterDeps {
  sessions: Sessions;
  stores: Stores;
  unsubscribe: UnsubscribeTokens;
  publicBaseUrl: string;
  now?: () => number;
}

const CATEGORY_LABELS: Record<UnsubscribeCategory, string> = {
  saving_stopped: 'Saving stopped alerts',
  camera_offline: 'Camera offline and recovery alerts',
  monthly_digest: 'Monthly backup summary emails',
  all: 'All Everkeep alert emails',
};

function patchForCategory(category: UnsubscribeCategory): Partial<AlertPreferences> {
  switch (category) {
    case 'saving_stopped':
      return { savingStopped: false };
    case 'camera_offline':
      return { cameraOffline: false };
    case 'monthly_digest':
      return { monthlyDigest: false };
    case 'all':
      return { savingStopped: false, cameraOffline: false, monthlyDigest: false };
  }
}

export function alertsRouter(deps: AlertsRouterDeps): Router {
  const { sessions, stores, unsubscribe, publicBaseUrl } = deps;
  const now = deps.now ?? Date.now;
  const router = Router();
  const form = express.urlencoded({ extended: false, limit: '4kb' });

  async function signedIn(req: Request) {
    const userId = sessions.read(req);
    return userId ? await stores.users.findById(userId) : undefined;
  }

  router.get('/settings/emails', async (req, res) => {
    const user = await signedIn(req);
    if (!user) {
      send(
        res,
        401,
        'Not signed in',
        SIGN_IN,
      );
      return;
    }
    const prefs = await stores.alerts.getPrefs(user.id);
    const savedBanner = req.query.saved === '1' ? '<p><strong>Email settings saved.</strong></p>' : '';
    res.set('Referrer-Policy', 'same-origin');
    send(
      res,
      200,
      'Email alerts',
      `<div class="panel">${savedBanner}
<p>Emails go to <strong>${escapeHtml(user.email)}</strong>.</p>
<form class="stack-sm" method="post" action="/api/alerts/preferences">
<p><label class="check"><input type="checkbox" name="savingStopped" value="yes"${prefs.savingStopped ? ' checked' : ''}> Saving stopped (immediate alert if Ring or Google Drive disconnects, or Drive fills up)</label></p>
<p><label class="check"><input type="checkbox" name="cameraOffline" value="yes"${prefs.cameraOffline ? ' checked' : ''}> Camera offline &amp; back online (sent only after 15 minutes offline)</label></p>
<p><label>Camera offline emails, at most <select name="offlineEvery"><option value="day"${prefs.offlineEvery === 'day' ? ' selected' : ''}>once a day</option><option value="week"${prefs.offlineEvery === 'week' ? ' selected' : ''}>once a week</option></select></label></p>
<p class="sub">With once a week, you may hear about an offline camera up to 7 days later. If it comes back before that email is sent, no email goes out. Saving stopped alerts always come right away.</p>
<p><label class="check"><input type="checkbox" name="monthlyDigest" value="yes"${prefs.monthlyDigest ? ' checked' : ''}> Monthly backup summary</label></p>
<button class="btn" type="submit"><span>Save email preferences</span></button>
</form>
<p><a href="/settings">Back to Settings</a></p>
</div>`,
      { nav: 'settings' },
    );
  });

  router.post('/api/alerts/preferences', form, async (req, res) => {
    const user = await signedIn(req);
    if (!user || req.get('origin') !== publicBaseUrl) {
      send(res, 403, 'Request refused', SIGN_IN);
      return;
    }
    const every = req.body?.offlineEvery;
    const patch: Partial<AlertPreferences> = {
      savingStopped: req.body?.savingStopped === 'yes' || req.body?.savingStopped === true,
      cameraOffline: req.body?.cameraOffline === 'yes' || req.body?.cameraOffline === true,
      monthlyDigest: req.body?.monthlyDigest === 'yes' || req.body?.monthlyDigest === true,
      // A page opened before this choice existed does not send it.
      ...((every === 'day' || every === 'week') && { offlineEvery: every }),
    };
    await stores.alerts.setPrefs(user.id, patch, now());
    if (req.get('accept')?.includes('application/json')) {
      res.status(200).json(await stores.alerts.getPrefs(user.id));
      return;
    }
    res.redirect(303, '/settings/emails?saved=1');
  });

  // Never mutate preferences on GET so email link scanners cannot unsubscribe users.
  router.get('/alerts/unsubscribe', (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const verified = unsubscribe.verify(token);
    if (!verified) {
      send(
        res,
        400,
        'Unsubscribe link expired',
        '<p>This link is no longer valid. Sign in to change your email settings.</p><p><a href="/auth/sign-in">Sign in</a></p>',
      );
      return;
    }
    res.set('Referrer-Policy', 'same-origin');
    send(
      res,
      200,
      'Stop these emails',
      `<p>Turn off <strong>${escapeHtml(CATEGORY_LABELS[verified.category])}</strong>?</p>
<form method="post" action="/alerts/unsubscribe">
<input type="hidden" name="token" value="${escapeHtml(token)}">
<button class="btn" type="submit"><span>Turn off</span></button>
</form>
<p><a href="/settings/emails">Manage all email preferences</a></p>`,
    );
  });

  router.post('/alerts/unsubscribe', form, async (req, res) => {
    // Support RFC 8058 one-click mail-client POST (token in query, List-Unsubscribe=One-Click in body)
    // as well as browser form submission (Origin check + token in body).
    const isOneClick = req.body?.['List-Unsubscribe'] === 'One-Click';
    if (!isOneClick && req.get('origin') !== publicBaseUrl) {
      send(res, 403, 'Request refused', '<p><a href="/settings/emails">Manage email settings</a></p>');
      return;
    }
    const token =
      typeof req.body?.token === 'string'
        ? req.body.token
        : typeof req.query.token === 'string'
          ? req.query.token
          : '';
    const verified = unsubscribe.verify(token);
    if (!verified) {
      send(
        res,
        400,
        'Unsubscribe link expired',
        '<p>This link is no longer valid.</p><p><a href="/auth/sign-in">Sign in</a></p>',
      );
      return;
    }
    await stores.alerts.setPrefs(verified.userId, patchForCategory(verified.category), now());
    if (isOneClick) {
      res.status(200).type('text/plain').send('Unsubscribed');
      return;
    }
    send(
      res,
      200,
      'Emails turned off',
      `<p><strong>${escapeHtml(CATEGORY_LABELS[verified.category])}</strong> have been turned off. You can turn them back on anytime in your settings.</p>
<p><a href="/settings/emails">Manage email preferences</a></p>`,
    );
  });

  return router;
}
