import { createHash } from 'node:crypto';
import { createReadStream, openAsBlob } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import type { AwsConfig } from '../config.js';
import { createAwsCredentials } from './credentials.js';
import { signAwsV4 } from './sign.js';

const TIMEOUT_MS = 10 * 60_000;

/** Stores one file. The bucket's own rules decide encryption and expiry. */
export function createS3Upload(
  { bucket, aws }: { bucket: string; aws: AwsConfig },
  fetchImpl: typeof fetch = fetch,
): (name: string, path: string) => Promise<void> {
  const credentials = createAwsCredentials(aws, fetchImpl);
  return async (name, path) => {
    const hash = createHash('sha256');
    await pipeline(createReadStream(path), hash);
    const url = `https://${bucket}.s3.${aws.region}.amazonaws.com/${encodeURIComponent(name)}`;
    const response = await fetchImpl(url, {
      method: 'PUT',
      headers: signAwsV4({
        method: 'PUT',
        url,
        region: aws.region,
        service: 's3',
        ...(await credentials()),
        contentType: 'application/octet-stream',
        body: { sha256: hash.digest('hex') },
      }),
      body: await openAsBlob(path),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`AWS S3 answered ${response.status}`);
  };
}
