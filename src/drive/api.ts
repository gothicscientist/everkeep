/** The few Google Drive calls we make: find, make a folder, upload, delete. */

export class DriveError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly reason: string,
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

const MAX_RESUMES = 3;

async function failure(response: Response): Promise<DriveError> {
  const body = (await response.json().catch(() => ({}))) as {
    error?: { errors?: { reason?: string }[] };
  };
  return new DriveError(response.status, body.error?.errors?.[0]?.reason ?? 'unknown');
}

export function createDriveApi(apiBaseUrl: string, doFetch: typeof fetch = fetch) {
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
      const response = await call(accessToken, url.toString());
      if (!response.ok) throw await failure(response);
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
      const response = await call(accessToken, `${apiBaseUrl}/drive/v3/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          mimeType: 'application/vnd.google-apps.folder',
          parents: parentId ? [parentId] : undefined,
          appProperties,
        }),
      });
      if (!response.ok) throw await failure(response);
      return idFrom(response);
    },

    /** Resumable upload: after a dropped connection only the missing bytes are sent. */
    async upload(accessToken: string, input: UploadInput): Promise<string> {
      const total = input.data.length;
      const start = await call(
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
      );
      if (!start.ok) throw await failure(start);
      const session = start.headers.get('location');
      if (!session) throw new Error('Google Drive returned no upload session');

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
        if (response && response.status < 500 && response.status !== 308) {
          throw await failure(response);
        }
        if (attempt >= MAX_RESUMES) {
          throw new DriveError(response?.status ?? 0, 'upload_incomplete');
        }

        // Ask how far it got.
        const status = await call(accessToken, session, {
          method: 'PUT',
          headers: { 'Content-Range': `bytes */${total}` },
        });
        if (status.status === 200 || status.status === 201) return idFrom(status);
        if (status.status !== 308) throw await failure(status);
        const received = /bytes=0-(\d+)/.exec(status.headers.get('range') ?? '');
        offset = received ? Number(received[1]) + 1 : 0;
      }
    },

    /** Google empties the trash after 30 days. Until then the customer can restore it. */
    async trash(accessToken: string, fileId: string): Promise<void> {
      const response = await call(
        accessToken,
        `${apiBaseUrl}/drive/v3/files/${encodeURIComponent(fileId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trashed: true }),
        },
      );
      if (!response.ok && response.status !== 404) throw await failure(response);
    },

    /** Downloads one of our own files by id. Returns undefined when gone (404). */
    async download(accessToken: string, fileId: string): Promise<Buffer | undefined> {
      const response = await call(
        accessToken,
        `${apiBaseUrl}/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
        { method: 'GET' },
        10 * 60_000,
      );
      if (response.status === 404) return undefined;
      if (!response.ok) throw await failure(response);
      return Buffer.from(await response.arrayBuffer());
    },

    /** Permanent, and only possible for files we created. Already gone counts as done. */
    async delete(accessToken: string, fileId: string): Promise<void> {
      const response = await call(
        accessToken,
        `${apiBaseUrl}/drive/v3/files/${encodeURIComponent(fileId)}`,
        { method: 'DELETE' },
      );
      if (!response.ok && response.status !== 404) throw await failure(response);
    },
  };
}

export type DriveApi = ReturnType<typeof createDriveApi>;
