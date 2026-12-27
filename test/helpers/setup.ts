import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { expect } from 'vitest';
import { compose } from '../../src/compose.js';
import {
  type CompanyDetails,
  type Env,
  loadBillingConfig,
  loadConfig,
  loadDriveConfig,
  loadRingConfig,
} from '../../src/config.js';
import type { EmailTransport } from '../../src/email/ses.js';
import type { DeviceEventHandler } from '../../src/webhooks/processor.js';
import { createLogger, type Logger, silentLogger } from '../../src/log.js';
import { computeNonce } from '../../src/ring/nonce.js';
import type { CloudPlace } from '../../src/ui/cloud.js';
import { openSqliteStores, type SqliteStores } from '../../src/store/sqlite.js';
import { createFakeGoogle } from './fakeGoogle.js';
import { createFakeRing, type FakeAccount } from './fakeRing.js';

export const ORIGIN = 'https://everkeep.test';
export const HMAC_KEY = 'test-hmac-key';

export interface SetupOptions {
  env?: Env;
  onDeviceEvent?: DeviceEventHandler;
  companion?: boolean;
  companionPackagesDir?: string;
  cloud?: CloudPlace;
  emailTransport?: EmailTransport;
  trustedProxies?: number;
  now?: () => number;
  firstCheckWaitMs?: number;
  ownerRetryMs?: number;
  notReady?: () => string | undefined;
  company?: CompanyDetails;
  logger?: Logger;
  /** Pass the database, key and fakes of an earlier setup to play a restart. */
  stores?: SqliteStores;
  encryptionKey?: string;
  fake?: ReturnType<typeof createFakeRing>;
  google?: ReturnType<typeof createFakeGoogle>;
}

export function setup({
  env = {},
  stores = openSqliteStores(':memory:'),
  encryptionKey = randomBytes(32).toString('base64'),
  fake = createFakeRing(),
  google = createFakeGoogle(),
  trustedProxies = 0,
  ...overrides
}: SetupOptions = {}) {
  const fakeFetch: typeof fetch = (input, init) => {
    const { hostname } = new URL(input instanceof Request ? input.url : input);
    return hostname.endsWith('googleapis.com')
      ? google.fetch(input, init)
      : fake.fetch(input, init);
  };
  const config = loadConfig({
    NODE_ENV: 'test',
    PUBLIC_BASE_URL: ORIGIN,
    TRUSTED_PROXY_COUNT: String(trustedProxies),
  });
  const ring = loadRingConfig({
    RING_CLIENT_ID: 'client',
    RING_CLIENT_SECRET: 'client-secret',
    RING_HMAC_KEY: HMAC_KEY,
    SESSION_SECRET: 'session-secret-for-tests-only-0123456789',
  })!;
  const services = compose({
    config,
    ring,
    tokenKey: Buffer.from(encryptionKey, 'base64'),
    billing: loadBillingConfig(env),
    stores,
    logger: silentLogger,
    drive: loadDriveConfig({ GOOGLE_CLIENT_ID: 'google', GOOGLE_CLIENT_SECRET: 'google-secret' }),
    fetch: fakeFetch,
    ownerRetryMs: 0,
    ...overrides,
  });
  return { ...services, fake, google, stores, ring, encryptionKey };
}

/** The server's own logger, and every line it wrote about sound, whole. */
export function soundLog() {
  const lines: string[] = [];
  return {
    logger: createLogger({ write: (line) => lines.push(line) }),
    soundLines: () =>
      lines
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter(({ message }) => message === 'clip sound'),
  };
}

/** Such a line with nothing else in it: no customer, camera or clip. */
export const soundLine = (result: string, status?: number) => ({
  time: expect.any(String) as string,
  level: 'info',
  message: 'clip sound',
  result,
  ...(status !== undefined && { status }),
});

export function linkParams(account: FakeAccount, time = Date.now()) {
  return {
    nonce: computeNonce(HMAC_KEY, String(time), account.accountId),
    time: String(time),
  };
}

/** Plays both halves of Ring's side: deliver the code, then submit the link form. */
export async function link(
  context: ReturnType<typeof setup>,
  account: FakeAccount,
  code = 'code-1',
) {
  context.fake.addCode(code, account);
  await request(context.app).post('/ring/token').type('form').send({ code }).expect(200);
  return request(context.app)
    .post('/api/link')
    .set('Origin', ORIGIN)
    .type('form')
    .send(linkParams(account));
}
