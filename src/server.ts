import { createApp } from './app.js';
import { compose } from './compose.js';
import {
  loadBillingConfig,
  loadCompanionEnabled,
  loadConfig,
  loadDatabasePath,
  loadDriveConfig,
  loadEmailConfig,
  loadRingConfig,
} from './config.js';
import { createTokenCipher } from './crypto.js';
import { consoleLogger } from './log.js';
import { openSqliteStores } from './store/sqlite.js';

const config = loadConfig(process.env);
const ring = loadRingConfig(process.env);
const databasePath = loadDatabasePath(process.env);

/** How long a shutdown waits for work in progress. */
const SHUTDOWN_WAIT_MS = 10_000;

function every(ms: number, work: () => Promise<unknown>, failure: string): NodeJS.Timeout {
  return setInterval(() => {
    work().catch(() => consoleLogger.error(failure));
  }, ms).unref();
}

let app;
let stop = async (): Promise<void> => {};
if (ring) {
  const database = openSqliteStores(databasePath);
  database.checkKey(createTokenCipher(ring.tokenEncryptionKey));
  const services = compose({
    config,
    ring,
    billing: loadBillingConfig(process.env),
    drive: loadDriveConfig(process.env),
    email: loadEmailConfig(process.env),
    companion: loadCompanionEnabled(process.env),
    stores: database,
    logger: consoleLogger,
  });
  app = services.app;

  const maintain = async () => {
    await services.maintain();
    database.checkpoint();
  };
  const work = async () => {
    await services.queue.resume();
    await services.backup.runDue();
  };
  // Also at startup: a server that restarts often must still refresh tokens.
  maintain().catch(() => consoleLogger.error('scheduled work failed'));
  const timers = [
    every(6 * 60 * 60_000, maintain, 'scheduled work failed'),
    every(5 * 60_000, services.alerts.runDue, 'alert pass failed'),
    every(5_000, work, 'backup pass failed'),
  ];

  stop = async () => {
    timers.forEach(clearInterval);
    await Promise.race([
      Promise.all([services.queue.idle(), services.backup.idle(), services.connections.idle()]),
      new Promise((done) => setTimeout(done, SHUTDOWN_WAIT_MS).unref()),
    ]);
    database.close();
  };
} else {
  consoleLogger.info('ring is not configured: only the health check is served');
  app = createApp({ logger: consoleLogger });
}

const server = app.listen(config.port, () => {
  consoleLogger.info('listening', { port: config.port });
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close();
    stop().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  });
}
