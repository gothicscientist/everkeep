import { createHash } from 'node:crypto';
import { createReadStream, openAsBlob } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import type { AwsConfig } from '../config.js';
import { parseRetryAfterMs } from '../ring/http.js';
import { createAwsCredentials } from './credentials.js';
import { signAwsV4 } from './sign.js';

const TIMEOUT_MS = 10 * 60_000;
const MAX_ATTEMPTS = 3;
const MAX_RETRY_WAIT_MS = 5_000;

const isTimeoutError = (error: unknown): boolean =>
  error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');

export interface S3UploadOptions {
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/** Stores one file. The bucket's own rules decide encryption and expiry. */
export function createS3Upload(
  { bucket, aws }: { bucket: string; aws: AwsConfig },
  fetchImpl: typeof fetch = fetch,
  options: S3UploadOptions = {},
): (name: string, path: string) => Promise<void> {
  const sleep = options.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));
  const now = options.now ?? Date.now;
  const credentials = createAwsCredentials(aws, fetchImpl, now);
  return async (name, path) => {
    const hash = createHash('sha256');
    await pipeline(createReadStream(path), hash);
    const sha256 = hash.digest('hex');
    const url = `https://${bucket}.s3.${aws.region}.amazonaws.com/${encodeURIComponent(name)}`;

    for (let attempt = 1; ; attempt++) {
      const at = now();
      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: 'PUT',
          headers: signAwsV4({
            method: 'PUT',
            url,
            region: aws.region,
            service: 's3',
            ...(await credentials()),
            contentType: 'application/octet-stream',
            body: { sha256 },
            now: new Date(at),
          }),
          body: await openAsBlob(path),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (error) {
        if (isTimeoutError(error) || attempt >= MAX_ATTEMPTS) throw error;
        await sleep(500 * 2 ** (attempt - 1));
        continue;
      }
      if (response.ok) {
        await response.body?.cancel();
        return;
      }
      const retryable = response.status === 429 || response.status >= 500;
      const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'), at);
      await response.body?.cancel();
      if (!retryable || attempt >= MAX_ATTEMPTS) {
        throw new Error(`AWS S3 answered ${response.status}`);
      }
      const waitMs = retryAfterMs ?? 500 * 2 ** (attempt - 1);
      if (waitMs > MAX_RETRY_WAIT_MS) {
        throw new Error(`AWS S3 answered ${response.status}`);
      }
      await sleep(waitMs);
    }
  };
}
