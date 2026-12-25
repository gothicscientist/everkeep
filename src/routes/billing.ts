import { Router } from 'express';
import type { StripeBillingAdapter } from '../billing/stripe.js';
import type { Sessions } from '../session.js';
import type { Stores } from '../store/types.js';

export interface BillingRouterDeps {
  billing: StripeBillingAdapter;
  sessions: Sessions;
  stores: Stores;
  publicBaseUrl: string;
}

/**
 * Starts Stripe checkout. No page links here yet. When one does, its
 * Content-Security-Policy must allow checkout.stripe.com in form-action.
 */
export function billingRouter(deps: BillingRouterDeps): Router {
  const router = Router();

  router.post('/api/billing/checkout', async (req, res) => {
    if (req.get('origin') !== deps.publicBaseUrl) {
      res.status(403).json({ error: 'forbidden' });
      return;
    }
    const userId = deps.sessions.read(req);
    const user = userId ? await deps.stores.users.findById(userId) : undefined;
    const [connection] = user ? await deps.stores.connections.listByUser(user.id) : [];
    if (!user || !connection) {
      res.status(401).json({ error: 'not_signed_in' });
      return;
    }
    res.redirect(303, await deps.billing.checkoutUrl(user, connection.accountId));
  });

  return router;
}
