/** Wires the services together. Tests pass their own stores, clock and fetch. */
import { createApp } from './app.js';
import type { Config, RingConfig } from './config.js';
import { createTokenCipher } from './crypto.js';
import type { Logger } from './log.js';
import { createRingClient } from './ring/client.js';
import { createRingConnections } from './ring/connections.js';
import { createRingHttp } from './ring/http.js';
import { createRingLinking } from './ring/linking.js';
import { ringLinkingRouter } from './routes/ringLinking.js';
import { createSessions } from './session.js';
import type { Stores } from './store/types.js';

export interface ComposeDeps {
  config: Config;
  ring: RingConfig;
  stores: Stores;
  logger: Logger;
  fetch?: typeof fetch;
}

export function compose({ config, ring, stores, logger, fetch }: ComposeDeps) {
  const cipher = createTokenCipher(ring.tokenEncryptionKey);
  const http = createRingHttp({ userAgent: ring.userAgent, fetch });
  const client = createRingClient({ ...ring, http });
  const connections = createRingConnections({ stores, cipher, client, logger });
  const linking = createRingLinking({
    stores,
    cipher,
    client,
    hmacKey: ring.hmacKey,
    logger,
  });
  const sessions = createSessions(ring.sessionSecret, config.nodeEnv === 'production');

  const app = createApp({
    logger,
    routers: [
      ringLinkingRouter({ linking, sessions, stores, publicBaseUrl: config.publicBaseUrl }),
    ],
  });

  return { app, cipher, client, connections, linking, sessions };
}
