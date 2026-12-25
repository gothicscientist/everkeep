export interface Config {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  /** Public origin of this server, without a trailing slash. */
  publicBaseUrl: string;
}

export type Env = Record<string, string | undefined>;

export function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

export function loadConfig(env: Env): Config {
  const nodeEnv = env.NODE_ENV ?? 'development';
  if (nodeEnv !== 'development' && nodeEnv !== 'test' && nodeEnv !== 'production') {
    throw new Error(`NODE_ENV must be development, test or production, got "${nodeEnv}"`);
  }

  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PORT must be a port number');
  }

  const url = new URL(env.PUBLIC_BASE_URL ?? `http://localhost:${port}`);
  if (nodeEnv === 'production' && url.protocol !== 'https:') {
    throw new Error('PUBLIC_BASE_URL must use https in production');
  }

  return { nodeEnv, port, publicBaseUrl: url.origin };
}

export interface RingConfig {
  clientId: string;
  clientSecret: string;
  hmacKey: string;
  userAgent: string;
  tokenUrl: string;
  apiBaseUrl: string;
  tokenEncryptionKey: Buffer;
  sessionSecret: string;
}

/** Undefined until RING_CLIENT_ID is set, so the server runs without credentials. */
export function loadRingConfig(env: Env): RingConfig | undefined {
  if (!env.RING_CLIENT_ID) return undefined;

  // Pointing Ring calls somewhere else is for local simulators only.
  const production = env.NODE_ENV === 'production';
  if (production && (env.RING_TOKEN_URL || env.RING_API_BASE_URL)) {
    throw new Error('RING_TOKEN_URL and RING_API_BASE_URL cannot be set in production');
  }

  return {
    clientId: env.RING_CLIENT_ID,
    clientSecret: required(env, 'RING_CLIENT_SECRET'),
    hmacKey: required(env, 'RING_HMAC_KEY'),
    userAgent: 'Everkeep/0.1.0',
    tokenUrl: env.RING_TOKEN_URL ?? 'https://oauth.ring.com/oauth/token',
    apiBaseUrl: env.RING_API_BASE_URL ?? 'https://api.amazonvision.com',
    tokenEncryptionKey: Buffer.from(required(env, 'TOKEN_ENCRYPTION_KEY'), 'base64'),
    sessionSecret: required(env, 'SESSION_SECRET'),
  };
}

export interface BillingConfig {
  testAccountIds: string[];
}

export function loadBillingConfig(env: Env): BillingConfig {
  // APP_STAGE=staging marks a hosted test server that runs with NODE_ENV=production.
  const live = env.NODE_ENV === 'production' && env.APP_STAGE !== 'staging';

  const testAccountIds = (env.BILLING_TEST_ACCOUNT_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  if (live && testAccountIds.length > 0) {
    throw new Error('BILLING_TEST_ACCOUNT_IDS is for staging only');
  }

  return { testAccountIds };
}
