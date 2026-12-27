import { dirname, join } from 'node:path';
import { GB, type CloudLimits } from './cloud/state.js';

/** Lowercase public DNS domain with at least two valid labels and an alphabetic TLD. */
const DOMAIN_RE = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;
/** RFC 5322 dot-atom local-part characters (no spaces, quotes, angle brackets or commas). */
const EMAIL_LOCAL_RE = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+$/;

/** Strict single-address check: no display names, angle brackets, or malformed/double-dot domains. */
function isPlainEmail(value: string): boolean {
  if (value.length < 3 || value.length > 254) return false;
  const parts = value.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts as [string, string];
  if (
    !local ||
    local.length > 64 ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..') ||
    !EMAIL_LOCAL_RE.test(local)
  ) {
    return false;
  }
  return domain.length <= 253 && DOMAIN_RE.test(domain.toLowerCase());
}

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
    sessionSecret: required(env, 'SESSION_SECRET'),
  };
}

/** A hosted test server runs with NODE_ENV=production and APP_STAGE=staging. */
const isLive = (env: Env) => env.NODE_ENV === 'production' && env.APP_STAGE !== 'staging';

/** Without the two keys, the credentials come from the role of the EC2 machine. */
export interface AwsConfig {
  region: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  sessionToken?: string;
}

export function loadAwsConfig(env: Env): AwsConfig {
  const region = required(env, 'AWS_REGION').trim();
  if (!/^[a-z]{2}-[a-z]+-\d+$/.test(region)) {
    throw new Error('AWS_REGION must be an AWS region such as us-east-1');
  }
  if (!env.AWS_ACCESS_KEY_ID !== !env.AWS_SECRET_ACCESS_KEY) {
    throw new Error('Set both AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY, or neither');
  }
  return {
    region,
    accessKeyId: env.AWS_ACCESS_KEY_ID || undefined,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY || undefined,
    sessionToken: env.AWS_SESSION_TOKEN || undefined,
  };
}

/** The key that encrypts stored sign-ins and database backups. */
export type TokenKeyConfig =
  | { key: Buffer }
  | { wrappedKey: string; kmsKeyId: string; aws: AwsConfig };

/** Live servers keep only a copy that AWS KMS has to unlock. */
export function loadTokenKeyConfig(env: Env): TokenKeyConfig {
  if (env.TOKEN_ENCRYPTION_KEY && env.TOKEN_ENCRYPTION_KEY_WRAPPED) {
    throw new Error('Set TOKEN_ENCRYPTION_KEY or TOKEN_ENCRYPTION_KEY_WRAPPED, not both');
  }
  if (env.TOKEN_ENCRYPTION_KEY_WRAPPED) {
    return {
      wrappedKey: env.TOKEN_ENCRYPTION_KEY_WRAPPED.trim(),
      kmsKeyId: required(env, 'KMS_KEY_ID').trim(),
      aws: loadAwsConfig(env),
    };
  }
  if (isLive(env)) {
    throw new Error('TOKEN_ENCRYPTION_KEY_WRAPPED is required in production (see deploy/README.md)');
  }
  return { key: Buffer.from(required(env, 'TOKEN_ENCRYPTION_KEY'), 'base64') };
}

export interface DatabaseBackupConfig {
  folder: string;
  /** Keeps a copy off this machine. */
  s3?: { bucket: string; aws: AwsConfig };
}

export function loadDatabaseBackupConfig(env: Env, databasePath: string): DatabaseBackupConfig {
  const bucket = env.BACKUP_S3_BUCKET?.trim();
  if (bucket && !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new Error('BACKUP_S3_BUCKET must be a bucket name: small letters, digits and hyphens');
  }
  // A lost machine would otherwise take every customer's link with it.
  if (!bucket && isLive(env)) throw new Error('BACKUP_S3_BUCKET is required in production');
  return {
    folder: env.BACKUP_DIR || join(dirname(databasePath), 'backups'),
    s3: bucket ? { bucket, aws: loadAwsConfig(env) } : undefined,
  };
}

/** Who runs Everkeep, as the public pages (/privacy, /terms, ...) name it. */
export interface CompanyDetails {
  name: string;
  address: string;
  /** Whose law the terms follow, for example "Delaware". */
  state: string;
  /** The year the company started. */
  since: string;
  /** Behind support@, privacy@ and abuse@. */
  emailDomain: string;
  /** The day the pages are published, as YYYY-MM-DD. */
  effectiveDate: string;
}

function isDay(value: string): boolean {
  const time = /^\d{4}-\d\d-\d\d$/.test(value) ? Date.parse(value) : NaN;
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

/**
 * While a detail is missing or wrong there is no `company`, and the public pages are
 * not published. A live server refuses to start: Ring and Google require the pages.
 */
export function loadCompanyDetails(env: Env): { company?: CompanyDetails; missing: string[] } {
  // A value in [brackets] is a blank from a draft that nobody filled in.
  const read = (name: string, valid = (value: string) => !/[[\]]/.test(value)) => {
    const value = env[name]?.trim();
    return value && valid(value) ? value : undefined;
  };
  const settings = {
    COMPANY_LEGAL_NAME: read('COMPANY_LEGAL_NAME'),
    COMPANY_POSTAL_ADDRESS: read('COMPANY_POSTAL_ADDRESS'),
    COMPANY_STATE: read('COMPANY_STATE'),
    COMPANY_SINCE_YEAR: read('COMPANY_SINCE_YEAR', (value) => /^(19|20)\d\d$/.test(value)),
    CONTACT_EMAIL_DOMAIN: read('CONTACT_EMAIL_DOMAIN', (value) => DOMAIN_RE.test(value)),
    PAGES_EFFECTIVE_DATE: read('PAGES_EFFECTIVE_DATE', isDay),
  };
  const missing = Object.entries(settings).flatMap(([name, value]) => (value ? [] : [name]));
  if (missing.length > 0) {
    if (isLive(env)) {
      throw new Error(`The public pages need a correct ${missing.join(', ')} in production`);
    }
    return { missing };
  }
  const company = {
    name: settings.COMPANY_LEGAL_NAME!,
    address: settings.COMPANY_POSTAL_ADDRESS!,
    state: settings.COMPANY_STATE!,
    since: settings.COMPANY_SINCE_YEAR!,
    emailDomain: settings.CONTACT_EMAIL_DOMAIN!,
    effectiveDate: settings.PAGES_EFFECTIVE_DATE!,
  };
  return { company, missing };
}

export interface BillingConfig {
  testAccountIds: string[];
}

export function loadBillingConfig(env: Env): BillingConfig {
  const testAccountIds = (env.BILLING_TEST_ACCOUNT_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  if (isLive(env) && testAccountIds.length > 0) {
    throw new Error('BILLING_TEST_ACCOUNT_IDS is for staging only');
  }

  return { testAccountIds };
}

/** Pairing and package delivery are opt-in. */
export function loadCompanionEnabled(env: Env): boolean {
  return env.COMPANION_ENABLED === 'true';
}

/** Optional folder containing prebuilt companion saver zips and `manifest.json`. */
export function loadCompanionPackagesDir(env: Env): string | undefined {
  const dir = env.COMPANION_PACKAGES_DIR?.trim();
  return dir || undefined;
}

export interface CloudConfig {
  /**
   * EVERKEEP_CLOUD_ENABLED. While false nothing is saved in the bucket and no screen names it,
   * but deletions that customers asked for still reach it.
   */
  enabled: boolean;
  bucket: string;
  /** Encrypts every clip in the bucket. */
  kmsKeyId: string;
  aws: AwsConfig;
  limits: CloudLimits;
}

/** Undefined without a bucket: Everkeep cloud, where we hold the video, is then not there. */
export function loadCloudConfig(env: Env): CloudConfig | undefined {
  const enabled = env.EVERKEEP_CLOUD_ENABLED === 'true';
  const bucket = (enabled ? required(env, 'CLOUD_S3_BUCKET') : env.CLOUD_S3_BUCKET)?.trim();
  if (!bucket) return undefined;
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new Error('CLOUD_S3_BUCKET must be a bucket name: small letters, digits and hyphens');
  }
  // Customers' video and our database copies have different rules for who may read and delete.
  if (bucket === env.BACKUP_S3_BUCKET?.trim()) {
    throw new Error('CLOUD_S3_BUCKET and BACKUP_S3_BUCKET must be two buckets');
  }

  const whole = (name: string, standard: number, min: number, max: number) => {
    const value = Number(env[name]?.trim() || standard);
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(`${name} must be a whole number from ${min} to ${max}`);
    }
    return value;
  };
  return {
    enabled,
    bucket,
    kmsKeyId: required(env, 'CLOUD_KMS_KEY_ID').trim(),
    aws: loadAwsConfig(env),
    limits: {
      bytesPerCamera: whole('CLOUD_MONTHLY_GB_PER_CAMERA', 20, 1, 1000) * GB,
      warnPercent: whole('CLOUD_WARN_PERCENT', 80, 1, 99),
      daysAfterPlan: whole('CLOUD_DAYS_AFTER_PLAN', 30, 1, 365),
    },
  };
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
  /** AWS SES v2, absent when using a local simulator. */
  ses?: AwsConfig & {
    endpoint: string;
    configurationSet?: string;
  };
  /** Local test simulator URL. Never permitted in production. */
  simulatorUrl?: string;
}

/**
 * Undefined until SES_FROM_EMAIL is set: outbound email sending stays disabled. A live
 * server needs it, because customers sign in with a code sent by email.
 */
export function loadEmailConfig(env: Env): EmailConfig | undefined {
  const fromEmail = env.SES_FROM_EMAIL?.trim();
  if (!fromEmail) {
    if (isLive(env)) {
      throw new Error('SES_FROM_EMAIL is required on a live server: sign-in codes are sent from it');
    }
    return undefined;
  }
  if (!isPlainEmail(fromEmail)) {
    throw new Error('SES_FROM_EMAIL must be one email address, such as hello@example.com');
  }

  const simulatorUrl = env.EMAIL_SIMULATOR_URL;
  if (env.NODE_ENV === 'production' && simulatorUrl) {
    throw new Error('EMAIL_SIMULATOR_URL cannot be set in production');
  }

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

  const aws = loadAwsConfig(env);
  return {
    fromEmail,
    fromName,
    companyName,
    postalAddress,
    ses: {
      ...aws,
      endpoint: `https://email.${aws.region}.amazonaws.com`,
      configurationSet: env.SES_CONFIGURATION_SET || undefined,
    },
  };
}
