/**
 * Envelope encryption with AWS KMS. Customer tokens are encrypted here with a
 * 32-byte key. The server's settings hold only a copy of that key that KMS has
 * encrypted; it is unlocked once, at startup, and kept in memory.
 */
import type { TokenKeyConfig } from '../config.js';
import { createAwsCredentials } from './credentials.js';
import { signAwsV4 } from './sign.js';

const TIMEOUT_MS = 10_000;
/** Not a secret. KMS refuses to unlock the key unless it was made with the same words. */
const CONTEXT = { app: 'everkeep', purpose: 'token-encryption' };

/** The 32-byte key, unlocked by KMS when the settings hold a wrapped one. */
export async function openTokenKey(
  config: TokenKeyConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<Buffer> {
  if ('key' in config) return config.key;
  const { aws, wrappedKey, kmsKeyId } = config;
  const url = `https://kms.${aws.region}.amazonaws.com/`;
  const body = JSON.stringify({
    CiphertextBlob: wrappedKey,
    KeyId: kmsKeyId,
    EncryptionContext: CONTEXT,
  });
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: signAwsV4({
      method: 'POST',
      url,
      region: aws.region,
      service: 'kms',
      ...(await createAwsCredentials(aws, fetchImpl)()),
      contentType: 'application/x-amz-json-1.1',
      amzHeaders: { 'X-Amz-Target': 'TrentService.Decrypt' },
      body,
    }),
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`AWS KMS answered ${response.status}`);
  const { Plaintext } = (await response.json()) as { Plaintext?: unknown };
  const key = Buffer.from(typeof Plaintext === 'string' ? Plaintext : '', 'base64');
  if (key.length !== 32) throw new Error('AWS KMS returned no 32-byte key');
  return key;
}
