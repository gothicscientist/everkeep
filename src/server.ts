import { createApp } from './app.js';
import { compose } from './compose.js';
import { loadBillingConfig, loadConfig, loadDriveConfig, loadRingConfig } from './config.js';
import { consoleLogger } from './log.js';
import { createMemoryStores } from './store/memory.js';

const config = loadConfig(process.env);
const ring = loadRingConfig(process.env);

// Losing tokens on restart would silently unlink every customer.
if (config.nodeEnv === 'production') {
  throw new Error('No durable store exists yet, so this build cannot run in production');
}

let app;
if (ring) {
  const services = compose({
    config,
    ring,
    billing: loadBillingConfig(process.env),
    drive: loadDriveConfig(process.env),
    stores: createMemoryStores(),
    logger: consoleLogger,
  });
  app = services.app;
  setInterval(
    () => {
      services.maintain().catch(() => consoleLogger.error('scheduled work failed'));
    },
    6 * 60 * 60_000,
  ).unref();
  setInterval(() => {
    services.backup.runDue().catch(() => consoleLogger.error('backup pass failed'));
  }, 5_000).unref();
} else {
  consoleLogger.info('ring is not configured: only the health check is served');
  app = createApp({ logger: consoleLogger });
}

app.listen(config.port, () => {
  consoleLogger.info('listening', { port: config.port });
});
