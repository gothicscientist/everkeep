import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { consoleLogger } from './log.js';

const config = loadConfig(process.env);
const app = createApp({ logger: consoleLogger });

app.listen(config.port, () => {
  consoleLogger.info('listening', { port: config.port });
});
