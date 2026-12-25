import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { compose } from '../../src/compose.js';
import { loadConfig, loadRingConfig } from '../../src/config.js';
import { silentLogger } from '../../src/log.js';
import { computeNonce } from '../../src/ring/nonce.js';
import { createMemoryStores } from '../../src/store/memory.js';
import { createFakeRing, type FakeAccount } from './fakeRing.js';

export const ORIGIN = 'https://everkeep.test';
export const HMAC_KEY = 'test-hmac-key';

export function setup() {
  const fake = createFakeRing();
  const stores = createMemoryStores();
  const config = loadConfig({ NODE_ENV: 'test', PUBLIC_BASE_URL: ORIGIN });
  const ring = loadRingConfig({
    RING_CLIENT_ID: 'client',
    RING_CLIENT_SECRET: 'client-secret',
    RING_HMAC_KEY: HMAC_KEY,
    TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    SESSION_SECRET: 'session-secret-for-tests-only-0123456789',
  })!;
  const services = compose({ config, ring, stores, logger: silentLogger, fetch: fake.fetch });
  return { ...services, fake, stores, ring };
}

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
