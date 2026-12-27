/** Wires the services together. Tests pass their own stores and fakes. */
import { createAlertEngine } from './alerts/engine.js';
import { createUnsubscribeTokens } from './alerts/unsubscribe.js';
import { createApp } from './app.js';
import { createEmailAuth } from './auth/emailAuth.js';
import { createCoverage } from './backup/coverage.js';
import type { Destination } from './backup/destination.js';
import { createHistoryCheck } from './backup/historyCheck.js';
import { createKeep } from './backup/keep.js';
import { createBackup } from './backup/worker.js';
import { awaitingRenewal, createRingBilling } from './billing/ring.js';
import type {
  BillingConfig,
  CompanyDetails,
  Config,
  DriveConfig,
  EmailConfig,
  RingConfig,
} from './config.js';
import { createTokenCipher } from './crypto.js';
import { createDriveApi } from './drive/api.js';
import { createDriveDestination } from './drive/destination.js';
import { createGoogleOAuth } from './drive/oauth.js';
import { createEmailTransport, type EmailTransport } from './email/ses.js';
import type { Logger } from './log.js';
import { createRingClient } from './ring/client.js';
import { createRingConnections } from './ring/connections.js';
import { createRingHttp } from './ring/http.js';
import { createRingLinking } from './ring/linking.js';
import { accountRouter } from './routes/account.js';
import { alertsRouter } from './routes/alerts.js';
import { archiveRouter } from './routes/archive.js';
import { authRouter } from './routes/auth.js';
import { companionRouter } from './routes/companion.js';
import { deletionRouter } from './routes/deletion.js';
import { incidentsRouter } from './routes/incidents.js';
import { keepRouter } from './routes/keep.js';
import { publicPagesRouter } from './routes/publicPages.js';
import { ringLinkingRouter } from './routes/ringLinking.js';
import { uiRouter } from './routes/ui.js';
import { ringWebhookRouter } from './routes/webhooks.js';
import { createSessions } from './session.js';
import type { Stores } from './store/types.js';
import type { CloudPlace } from './ui/cloud.js';
import { createRingEventProcessor, type DeviceEventHandler } from './webhooks/processor.js';
import { createQueue } from './webhooks/queue.js';
import type { RingEvent } from './webhooks/ringEvent.js';

/** How long after linking a customer without a clip is checked more often. */
const NEW_FOR_MS = 24 * 60 * 60_000;

export interface ComposeDeps {
  config: Config;
  ring: RingConfig;
  /** 32 bytes: encrypts the Ring and Google sign-ins. */
  tokenKey: Buffer;
  billing: BillingConfig;
  drive?: DriveConfig;
  email?: EmailConfig;
  /** Optional custom email transport (used by tests). */
  emailTransport?: EmailTransport;
  /** Lets customers pair the PC and NAS program. */
  companion?: boolean;
  /** Optional directory containing built companion saver zips + manifest.json. */
  companionPackagesDir?: string;
  /** Lets customers keep clips in Everkeep cloud. Absent while it is switched off. */
  cloud?: CloudPlace;
  /** Published on the public pages. */
  company?: CompanyDetails;
  stores: Stores;
  logger: Logger;
  fetch?: typeof fetch;
  onDeviceEvent?: DeviceEventHandler;
  /** Why the server cannot take customers right now, if it cannot. */
  notReady?: () => string | undefined;
  now?: () => number;
  /** How long a page waits for Ring's first answer after a restart. */
  firstCheckWaitMs?: number;
  /** The pause before Ring is asked once more whose token it gave. */
  ownerRetryMs?: number;
}

export function compose(deps: ComposeDeps) {
  const { config, ring, stores, logger } = deps;
  const cipher = createTokenCipher(deps.tokenKey);
  const http = createRingHttp({
    userAgent: ring.userAgent,
    fetch: deps.fetch,
    logger,
    now: deps.now,
  });
  const client = createRingClient({ ...ring, http, logger, now: deps.now });
  const connections = createRingConnections({ stores, cipher, client, logger });
  const emailTransport =
    deps.emailTransport ??
    (deps.email ? createEmailTransport(deps.email, deps.fetch) : undefined);
  const companyName = deps.email?.companyName ?? 'Everkeep';
  const postalAddress = deps.email?.postalAddress ?? '';
  const linking = createRingLinking({
    stores,
    cipher,
    client,
    hmacKey: ring.hmacKey,
    email: { transport: emailTransport, secret: ring.sessionSecret, companyName, postalAddress },
    logger,
    ownerRetryMs: deps.ownerRetryMs,
  });
  const sessions = createSessions(
    ring.sessionSecret,
    config.nodeEnv === 'production',
    stores.users.generation,
    deps.now,
  );
  const emailAuth = createEmailAuth({
    stores,
    secret: ring.sessionSecret,
    publicBaseUrl: config.publicBaseUrl,
    companyName,
    postalAddress,
    email: emailTransport,
    logger,
    now: deps.now,
  });
  const unsubscribe = createUnsubscribeTokens(
    ring.sessionSecret,
    stores.users.generation,
    deps.now,
  );
  const routers = [
    ringLinkingRouter({
      linking,
      sessions,
      publicBaseUrl: config.publicBaseUrl,
      clientId: ring.clientId,
      logger,
      cloud: deps.cloud !== undefined,
      now: deps.now,
    }),
    authRouter({
      auth: emailAuth,
      sessions,
      stores,
      publicBaseUrl: config.publicBaseUrl,
      logger,
    }),
    alertsRouter({
      sessions,
      stores,
      unsubscribe,
      publicBaseUrl: config.publicBaseUrl,
      now: deps.now,
    }),
  ];

  const billing = createRingBilling({
    store: stores.billing,
    client,
    connections,
    testAccountIds: deps.billing.testAccountIds,
    onActivated: (accountId, deviceIds, since) =>
      stores.clips.retryAfterPayment(accountId, deviceIds, since, (deps.now ?? Date.now)()),
    onRevoked: async (accountId, deviceIds) => {
      const cameras = new Map(
        (await stores.cameras.list([accountId])).map((camera) => [camera.deviceId, camera]),
      );
      let cancelled = 0;
      for (const clip of await stores.clips.listScheduled(accountId)) {
        if (clip.status === 'saved') continue;
        if (deviceIds.length > 0 && !deviceIds.includes(clip.deviceId)) continue;
        const locationId = clip.locationId ?? cameras.get(clip.deviceId)?.locationId;
        if (await billing.isEntitled(accountId, { deviceId: clip.deviceId, locationId })) continue;
        // Stop immediately, but remember a clip that already qualified while Drive was off.
        const reason = clip.reason === 'no_destination' ? clip.reason : 'not_subscribed';
        if (await stores.clips.cancel(clip.id, reason)) cancelled += 1;
      }
      if (cancelled > 0) {
        logger.info('revoked subscription jobs cancelled', { accountId, cancelled });
      }
    },
    now: deps.now,
  });

  /** Google Drive, Everkeep cloud or a computer was connected since the last check for missed clips. */
  const justConnected = new Set<string>();
  let drive;
  if (deps.drive) {
    const redirectUri = `${config.publicBaseUrl}/api/drive/callback`;
    const oauth = createGoogleOAuth(deps.drive, redirectUri, deps.fetch, deps.now);
    const destination = createDriveDestination({
      store: stores.drive,
      cipher,
      oauth,
      api: createDriveApi(deps.drive.apiBaseUrl, deps.fetch, { now: deps.now }),
      logger,
      now: deps.now,
    });
    connections.onRemoval(async (_, erased) => {
      if (erased.drive) await destination.withdraw(erased.drive);
    });
    drive = {
      destination,
      oauth,
      authUrl: deps.drive.authUrl,
      onConnected: (accountId: string) => void justConnected.add(accountId),
    };
  }
  // Without a destination, events are still recorded, so the gap is visible.
  const nowhere: Destination = {
    ready: async () => false,
    save: async () => '',
    remove: async () => {},
  };
  const destination = drive?.destination ?? nowhere;
  const backup = createBackup({
    stores,
    client,
    connections,
    billing,
    destination,
    logger,
  });
  const coverage = createCoverage({
    stores,
    client,
    connections,
    billing,
    logger,
    firstCheckWaitMs: deps.firstCheckWaitMs,
  });
  const historyCheck = createHistoryCheck({
    stores,
    client,
    connections,
    billing,
    destination,
    isCurrent: (accountId) => billing.answered(accountId) === true && coverage.isCurrent(accountId),
    logger,
    now: deps.now,
  });
  const keep = createKeep({ stores, billing, drive: drive?.destination, logger, now: deps.now });
  const companion = deps.companion
    ? companionRouter({
        sessions,
        stores,
        client,
        connections,
        billing,
        keep,
        logger,
        publicBaseUrl: config.publicBaseUrl,
        packagesDir: deps.companionPackagesDir,
        onPaired: (accountId) => void justConnected.add(accountId),
        now: deps.now,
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
      cloud: deps.cloud && {
        place: deps.cloud,
        onStarted: (accountId) => void justConnected.add(accountId),
      },
    }),
    archiveRouter({
      sessions,
      stores,
      client,
      connections,
      logger,
      drive: drive?.destination,
      pc: companion !== undefined,
      cloud: deps.cloud,
      coverage,
    }),
    uiRouter({
      sessions,
      stores,
      coverage,
      drive: drive?.destination,
      pc: companion !== undefined,
      cloud: deps.cloud,
    }),
    keepRouter({
      sessions,
      stores,
      logger,
      publicBaseUrl: config.publicBaseUrl,
      keep,
      drive: drive !== undefined,
      pc: companion !== undefined,
    }),
    incidentsRouter({
      sessions,
      stores,
      logger,
      publicBaseUrl: config.publicBaseUrl,
      drive: drive?.destination,
      pc: companion !== undefined,
      coverage,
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
  routers.push(publicPagesRouter({ company: deps.company, pc: companion !== undefined, app: true }));

  const alerts = createAlertEngine({
    stores,
    drive: drive?.destination,
    async askCameras(accountId) {
      const { cameras, asOf } = await coverage.list(accountId);
      return asOf === undefined && coverage.isPlanCurrent(accountId) ? cameras : undefined;
    },
    email: emailTransport,
    unsubscribe,
    publicBaseUrl: config.publicBaseUrl,
    companyName,
    postalAddress,
    pc: companion !== undefined,
    logger,
    now: deps.now,
  });

  let maintaining: Promise<void> | undefined;
  let checkingNew: Promise<void> | undefined;
  let checkingConnected: Promise<void> | undefined;
  /** Ends with the last history check asked for. There are never two at once. */
  let historyChecked = Promise.resolve();

  /** Reads the plan and the cameras again. */
  async function refresh(accountId: string): Promise<void> {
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

  function checkHistory(only?: string[]): Promise<void> {
    historyChecked = historyChecked.then(async () => {
      try {
        await historyCheck.run(only);
      } catch (error) {
        logger.error('history check failed', {
          error: error instanceof Error ? error.name : 'unknown',
        });
      }
    });
    return historyChecked;
  }

  async function runMaintain(): Promise<void> {
    await connections.refreshStale();
    for (const { accountId, status } of await stores.connections.list()) {
      if (status === 'active') await refresh(accountId);
    }
    try {
      await alerts.runDue();
    } catch (error) {
      logger.error('alert pass failed', {
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
    // Last, because it can take a while. It needs the plans and cameras read above.
    await checkHistory();
  }

  /** Scheduled work: keep tokens alive and catch missed billing, camera and motion webhooks. */
  function maintain(): Promise<void> {
    maintaining ??= runMaintain().finally(() => (maintaining = undefined));
    return maintaining;
  }

  async function runCheckNew(): Promise<void> {
    const at = (deps.now ?? Date.now)();
    const since = at - NEW_FOR_MS;
    const waiting: string[] = [];
    for (const { accountId, status, confirmedAt } of await stores.connections.list()) {
      if (status !== 'active') continue;
      if (confirmedAt < since) {
        const ranOut = awaitingRenewal(await stores.billing.get(accountId), at);
        if (ranOut.length > 0) await refresh(accountId);
        continue;
      }
      if ((await stores.archive.counts([accountId], 0)).kept > 0) continue;
      await refresh(accountId);
      waiting.push(accountId);
    }
    if (waiting.length > 0) await checkHistory(waiting);
  }

  /**
   * The same for customers who linked today and have no clip yet: somebody who just paid
   * must not wait hours because one webhook got lost. A plan that ran out is read again too,
   * because Ring has usually renewed it.
   */
  async function checkNew(): Promise<void> {
    if (maintaining) return; // does it all
    checkingNew ??= runCheckNew().finally(() => (checkingNew = undefined));
    await checkingNew;
  }

  async function runCheckConnected(): Promise<void> {
    const accountIds = [...justConnected];
    justConnected.clear();
    for (const accountId of accountIds) {
      if ((await stores.connections.get(accountId))?.status === 'active') await refresh(accountId);
    }
    await checkHistory(accountIds);
  }

  /**
   * The same for customers who just connected Google Drive or a computer: clips given up while
   * there was neither must not wait hours. A restart forgets who they are, but begins with a
   * check of everybody.
   */
  async function checkConnected(): Promise<void> {
    if (justConnected.size === 0) return;
    checkingConnected ??= runCheckConnected().finally(() => (checkingConnected = undefined));
    await checkingConnected;
  }

  async function maintainIdle(): Promise<void> {
    const works = [maintaining, checkingNew, checkingConnected];
    await Promise.all(works.map((work) => work?.catch(() => {})));
  }

  const app = createApp({
    logger,
    trustedProxies: config.trustedProxies,
    routers,
    notReady: deps.notReady,
    signedIn: (req) => sessions.read(req) !== undefined,
  });
  return {
    alerts,
    app,
    backup,
    billing,
    checkConnected,
    checkNew,
    cipher,
    client,
    connections,
    coverage,
    emailAuth,
    historyCheck,
    keep,
    linking,
    maintain,
    maintainIdle,
    queue,
    sessions,
    unsubscribe,
  };
}
