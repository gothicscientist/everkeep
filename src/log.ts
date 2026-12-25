/**
 * Structured logs, one JSON object per line. Callers pass identifiers only: never
 * tokens, secrets, nonces, email addresses, request bodies or pre-signed URLs.
 * The redaction below is the safety net for when someone forgets.
 */
export type LogFields = Record<string, string | number | boolean>;

export interface Logger {
  info(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
}

const HIDDEN = '[redacted]';

const PRIVATE_FIELD =
  /token|secret|password|authorization|cookie|nonce|email|signature|apikey|key$|^(code|body|url|headers|address)$/i;

const PRIVATE_TEXT: [RegExp, string][] = [
  // Pre-signed links and sign-in links carry their secret after the "?".
  [/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/gi, `$1?${HIDDEN}`],
  // Relative URLs or query fragments can also carry codes, nonces or tokens.
  [
    /([?&](?:token|code|nonce|secret|sig|signature|state|email|password|key|access_token|refresh_token)=)[^&\s"'#]+/gi,
    `$1${HIDDEN}`,
  ],
  [/\b(Bearer|Basic|AWS4-HMAC-SHA256)\s+[^\s"',]+/gi, `$1 ${HIDDEN}`],
  [/[^\s@"'<>:=]+@[^\s@"'<>]+\.[a-z]{2,}/gi, HIDDEN],
  [/\bv1(\.[\w-]+){2,3}/g, HIDDEN], // our own signed or encrypted values
  [/\beyJ[\w-]+(\.[\w-]+)*/g, HIDDEN], // JSON web tokens
  [/\b(AKIA|ASIA)[A-Z0-9]{16}\b/g, HIDDEN],
  [/\b(ya29\.|GOCSPX-|1\/\/)[\w-]+/g, HIDDEN], // Google tokens and client secrets
];
/** Long random text. */
const RANDOM_TEXT = /[A-Za-z0-9+/_-]{40,}={0,2}/g;
/** The same between the slashes of an address, where an incident's id may stay readable. */
const RANDOM_SEGMENT = /[A-Za-z0-9+_-]{40,}={0,2}/g;

/** The values of the settings that are secrets, so they can be recognised anywhere. */
export function secretSettings(env: Record<string, string | undefined>): string[] {
  return Object.entries(env).flatMap(([name, value]) =>
    /SECRET|TOKEN|PASSWORD|_KEY/.test(name) && value && value.length >= 8 ? [value] : [],
  );
}

export interface LoggerOptions {
  /** Replaced wherever they appear. */
  secrets?: string[];
  write?: (line: string, level: 'info' | 'error') => void;
  now?: () => Date;
}

export function createLogger({
  secrets = [],
  write = (line, level) => (level === 'error' ? console.error(line) : console.log(line)),
  now = () => new Date(),
}: LoggerOptions = {}): Logger {
  const orderedSecrets = [...secrets].sort((a, b) => b.length - a.length);

  function clean(text: string, name = ''): string {
    let result = text;
    for (const secret of orderedSecrets) result = result.replaceAll(secret, HIDDEN);
    for (const [pattern, replacement] of PRIVATE_TEXT) {
      result = result.replace(pattern, replacement);
    }
    if (name.endsWith('Id')) return result; // Ring's identifiers are long
    return result.replace(name === 'path' ? RANDOM_SEGMENT : RANDOM_TEXT, HIDDEN);
  }

  function log(level: 'info' | 'error', message: string, fields: LogFields = {}): void {
    const safe = Object.entries(fields).map(([name, value]) => [
      name,
      PRIVATE_FIELD.test(name)
        ? HIDDEN
        : typeof value === 'string'
          ? clean(value, name)
          : value,
    ]);
    const line = { time: now().toISOString(), level, message: clean(message) };
    // The line again at the end: a field cannot pass itself off as one of these.
    write(JSON.stringify({ ...line, ...Object.fromEntries(safe), ...line }), level);
  }

  return {
    info: (message, fields) => log('info', message, fields),
    error: (message, fields) => log('error', message, fields),
  };
}

export const silentLogger: Logger = { info: () => {}, error: () => {} };
