/**
 * Checks a running server against the real Ring, from the outside in. It never
 * changes a customer's data and never refreshes a token: Ring replaces a refresh
 * token when it is used, so a second user of it would unlink the customer.
 */
import { createHmac, randomUUID } from 'node:crypto';
import type { Config, RingConfig } from '../config.js';
import { createRingClient, type RingAuth } from '../ring/client.js';
import { createRingHttp, refusedInExchange, RingApiError } from '../ring/http.js';

export interface SmokeResult {
  check: string;
  result: 'PASS' | 'FAIL' | 'SKIP';
  detail: string;
}

/** Undefined when the server has to refresh the account's token first. */
export type LinkedAccount = { auth: RingAuth | undefined } | undefined;

export interface SmokeOptions {
  config: Config;
  ring: RingConfig;
  /** Given with `--linked`: the account that was linked last. */
  linked?: () => Promise<LinkedAccount>;
  fetch?: typeof fetch;
}

const TIMEOUT_MS = 15_000;
/** No Ring account has this id, so the server ignores the event. */
const NOBODY = 'everkeep-smoke-test';

export async function runSmoke(options: SmokeOptions): Promise<SmokeResult[]> {
  const { config, ring } = options;
  const doFetch = options.fetch ?? fetch;
  const results: SmokeResult[] = [];
  const client = createRingClient({
    ...ring,
    http: createRingHttp({ userAgent: ring.userAgent, fetch: options.fetch }),
  });

  /** `work` returns what it saw, or throws what is wrong. */
  async function check(name: string, work: () => Promise<string>): Promise<boolean> {
    try {
      results.push({ check: name, result: 'PASS', detail: await work() });
      return true;
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'unknown error';
      results.push({ check: name, result: 'FAIL', detail });
      return false;
    }
  }
  const skip = (name: string, detail: string) =>
    results.push({ check: name, result: 'SKIP', detail });

  async function ask(path: string, expected: number, init: RequestInit = {}): Promise<string> {
    const response = await doFetch(config.publicBaseUrl + path, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await response.body?.cancel();
    if (response.status !== expected) {
      throw new Error(`answered ${response.status}, expected ${expected}`);
    }
    return `answered ${expected}`;
  }

  function webhook(key: string): RequestInit {
    const body = JSON.stringify({
      meta: {
        version: '1.1',
        time: new Date().toISOString(),
        request_id: randomUUID(),
        account_id: NOBODY,
      },
      data: { id: randomUUID(), type: 'motion_detected', attributes: { source: NOBODY } },
    });
    return {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': `sha256=${createHmac('sha256', key).update(body).digest('hex')}`,
      },
      body,
    };
  }

  await check('Server is up', () => ask('/healthz', 200));
  await check('Server is ready', () => ask('/readyz', 200));
  await check('Token Exchange URL', () => ask('/ring/token', 400, { method: 'POST' }));
  await check('Account Link URL', () => ask('/ring/link', 400));
  await check('Forged webhook is refused', () => ask('/webhooks/ring', 401, webhook('not the key')));
  await check('Signed webhook is accepted', () =>
    ask('/webhooks/ring', 200, webhook(ring.hmacKey)),
  );

  // Ring checks the app's credentials before the code.
  await check('Ring accepts the client ID and secret', async () => {
    try {
      await client.exchangeCode('everkeep-smoke-test', randomUUID());
    } catch (error) {
      if (!(error instanceof RingApiError)) throw new Error('Ring did not answer', { cause: error });
      const refused = refusedInExchange(error);
      if (refused === 'code') return 'Ring refused only the made-up code';
      if (refused === 'keys') {
        throw new Error('Ring does not know this client ID and secret', { cause: error });
      }
      throw new Error(`Ring answered ${error.httpStatus}`, { cause: error });
    }
    throw new Error('Ring accepted a made-up code');
  });

  if (!options.linked) return results;
  const account = await options.linked();
  if (!account) {
    skip('Linked account', 'no account is linked yet');
    return results;
  }
  const { auth } = account;
  if (!auth) {
    skip('Linked account', 'its token is due for a refresh by the server: try again later');
    return results;
  }
  await check('Ring profile', async () => {
    const { email } = await client.getProfile(auth);
    return email ? 'readable' : 'readable, but Ring left the email out';
  });
  let cameraId: string | undefined;
  await check('Ring cameras', async () => {
    const cameras = (await client.listDevices(auth)).filter((device) => device.camera);
    cameraId = cameras[0]?.id;
    return `${cameras.length} found`;
  });
  await check('Ring subscriptions', async () => {
    const count = (await client.getSubscriptions(auth)).length;
    return `${count} found${count === 0 ? ' (normal for the Emulator, which only sends webhooks)' : ''}`;
  });
  if (cameraId) {
    const id = cameraId;
    await check('Ring event history', async () => {
      const events = await client.listEvents(auth, id, 'motion');
      return `${events.length} motion events`;
    });
  } else {
    skip('Ring event history', 'no camera to ask about');
  }
  return results;
}
