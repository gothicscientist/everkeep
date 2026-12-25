export interface Config {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  /** Public origin of this server, without a trailing slash. */
  publicBaseUrl: string;
  /** Proxies in front of this server. 0 means clients connect directly. */
  trustedProxies: number;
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

  // Counted, never "trust all": a client could then invent its own address.
  const trustedProxies = Number(env.TRUSTED_PROXY_COUNT || 0);
  if (!Number.isInteger(trustedProxies) || trustedProxies < 0 || trustedProxies > 5) {
    throw new Error('TRUSTED_PROXY_COUNT must be a whole number from 0 to 5');
  }

  return { nodeEnv, port, publicBaseUrl: url.origin, trustedProxies };
}

/**
 * The database file. Without one everything is kept in memory and lost on
 * restart, which would silently unlink every customer.
 */
export function loadDatabasePath(env: Env): string {
  const path = env.DATABASE_PATH || ':memory:';
  if (env.NODE_ENV === 'production' && path === ':memory:') {
    throw new Error('DATABASE_PATH must name a file in production');
  }
  return path;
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

/**
 * The PC and NAS program. Off until Ring confirms that a certified app may have
 * one, so it has to be switched on deliberately.
 */
export function loadCompanionEnabled(env: Env): boolean {
  return env.COMPANION_ENABLED === 'true';
}

export interface DriveConfig {
  clientId: string;
  clientSecret: string;
  authUrl: string;
  tokenUrl: string;
  revokeUrl: string;
  apiBaseUrl: string;
}

/** Undefined until GOOGLE_CLIENT_ID is set: Google Drive is then not offered. */
export function loadDriveConfig(env: Env): DriveConfig | undefined {
  if (!env.GOOGLE_CLIENT_ID) return undefined;

  // Pointing Google calls somewhere else is for local simulators only.
  const simulator = env.GOOGLE_SIMULATOR_URL;
  if (env.NODE_ENV === 'production' && simulator) {
    throw new Error('GOOGLE_SIMULATOR_URL cannot be set in production');
  }

  return {
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: required(env, 'GOOGLE_CLIENT_SECRET'),
    authUrl: simulator ? `${simulator}/auth` : 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: simulator ? `${simulator}/token` : 'https://oauth2.googleapis.com/token',
    revokeUrl: simulator ? `${simulator}/revoke` : 'https://oauth2.googleapis.com/revoke',
    apiBaseUrl: simulator ?? 'https://www.googleapis.com',
  };
}

export interface EmailConfig {
  fromEmail: string;
  fromName: string;
  companyName: string;
  postalAddress: string;
  /** Real AWS SES v2 credentials, absent when using a local simulator. */
  ses?: {
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    sessionToken?: string;
    endpoint: string;
    configurationSet?: string;
  };
  /** Local test simulator URL. Never permitted in production. */
  simulatorUrl?: string;
}

/** Undefined until SES_FROM_EMAIL is set: outbound email sending stays disabled. */
export function loadEmailConfig(env: Env): EmailConfig | undefined {
  if (!env.SES_FROM_EMAIL) return undefined;

  const simulatorUrl = env.EMAIL_SIMULATOR_URL;
  if (env.NODE_ENV === 'production' && simulatorUrl) {
    throw new Error('EMAIL_SIMULATOR_URL cannot be set in production');
  }

  const fromEmail = env.SES_FROM_EMAIL.trim();
  const fromName = (env.SES_FROM_NAME ?? 'Everkeep').trim();
  const companyName = (env.COMPANY_LEGAL_NAME ?? 'Everkeep').trim();
  const postalAddress = (env.COMPANY_POSTAL_ADDRESS ?? '').trim();
  // US law (CAN-SPAM) wants a postal address in the monthly summary.
  if (env.NODE_ENV === 'production' && !postalAddress) {
    throw new Error('COMPANY_POSTAL_ADDRESS is required in production when email is on');
  }

  if (simulatorUrl) {
    return { fromEmail, fromName, companyName, postalAddress, simulatorUrl };
  }

  const region = required(env, 'AWS_REGION').trim();
  if (!/^[a-z]{2}-[a-z]+-\d+$/.test(region)) {
    throw new Error('AWS_REGION must be an AWS region such as us-east-1');
  }
  return {
    fromEmail,
    fromName,
    companyName,
    postalAddress,
    ses: {
      region,
      accessKeyId: required(env, 'AWS_ACCESS_KEY_ID'),
      secretAccessKey: required(env, 'AWS_SECRET_ACCESS_KEY'),
      sessionToken: env.AWS_SESSION_TOKEN || undefined,
      endpoint: `https://email.${region}.amazonaws.com`,
      configurationSet: env.SES_CONFIGURATION_SET || undefined,
    },
  };
}
