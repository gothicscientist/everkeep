/** Wires the services together. Tests pass their own stores and fakes. */
import { createApp } from './app.js';
import { createCoverage } from './backup/coverage.js';
import type { Destination } from './backup/destination.js';
import { createBackup } from './backup/worker.js';
import { createRingBilling } from './billing/ring.js';
import type { BillingConfig, Config, DriveConfig, RingConfig } from './config.js';
import { createTokenCipher } from './crypto.js';
import { createDriveApi } from './drive/api.js';
import { createDriveDestination } from './drive/destination.js';
import { createGoogleOAuth } from './drive/oauth.js';
import type { Logger } from './log.js';
import { createRingClient } from './ring/client.js';
import { createRingConnections } from './ring/connections.js';
import { createRingHttp } from './ring/http.js';
import { createRingLinking } from './ring/linking.js';
import { accountRouter } from './routes/account.js';
import { archiveRouter } from './routes/archive.js';
import { companionRouter } from './routes/companion.js';
import { deletionRouter } from './routes/deletion.js';
import { incidentsRouter } from './routes/incidents.js';
import { ringLinkingRouter } from './routes/ringLinking.js';
import { uiRouter } from './routes/ui.js';
import { ringWebhookRouter } from './routes/webhooks.js';
import { createSessions } from './session.js';
import type { Stores } from './store/types.js';
import { createRingEventProcessor, type DeviceEventHandler } from './webhooks/processor.js';
import { createQueue } from './webhooks/queue.js';
import type { RingEvent } from './webhooks/ringEvent.js';

export interface ComposeDeps {
  config: Config;
  ring: RingConfig;
  billing: BillingConfig;
  drive?: DriveConfig;
  /** Lets customers pair the PC and NAS program. */
  companion?: boolean;
  stores: Stores;
  logger: Logger;
  fetch?: typeof fetch;
  onDeviceEvent?: DeviceEventHandler;
}

export function compose(deps: ComposeDeps) {
  const { config, ring, stores, logger } = deps;
  const cipher = createTokenCipher(ring.tokenEncryptionKey);
  const http = createRingHttp({ userAgent: ring.userAgent, fetch: deps.fetch });
  const client = createRingClient({ ...ring, http });
  const connections = createRingConnections({ stores, cipher, client, logger });
  const linking = createRingLinking({
    stores,
    cipher,
    client,
    hmacKey: ring.hmacKey,
    logger,
  });
  const sessions = createSessions(ring.sessionSecret, config.nodeEnv === 'production', stores.users.generation);
  const routers = [
    ringLinkingRouter({
      linking,
      sessions,
      publicBaseUrl: config.publicBaseUrl,
    }),
  ];

  const billing = createRingBilling({
    store: stores.billing,
    client,
    connections,
    testAccountIds: deps.billing.testAccountIds,
  });

  let drive;
  if (deps.drive) {
    const redirectUri = `${config.publicBaseUrl}/api/drive/callback`;
    const oauth = createGoogleOAuth(deps.drive, redirectUri, deps.fetch);
    const destination = createDriveDestination({
      store: stores.drive,
      cipher,
      oauth,
      api: createDriveApi(deps.drive.apiBaseUrl, deps.fetch),
      logger,
    });
    connections.onRemoval(async (_, erased) => {
      if (erased.drive) await destination.withdraw(erased.drive);
    });
    drive = { destination, oauth, authUrl: deps.drive.authUrl };
  }
  // Without a destination, events are still recorded, so the gap is visible.
  const nowhere: Destination = {
    ready: async () => false,
    save: async () => '',
    remove: async () => {},
  };
  const backup = createBackup({
    stores,
    client,
    connections,
    billing,
    destination: drive?.destination ?? nowhere,
    logger,
  });
  const coverage = createCoverage({ stores, client, connections, billing, logger });
  const companion = deps.companion
    ? companionRouter({
        sessions,
        stores,
        client,
        connections,
        billing,
        logger,
        publicBaseUrl: config.publicBaseUrl,
      })
    : undefined;
  if (companion) routers.push(companion.router);
  routers.push(
    accountRouter({
      sessions,
      stores,
      cipher,
      logger,
      publicBaseUrl: config.publicBaseUrl,
      coverage,
      drive,
      companionSection: companion?.section,
    }),
    archiveRouter({
      sessions,
      stores,
      drive: drive?.destination,
      pc: companion !== undefined,
    }),
    uiRouter({
      sessions,
      stores,
      coverage,
      drive: drive?.destination,
      pc: companion !== undefined,
    }),
    incidentsRouter({
      sessions,
      stores,
      logger,
      publicBaseUrl: config.publicBaseUrl,
      drive: drive?.destination,
    }),
    deletionRouter({
      sessions,
      stores,
      connections,
      logger,
      publicBaseUrl: config.publicBaseUrl,
      drive: drive?.destination,
      pc: companion !== undefined,
    }),
  );

  const queue = createQueue<RingEvent>({
    inbox: stores.inbox,
    handle: createRingEventProcessor({
      connections,
      connectionStore: stores.connections,
      billing,
      logger,
      onDeviceEvent: deps.onDeviceEvent ?? backup.accept,
      onCameraChange: coverage.onCameraChange,
    }),
    // Deleting a removed customer's data is an obligation, not a best effort.
    mustFinish: (event) => event.type === 'app_integration_removed',
    logger,
  });
  routers.push(ringWebhookRouter({ hmacKey: ring.hmacKey, queue }));

  /** Scheduled work: keep tokens alive and catch missed billing and camera webhooks. */
  async function maintain(): Promise<void> {
    await connections.refreshStale();
    for (const { accountId, status } of await stores.connections.list()) {
      if (status !== 'active') continue;
      for (const [name, work] of [
        ['billing', billing.reconcile],
        ['camera', coverage.sync],
      ] as const) {
        try {
          await work(accountId);
        } catch (error) {
          logger.error(`${name} reconcile failed`, {
            accountId,
            error: error instanceof Error ? error.name : 'unknown',
          });
        }
      }
    }
  }

  const app = createApp({ logger, routers });
  return {
    app,
    backup,
    billing,
    cipher,
    client,
    connections,
    coverage,
    linking,
    maintain,
    queue,
    sessions,
  };
}
