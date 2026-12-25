/**
 * AWS credentials: the configured keys, or else the short-lived ones of the EC2
 * machine's role, read over IMDSv2. With the role, no AWS key is stored anywhere.
 */
import type { AwsConfig } from '../config.js';

export interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

const METADATA = 'http://169.254.169.254/latest';
const TIMEOUT_MS = 3_000;
/** AWS has the next credentials ready at least 5 minutes before the old ones end. */
const RENEW_EARLY_MS = 4 * 60_000;

export function createAwsCredentials(
  config: AwsConfig,
  fetchImpl: typeof fetch = fetch,
  now: () => number = Date.now,
): () => Promise<AwsCredentials> {
  const { accessKeyId, secretAccessKey, sessionToken } = config;
  if (accessKeyId && secretAccessKey) {
    return async () => ({ accessKeyId, secretAccessKey, sessionToken });
  }

  let current: { credentials: AwsCredentials; expiresAt: number } | undefined;

  async function ask(path: string, init: RequestInit): Promise<string> {
    const response = await fetchImpl(`${METADATA}/${path}`, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`EC2 metadata answered ${response.status}`);
    return response.text();
  }

  return async () => {
    if (current && now() < current.expiresAt - RENEW_EARLY_MS) return current.credentials;

    const token = await ask('api/token', {
      method: 'PUT',
      headers: { 'X-aws-ec2-metadata-token-ttl-seconds': '60' },
    });
    const headers = { 'X-aws-ec2-metadata-token': token };
    const roles = 'meta-data/iam/security-credentials/';
    const role = (await ask(roles, { headers })).trim();
    const answer = JSON.parse(await ask(`${roles}${role}`, { headers })) as Record<
      string,
      unknown
    >;
    const { AccessKeyId, SecretAccessKey, Token, Expiration } = answer;
    if (
      typeof AccessKeyId !== 'string' ||
      typeof SecretAccessKey !== 'string' ||
      typeof Token !== 'string'
    ) {
      throw new Error('EC2 metadata returned no credentials');
    }
    current = {
      credentials: {
        accessKeyId: AccessKeyId,
        secretAccessKey: SecretAccessKey,
        sessionToken: Token,
      },
      expiresAt: Date.parse(String(Expiration)) || 0,
    };
    return current.credentials;
  };
}
