/**
 * Envelope encryption with AWS KMS. Customer tokens are encrypted here with a
 * 32-byte key. The server's settings hold only a copy of that key that KMS has
 * encrypted; it is unlocked once, at startup, and kept in memory.
 */
import type { TokenKeyConfig } from '../config.js';
import { parseRetryAfterMs } from '../ring/http.js';
import { createAwsCredentials } from './credentials.js';
import { signAwsV4 } from './sign.js';

const TIMEOUT_MS = 10_000;
const MAX_ATTEMPTS = 3;
const MAX_RETRY_WAIT_MS = 5_000;
/** Not a secret. KMS refuses to unlock the key unless it was made with the same words. */
const CONTEXT = { app: 'everkeep', purpose: 'token-encryption' };

const isTimeoutError = (error: unknown): boolean =>
  error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');

export interface KmsOptions {
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/** The 32-byte key, unlocked by KMS when the settings hold a wrapped one. */
export async function openTokenKey(
  config: TokenKeyConfig,
  fetchImpl: typeof fetch = fetch,
  options: KmsOptions = {},
): Promise<Buffer> {
  if ('key' in config) return config.key;
  const { aws, wrappedKey, kmsKeyId } = config;
  const sleep = options.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));
  const now = options.now ?? Date.now;
  const credentials = createAwsCredentials(aws, fetchImpl, now);
  const url = `https://kms.${aws.region}.amazonaws.com/`;
  const body = JSON.stringify({
    CiphertextBlob: wrappedKey,
    KeyId: kmsKeyId,
    EncryptionContext: CONTEXT,
  });

  for (let attempt = 1; ; attempt++) {
    const at = now();
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: signAwsV4({
          method: 'POST',
          url,
          region: aws.region,
          service: 'kms',
          ...(await credentials()),
          contentType: 'application/x-amz-json-1.1',
          amzHeaders: { 'X-Amz-Target': 'TrentService.Decrypt' },
          body,
          now: new Date(at),
        }),
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      if (isTimeoutError(error) || attempt >= MAX_ATTEMPTS) throw error;
      await sleep(500 * 2 ** (attempt - 1));
      continue;
    }
    if (response.ok) {
      const { Plaintext } = (await response.json()) as { Plaintext?: unknown };
      const key = Buffer.from(typeof Plaintext === 'string' ? Plaintext : '', 'base64');
      if (key.length !== 32) throw new Error('AWS KMS returned no 32-byte key');
      return key;
    }
    const retryable = response.status === 429 || response.status >= 500;
    const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'), at);
    await response.body?.cancel();
    if (!retryable || attempt >= MAX_ATTEMPTS) {
      throw new Error(`AWS KMS answered ${response.status}`);
    }
    const waitMs = retryAfterMs ?? 500 * 2 ** (attempt - 1);
    if (waitMs > MAX_RETRY_WAIT_MS) {
      throw new Error(`AWS KMS answered ${response.status}`);
    }
    await sleep(waitMs);
  }
}
