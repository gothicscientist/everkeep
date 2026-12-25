/** Wires the services together. Tests pass their own stores and fakes. */
import { createApp } from './app.js';
import { type BillingAdapter, withTestAccounts } from './billing/adapter.js';
import { createRingBilling } from './billing/ring.js';
import { createStripeBilling } from './billing/stripe.js';
import { createStripeGateway, type StripeGateway } from './billing/stripeGateway.js';
import type { BillingConfig, Config, RingConfig } from './config.js';
import { createTokenCipher } from './crypto.js';
import type { Logger } from './log.js';
import { createRingClient } from './ring/client.js';
import { createRingConnections } from './ring/connections.js';
import { createRingHttp } from './ring/http.js';
import { createRingLinking } from './ring/linking.js';
import { billingRouter } from './routes/billing.js';
import { ringLinkingRouter } from './routes/ringLinking.js';
import { ringWebhookRouter, stripeWebhookRouter } from './routes/webhooks.js';
import { createSessions } from './session.js';
import type { Stores } from './store/types.js';
import { createRingEventProcessor, type DeviceEventHandler } from './webhooks/processor.js';
import { createMemoryQueue } from './webhooks/queue.js';
import type { RingEvent } from './webhooks/ringEvent.js';

export interface ComposeDeps {
  config: Config;
  ring: RingConfig;
  billing: BillingConfig;
  stores: Stores;
  logger: Logger;
  fetch?: typeof fetch;
  stripeGateway?: StripeGateway;
  onDeviceEvent?: DeviceEventHandler;
}

export function compose(deps: ComposeDeps) {
  const { config, ring, stores, logger } = deps;
  const cipher = createTokenCipher(ring.tokenEncryptionKey);
  const http = createRingHttp({ userAgent: ring.userAgent, fetch: deps.fetch });
  const client = createRingClient({ ...ring, http });
  const connections = createRingConnections({ stores, cipher, client, logger });
  const linking = createRingLinking({ stores, cipher, client, hmacKey: ring.hmacKey, logger });
  const sessions = createSessions(ring.sessionSecret, config.nodeEnv === 'production');
  const web = { sessions, stores, publicBaseUrl: config.publicBaseUrl };

  const routers = [ringLinkingRouter({ linking, ...web })];

  let billing: BillingAdapter;
  if (deps.billing.mode === 'stripe') {
    const stripe = withTestAccounts(
      createStripeBilling({
        stores,
        gateway: deps.stripeGateway ?? createStripeGateway(deps.billing),
        publicBaseUrl: config.publicBaseUrl,
        logger,
      }),
      deps.billing.testAccountIds,
    );
    routers.push(billingRouter({ billing: stripe, ...web }), stripeWebhookRouter(stripe, logger));
    billing = stripe;
  } else {
    billing = withTestAccounts(
      createRingBilling({ store: stores.billing, client, connections }),
      deps.billing.testAccountIds,
    );
  }
  connections.onRemoval((accountId) => billing.removeAccount(accountId));

  const queue = createMemoryQueue<RingEvent>(
    createRingEventProcessor({
      connections,
      connectionStore: stores.connections,
      billing,
      logger,
      onDeviceEvent: deps.onDeviceEvent,
    }),
    { logger },
  );
  routers.push(ringWebhookRouter({ hmacKey: ring.hmacKey, receipts: stores.receipts, queue }));

  /** Scheduled work: keep tokens alive and catch missed billing webhooks. */
  async function maintain(): Promise<void> {
    await connections.refreshStale();
    for (const { accountId, status } of await stores.connections.list()) {
      if (status !== 'active') continue;
      try {
        await billing.reconcile(accountId);
      } catch (error) {
        logger.error('billing reconcile failed', {
          accountId,
          error: error instanceof Error ? error.name : 'unknown',
        });
      }
    }
  }

  const app = createApp({ logger, routers });
  return { app, billing, cipher, client, connections, linking, maintain, queue, sessions };
}
