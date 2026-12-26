/**
 * Outbound calls to Ring. Every request carries the User-Agent and
 * Hardware_Id headers; Ring's firewall answers 406 without them.
 */
import type { Logger } from '../log.js';

/** The words we act on when Ring refuses a token request. Nothing else of its answer is kept. */
const OAUTH_ERRORS = ['invalid_grant', 'invalid_client', 'unauthorized_client'] as const;
export type OAuthError = (typeof OAUTH_ERRORS)[number];

export const knownOAuthError = (value: unknown): OAuthError | undefined =>
  OAUTH_ERRORS.find((known) => known === value);

export class RingApiError extends Error {
  constructor(
    readonly operation: string,
    readonly httpStatus: number,
    /** Milliseconds Ring asked us to wait (from Retry-After), when given. */
    readonly retryAfterMs?: number,
    /** Only for token requests, and only when Ring gave a word we know. */
    readonly oauthError?: OAuthError,
  ) {
    super(`Ring ${operation} failed with status ${httpStatus}`);
    this.name = 'RingApiError';
  }
}

/**
 * What Ring refused in a code exchange: the code, or our client ID and secret. Ring's docs tell
 * them apart by 400 and 401, but the live server answers 401 to both, so its word goes first.
 */
export function refusedInExchange(error: RingApiError): 'code' | 'keys' | undefined {
  if (error.oauthError) return error.oauthError === 'invalid_grant' ? 'code' : 'keys';
  if (error.httpStatus === 400) return 'code';
  return error.httpStatus === 401 ? 'keys' : undefined;
}

export interface RingHttpOptions {
  userAgent: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  logger?: Logger;
  now?: () => number;
  /** From 0 up to 1. For tests. */
  random?: () => number;
}

export interface RingRequest {
  operation: string;
  method: 'GET' | 'POST' | 'PATCH';
  url: string;
  hardwareId: string;
  accessToken?: string;
  form?: Record<string, string>;
  json?: unknown;
  /** Covers the whole response, body included. Defaults to 15 seconds. */
  timeoutMs?: number;
}

const MAX_ATTEMPTS = 3;
/** A longer Retry-After is left to the caller's queue instead of holding the request. */
const MAX_WAIT_MS = 10_000;
/** Cap parsed Retry-After so a bad header cannot stall background queues forever. */
const MAX_RETRY_AFTER_MS = 15 * 60_000;

/**
 * Up to a second on top of the wait after a 429, so that requests which were refused together
 * do not all come back together. Never less than Ring asked for.
 */
export const jitterMs = (random: () => number = Math.random): number => Math.floor(random() * 1000);

/** Parses an RFC 9110 Retry-After header (delta-seconds or HTTP-date) into milliseconds. */
export function parseRetryAfterMs(header: string | null, now = Date.now()): number | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  if (!trimmed) return undefined;
  const seconds = Number(trimmed);
  let waitMs: number;
  if (Number.isFinite(seconds)) {
    waitMs = Math.ceil(seconds * 1000);
  } else {
    const until = Date.parse(trimmed);
    if (!Number.isFinite(until)) return undefined;
    waitMs = until - now;
  }
  if (waitMs <= 0) return undefined;
  return Math.min(waitMs, MAX_RETRY_AFTER_MS);
}

export function createRingHttp(options: RingHttpOptions) {
  /** Ring counts requests for all accounts together, so one 429 is about every request. */
  let limitedUntil = 0;
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));
  const now = options.now ?? Date.now;

  return async function ringFetch(request: RingRequest): Promise<Response> {
    const headers: Record<string, string> = {
      'User-Agent': options.userAgent,
      Hardware_Id: request.hardwareId,
    };
    if (request.accessToken) headers.Authorization = `Bearer ${request.accessToken}`;

    let body: string | undefined;
    if (request.form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(request.form).toString();
    } else if (request.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(request.json);
    }

    let waitedUntil = 0;
    for (let attempt = 1; ; attempt++) {
      // More requests while Ring refuses them only make the wait longer. Requests for tokens
      // are not held: they go to another server, and a customer may be waiting for one.
      // Re-checked on each attempt so retries and wakeups honor a newer 429 from another worker.
      for (let holds = 0; request.accessToken; holds++) {
        const at = now();
        if (limitedUntil <= Math.max(at, waitedUntil)) break;
        const heldMs = limitedUntil - at;
        if (heldMs > MAX_WAIT_MS || holds >= MAX_ATTEMPTS) {
          return new Response(null, {
            status: 429,
            headers: { 'Retry-After': String(Math.ceil(heldMs / 1000)) },
          });
        }
        waitedUntil = limitedUntil;
        await sleep(heldMs + jitterMs(options.random));
      }

      let response: Response;
      try {
        response = await doFetch(request.url, {
          method: request.method,
          headers,
          body,
          redirect: 'manual',
          signal: AbortSignal.timeout(request.timeoutMs ?? 15_000),
        });
      } catch (error) {
        const isTimeout =
          error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
        if (request.method !== 'GET' || isTimeout || attempt === MAX_ATTEMPTS) throw error;
        await sleep(1000 * 2 ** (attempt - 1));
        continue;
      }

      // 406 is a Ring WAF/IP block and is not retryable; log loudly so alarms fire.
      if (response.status === 406) {
        options.logger?.error('ring request blocked', {
          operation: request.operation,
          status: 406,
        });
        return response;
      }

      // 429 means Ring did not act, so any method may retry. A 5xx is only
      // retried for reads: a repeated write could spend a one-time code or nonce.
      const retryable =
        response.status === 429 || (response.status >= 500 && request.method === 'GET');
      const at = now();
      const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'), at);
      const waitMs = retryAfterMs ?? 1000 * 2 ** (attempt - 1);
      if (response.status === 429 && request.accessToken) {
        limitedUntil = Math.max(limitedUntil, at + waitMs);
      }
      if (!retryable || attempt === MAX_ATTEMPTS) return response;

      if (waitMs > MAX_WAIT_MS) return response;
      await response.body?.cancel();
      waitedUntil = Math.max(waitedUntil, at + waitMs);
      await sleep(waitMs + (response.status === 429 ? jitterMs(options.random) : 0));
    }
  };
}

export type RingFetch = ReturnType<typeof createRingHttp>;
