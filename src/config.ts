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
