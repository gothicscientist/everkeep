/**
 * Outbound calls to Ring. Every request carries the User-Agent and
 * Hardware_Id headers; Ring's firewall answers 406 without them.
 */
export class RingApiError extends Error {
  constructor(
    readonly operation: string,
    readonly httpStatus: number,
  ) {
    super(`Ring ${operation} failed with status ${httpStatus}`);
    this.name = 'RingApiError';
  }
}

export interface RingHttpOptions {
  userAgent: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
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

export function createRingHttp(options: RingHttpOptions) {
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));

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

    for (let attempt = 1; ; attempt++) {
      const response = await doFetch(request.url, {
        method: request.method,
        headers,
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(request.timeoutMs ?? 15_000),
      });

      // 429 means Ring did not act, so any method may retry. A 5xx is only
      // retried for reads: a repeated write could spend a one-time code or nonce.
      const retryable =
        response.status === 429 || (response.status >= 500 && request.method === 'GET');
      if (!retryable || attempt === MAX_ATTEMPTS) return response;

      const retryAfter = Number(response.headers.get('retry-after'));
      const waitMs = retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** (attempt - 1);
      if (waitMs > MAX_WAIT_MS) return response;
      await sleep(waitMs);
    }
  };
}

export type RingFetch = ReturnType<typeof createRingHttp>;
