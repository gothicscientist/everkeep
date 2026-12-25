/** The few Google Drive calls we make: find, make a folder, upload, delete. */
import { parseRetryAfterMs } from '../ring/http.js';

export class DriveError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly reason: string,
    readonly retryAfterMs?: number,
  ) {
    super(`Google Drive failed with status ${httpStatus} (${reason})`);
    this.name = 'DriveError';
  }

  get storageFull(): boolean {
    return this.reason === 'storageQuotaExceeded';
  }
}

export interface UploadInput {
  name: string;
  parentId: string;
  mimeType: string;
  appProperties: Record<string, string>;
  data: Buffer;
}

export interface DriveApiOptions {
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  maxDownloadBytes?: number;
}

const MAX_ATTEMPTS = 3;
const MAX_RESUMES = 3;
const MAX_WAIT_MS = 10_000;
const DEFAULT_MAX_DOWNLOAD_BYTES = 512 * 1024 * 1024;
const RATE_LIMIT_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded']);

const isTimeoutError = (error: unknown): boolean =>
  error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');

async function failure(response: Response, now: number): Promise<DriveError> {
  const body = (await response.json().catch(() => ({}))) as {
    error?: { errors?: { reason?: string }[] };
  };
  const retryAfterMs =
    response.status === 429 || response.status === 503
      ? parseRetryAfterMs(response.headers.get('retry-after'), now)
      : undefined;
  return new DriveError(response.status, body.error?.errors?.[0]?.reason ?? 'unknown', retryAfterMs);
}

async function readBounded(response: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    throw new DriveError(413, 'fileTooLarge');
  }
  if (!response.body) {
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length > maxBytes) throw new DriveError(413, 'fileTooLarge');
    return data;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new DriveError(413, 'fileTooLarge');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

export function createDriveApi(
  apiBaseUrl: string,
  doFetch: typeof fetch = fetch,
  options: DriveApiOptions = {},
) {
  const sleep = options.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));
  const now = options.now ?? Date.now;
  const maxDownloadBytes = options.maxDownloadBytes ?? DEFAULT_MAX_DOWNLOAD_BYTES;
  const expectedOrigin = new URL(apiBaseUrl).origin;

  function validateUploadSession(location: string | null): string {
    if (!location) throw new Error('Google Drive returned no upload session');
    let parsed: URL;
    try {
      parsed = new URL(location);
    } catch {
      throw new Error('Google Drive returned an unexpected upload session');
    }
    if (parsed.origin !== expectedOrigin || parsed.username || parsed.password || parsed.hash) {
      throw new Error('Google Drive returned an unexpected upload session');
    }
    return parsed.toString();
  }

  async function call(
    accessToken: string,
    url: string,
    init: RequestInit & { headers?: Record<string, string> } = {},
    timeoutMs = 30_000,
  ): Promise<Response> {
    return doFetch(url, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${accessToken}` },
      redirect: 'manual', // 308 means "resume", not "go elsewhere"
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  /** Retries 429, Drive rate-limit 403s, and (when idempotent) transient 5xx and network errors. */
  async function request(
    accessToken: string,
    url: string,
    init: RequestInit & { headers?: Record<string, string> } = {},
    { idempotent = true, timeoutMs = 30_000, accept404 = false } = {},
  ): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
      let response: Response;
      try {
        response = await call(accessToken, url, init, timeoutMs);
      } catch (error) {
        if (!idempotent || isTimeoutError(error) || attempt >= MAX_ATTEMPTS) throw error;
        await sleep(500 * 2 ** (attempt - 1));
        continue;
      }
      if (response.ok || (accept404 && response.status === 404)) return response;

      const at = now();
      const err = await failure(response, at);
      const retryable =
        err.httpStatus === 429 ||
        (err.httpStatus === 403 && RATE_LIMIT_REASONS.has(err.reason)) ||
        (idempotent && err.httpStatus >= 500);
      if (!retryable || attempt >= MAX_ATTEMPTS) throw err;

      const waitMs = err.retryAfterMs ?? 500 * 2 ** (attempt - 1);
      if (waitMs > MAX_WAIT_MS) throw err;
      await sleep(waitMs);
    }
  }

  async function idFrom(response: Response): Promise<string> {
    const { id } = (await response.json()) as { id?: unknown };
    if (typeof id !== 'string') throw new Error('Google Drive returned no file id');
    return id;
  }

  return {
    /** Finds one of our own files by the marker we put on it. */
    async find(accessToken: string, key: string, value: string): Promise<string | undefined> {
      const url = new URL(`${apiBaseUrl}/drive/v3/files`);
      url.search = new URLSearchParams({
        q: `appProperties has { key='${key}' and value='${value}' } and trashed = false`,
        fields: 'files(id)',
      }).toString();
      const response = await request(accessToken, url.toString());
      const { files } = (await response.json()) as {
        files?: { id?: string }[];
      };
      return files?.[0]?.id;
    },

    async createFolder(
      accessToken: string,
      name: string,
      parentId: string | undefined,
      appProperties: Record<string, string>,
    ): Promise<string> {
      const response = await request(
        accessToken,
        `${apiBaseUrl}/drive/v3/files`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            mimeType: 'application/vnd.google-apps.folder',
            parents: parentId ? [parentId] : undefined,
            appProperties,
          }),
        },
        { idempotent: false },
      );
      return idFrom(response);
    },

    /** Resumable upload: after a dropped connection only the missing bytes are sent. */
    async upload(accessToken: string, input: UploadInput): Promise<string> {
      const total = input.data.length;
      const start = await request(
        accessToken,
        `${apiBaseUrl}/upload/drive/v3/files?uploadType=resumable`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Type': input.mimeType,
            'X-Upload-Content-Length': String(total),
          },
          body: JSON.stringify({
            name: input.name,
            parents: [input.parentId],
            appProperties: input.appProperties,
          }),
        },
        { idempotent: false },
      );
      const session = validateUploadSession(start.headers.get('location'));

      let offset = 0;
      for (let attempt = 0; ; attempt++) {
        let response: Response | undefined;
        try {
          response = await call(
            accessToken,
            session,
            {
              method: 'PUT',
              headers: offset ? { 'Content-Range': `bytes ${offset}-${total - 1}/${total}` } : {},
              body: new Uint8Array(input.data.subarray(offset)),
            },
            10 * 60_000,
          );
        } catch (error) {
          if (attempt >= MAX_RESUMES) throw error;
        }
        if (response?.status === 200 || response?.status === 201) return idFrom(response);
        if (
          response &&
          response.status !== 308 &&
          response.status !== 429 &&
          response.status < 500
        ) {
          throw await failure(response, now());
        }
        if (attempt >= MAX_RESUMES) {
          if (response) throw await failure(response, now());
          throw new DriveError(0, 'upload_incomplete');
        }
        if (response?.status !== 308) {
          const retryAfterMs =
            response && (response.status === 429 || response.status === 503)
              ? parseRetryAfterMs(response.headers.get('retry-after'), now())
              : undefined;
          const waitMs = retryAfterMs ?? 250 * 2 ** attempt;
          if (waitMs > MAX_WAIT_MS) {
            if (response) throw await failure(response, now());
            throw new DriveError(0, 'upload_incomplete');
          }
          await sleep(waitMs);
        }

        // Ask how far it got.
        let status: Response;
        try {
          status = await call(accessToken, session, {
            method: 'PUT',
            headers: { 'Content-Range': `bytes */${total}` },
          });
        } catch (error) {
          if (isTimeoutError(error) || attempt >= MAX_RESUMES) throw error;
          await sleep(250 * 2 ** attempt);
          continue;
        }
        if (status.status === 200 || status.status === 201) return idFrom(status);
        if (status.status === 429 || status.status >= 500) {
          if (attempt >= MAX_RESUMES) throw await failure(status, now());
          const retryAfterMs = parseRetryAfterMs(status.headers.get('retry-after'), now());
          const waitMs = retryAfterMs ?? 250 * 2 ** attempt;
          if (waitMs > MAX_WAIT_MS) throw await failure(status, now());
          await status.body?.cancel();
          await sleep(waitMs);
          continue;
        }
        if (status.status !== 308) throw await failure(status, now());
        const received = /bytes=0-(\d+)/.exec(status.headers.get('range') ?? '');
        offset = received ? Number(received[1]) + 1 : 0;
      }
    },

    /** Google empties the trash after 30 days. Until then the customer can restore it. */
    async trash(accessToken: string, fileId: string): Promise<void> {
      await request(
        accessToken,
        `${apiBaseUrl}/drive/v3/files/${encodeURIComponent(fileId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trashed: true }),
        },
        { idempotent: false, accept404: true },
      );
    },

    /** Downloads one of our own files by id. Returns undefined when gone (404). */
    async download(accessToken: string, fileId: string): Promise<Buffer | undefined> {
      const response = await request(
        accessToken,
        `${apiBaseUrl}/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
        { method: 'GET' },
        { timeoutMs: 10 * 60_000, accept404: true },
      );
      if (response.status === 404) return undefined;
      return readBounded(response, maxDownloadBytes);
    },

    /** Permanent, and only possible for files we created. Already gone counts as done. */
    async delete(accessToken: string, fileId: string): Promise<void> {
      await request(
        accessToken,
        `${apiBaseUrl}/drive/v3/files/${encodeURIComponent(fileId)}`,
        { method: 'DELETE' },
        { accept404: true },
      );
    },
  };
}

export type DriveApi = ReturnType<typeof createDriveApi>;
