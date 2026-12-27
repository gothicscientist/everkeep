import { createS3Upload } from './aws/s3.js';
import { openTokenKey } from './aws/kms.js';
import { createApp } from './app.js';
import { compose } from './compose.js';
import {
  loadBillingConfig,
  loadCloudConfig,
  loadCompanionEnabled,
  loadCompanionPackagesDir,
  loadCompanyDetails,
  loadConfig,
  loadDatabaseBackupConfig,
  loadDatabasePath,
  loadDriveConfig,
  loadEmailConfig,
  loadRingConfig,
  loadTokenKeyConfig,
} from './config.js';
import { createDeletionMark, createTokenCipher } from './crypto.js';
import { noteLastUse } from './lastUse.js';
import { createStop } from './lifecycle.js';
import { createLogger, secretSettings } from './log.js';
import { createDatabaseBackup } from './ops/databaseBackup.js';
import { createDeletionRecords } from './ops/deletionRecords.js';
import { limitRequestTime } from './requestTime.js';
import { publicPagesRouter } from './routes/publicPages.js';
import { openSqliteStores } from './store/sqlite.js';

const env = process.env;
const logger = createLogger({ secrets: secretSettings(env) });

function every(ms: number, work: () => Promise<unknown>, failure: string): NodeJS.Timeout {
  return setInterval(() => {
    work().catch(() => logger.error(failure));
  }, ms).unref();
}

/** Everything behind the HTTP server. Without Ring keys there are only the public pages. */
async function start() {
  const config = loadConfig(env);
  const ring = loadRingConfig(env);
  const { company, missing } = loadCompanyDetails(env);
  const companion = loadCompanionEnabled(env);
  const cloud = loadCloudConfig(env);
  if (!company) logger.info('the public pages are off', { missing: missing.join(', ') });
  if (!ring) {
    logger.info('ring is not configured: only the health check and the public pages are served');
    return {
      config,
      app: createApp({
        logger,
        trustedProxies: config.trustedProxies,
        notReady: () => 'not_configured',
        routers: [publicPagesRouter({ company, pc: companion, cloud: cloud?.enabled ? cloud.limits : undefined, app: false })],
      }),
      begin: () => {},
      clips: async () => {},
      rest: async () => {},
      close: () => {},
    };
  }

  const databasePath = loadDatabasePath(env);
  const backups = databasePath === ':memory:' ? undefined : loadDatabaseBackupConfig(env, databasePath);
  const tokenKey = await openTokenKey(loadTokenKeyConfig(env));
  const database = openSqliteStores(databasePath, {
    // Without backups there is nothing that could bring a customer back.
    ...(backups && { deletionMark: createDeletionMark(tokenKey) }),
  });
  database.checkKey(createTokenCipher(tokenKey));

  let stopping = false;
  const services = compose({
    config,
    ring,
    tokenKey,
    billing: loadBillingConfig(env),
    drive: loadDriveConfig(env),
    email: loadEmailConfig(env),
    cloudStorage: cloud,
    companion,
    companionPackagesDir: loadCompanionPackagesDir(env),
    company,
    stores: database,
    logger,
    notReady: () => {
      if (stopping) return 'stopping';
      try {
        database.ping();
        return undefined;
      } catch {
        return 'database';
      }
    },
  });
  const upload = backups?.s3 && createS3Upload(backups.s3);
  const deletionRecords =
    backups && createDeletionRecords({ stores: database, folder: backups.folder, upload, logger });
  const databaseBackup =
    backups &&
    createDatabaseBackup({
      databasePath,
      folder: backups.folder,
      key: tokenKey,
      upload,
      logger,
    });

  const maintain = async () => {
    try {
      await services.maintain();
    } finally {
      database.prune(Date.now());
      database.checkpoint();
    }
  };
  const backUpDatabase = async () => {
    try {
      await databaseBackup?.runIfDue();
    } catch (error) {
      // The message says which step failed: the logger removes anything private.
      logger.error('database backup failed', {
        reason: error instanceof Error ? error.message : 'unknown',
      });
    }
  };
  const storeDeletions = async () => {
    try {
      await deletionRecords?.run();
    } catch (error) {
      logger.error('deletion record not stored', {
        reason: error instanceof Error ? error.message : 'unknown',
      });
    }
  };
  const work = async () => {
    await services.queue.resume();
    await services.backup.runDue();
  };
  // Also at startup: a server that restarts often must still refresh tokens.
  maintain().catch(() => logger.error('scheduled work failed'));
  void backUpDatabase();
  const deleteFromCloud = async () => services.everkeepCloud?.runDeletions();
  const reportUnknown = async () => services.everkeepCloud?.reportUnknown();
  // A deletion that a restart stopped goes on at once.
  deleteFromCloud().catch(() => logger.error('cloud deletions failed'));
  reportUnknown().catch(() => logger.error('cloud folders not compared'));
  const timers = [
    every(60_000, deleteFromCloud, 'cloud deletions failed'),
    every(24 * 60 * 60_000, reportUnknown, 'cloud folders not compared'),
    every(6 * 60 * 60_000, maintain, 'scheduled work failed'),
    every(30 * 60_000, services.checkNew, 'check of new customers failed'),
    every(60_000, services.checkConnected, 'check after connecting drive failed'),
    every(60 * 60_000, backUpDatabase, 'database backup failed'),
    every(15_000, storeDeletions, 'deletion record not stored'),
    every(5 * 60_000, services.alerts.runDue, 'alert pass failed'),
    // Each customer once a day.
    every(60 * 60_000, services.keep.runDue, 'removal of old clips failed'),
    every(5_000, work, 'backup pass failed'),
  ];

  return {
    config,
    app: services.app,
    begin: () => {
      stopping = true;
      services.historyCheck.stop();
      services.keep.stop();
      services.everkeepCloud?.stop();
      timers.forEach(clearInterval);
    },
    clips: services.backup.stop,
    rest: async () => {
      await Promise.all([
        services.queue.idle(),
        services.connections.idle(),
        services.maintainIdle(),
        services.alerts.idle(),
        services.keep.idle(),
        services.everkeepCloud?.idle(),
        databaseBackup?.idle(),
      ]);
      // Flush deletion records last so any in-flight removal or deletion above is persisted off-machine.
      await deletionRecords?.idle().then(storeDeletions);
    },
    close: database.close,
  };
}

/** Where it happened, but not the message: that can quote customer data. */
function crash(error: unknown): never {
  const frames = error instanceof Error ? (error.stack ?? '').match(/^\s+at .+$/gm) : null;
  logger.error('crashed', {
    error: error instanceof Error ? error.name : 'unknown',
    at: (frames ?? []).slice(0, 5).map((line) => line.trim()).join(' | '),
  });
  process.exit(1);
}

try {
  const { app, config, ...steps } = await start();
  process.on('uncaughtException', crash);
  process.on('unhandledRejection', crash);

  const server = app.listen(config.port, (error?: Error) => {
    if (error) crash(error);
    logger.info('listening', { port: config.port });
  });
  limitRequestTime(server);
  if (env.LAST_USE_FILE) noteLastUse(server, env.LAST_USE_FILE);
  const stop = createStop({ server, logger, ...steps });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      stop().then(() => process.exit(0), crash);
    });
  }
} catch (error) {
  // These messages are ours: they name the setting that is missing or wrong.
  logger.error('could not start', { reason: error instanceof Error ? error.message : 'unknown' });
  process.exitCode = 1;
}
