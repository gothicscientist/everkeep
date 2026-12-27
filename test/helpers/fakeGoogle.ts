/** An in-process stand-in for the Google sign-in and Drive calls used here. */
import { createHash } from 'node:crypto';

export interface FakeFile {
  id: string;
  name: string;
  parentId?: string;
  appProperties: Record<string, string>;
  data?: Buffer;
  trashed?: boolean;
  /** Google knows no checksum for this file. */
  noHash?: boolean;
  /** Google tells about the file but does not hand it out. */
  refused?: boolean;
  /** Google starts to answer and then says nothing more. */
  silent?: boolean;
  /** Shared with the customer by somebody else. */
  notOwned?: boolean;
  createdAt?: number;
}

/** One request for the content of a file. */
export interface FakeDownload {
  id: string;
  range?: string;
  /** Bytes that were taken so far. */
  taken: number;
  /** False once the reader has everything, or has given up. */
  open: boolean;
}

interface Upload {
  file: FakeFile;
  /** Unknown until the last part, when the sender did not say. */
  total?: number;
  received: Buffer;
  /** The size of each request that brought bytes. */
  parts: number[];
}

export function createFakeGoogle({ now = Date.now }: { now?: () => number } = {}) {
  const files = new Map<string, FakeFile>();
  const uploads = new Map<string, Upload>();
  const codes = new Map<string, string>();
  const revoked: string[] = [];
  let serial = 0;
  let withdrawn = false;
  let storageFull = false;
  let trashFails = false;
  let topHidden = false;
  let clock = now;
  let onTrash: ((id: string) => void | Promise<void>) | undefined;
  const deleted: string[] = [];
  const lookedUp: string[] = [];
  let cutUploadAfter: number | undefined;
  const cutDownloadsAfter: number[] = [];
  const downloads: FakeDownload[] = [];

  /** Hands out the content only as fast as it is taken, like a network does. */
  function content(file: FakeFile, range: string | undefined, signal?: AbortSignal | null) {
    const [, from = '0', to] = /^bytes=(\d+)-(\d+)$/.exec(range ?? '') ?? [];
    const data = file.data!.subarray(Number(from), to === undefined ? undefined : Number(to) + 1);
    const cut = cutDownloadsAfter.shift();
    const download: FakeDownload = { id: file.id, range, taken: 0, open: true };
    downloads.push(download);
    const body = new ReadableStream<Uint8Array>(
      {
        start(controller) {
          signal?.addEventListener('abort', () => {
            if (download.open) controller.error(signal.reason);
            download.open = false;
          });
        },
        pull(controller) {
          if (file.silent) return new Promise<void>(() => {});
          const end = Math.min(download.taken + 64 * 1024, cut ?? data.length, data.length);
          if (end > download.taken) {
            controller.enqueue(new Uint8Array(data.subarray(download.taken, end)));
            download.taken = end;
            return;
          }
          download.open = false;
          if (cut === undefined) controller.close();
          else controller.error(new TypeError('terminated'));
        },
        cancel() {
          download.open = false;
        },
      },
      { highWaterMark: 0 },
    );
    return new Response(body, {
      status: range ? 206 : 200,
      headers: { 'Content-Type': 'video/mp4' },
    });
  }

  const json = (status: number, body: unknown, headers?: Record<string, string>) =>
    Response.json(body, { status, headers });

  const resumeFrom = (upload: Upload) =>
    new Response(null, {
      status: 308,
      headers: upload.received.length ? { Range: `bytes=0-${upload.received.length - 1}` } : {},
    });

  const fakeFetch = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const method = init.method ?? 'GET';
    const headers = { ...(init.headers as Record<string, string>) };

    if (url.pathname === '/token') {
      const form = new URLSearchParams(init.body as string);
      const isCode = form.get('grant_type') === 'authorization_code';
      const scope = isCode ? codes.get(form.get('code') ?? '') : 'granted-before';
      if (scope === undefined || (!isCode && withdrawn)) {
        return json(400, { error: 'invalid_grant' });
      }
      if (isCode) withdrawn = false; // allowed again
      serial += 1;
      return json(200, {
        access_token: `google-access-${serial}`,
        expires_in: 3599,
        scope,
        ...(isCode && { refresh_token: `google-refresh-${serial}` }),
      });
    }
    if (url.pathname === '/revoke') {
      revoked.push(new URLSearchParams(init.body as string).get('token') ?? '');
      return json(200, {});
    }
    if (!headers.Authorization?.startsWith('Bearer google-access-')) return json(401, {});

    if (url.pathname === '/drive/v3/files' && method === 'GET') {
      const [, key = '', value] =
        /key='([^']+)' and value='([^']+)'/.exec(url.searchParams.get('q') ?? '') ?? [];
      const atTop = url.searchParams.get('q')?.includes("'root' in parents") === true;
      const found = [...files.values()].filter(
        (file) =>
          !file.trashed &&
          file.appProperties[key] === value &&
          (!atTop || (!file.parentId && !topHidden)),
      );
      return json(200, { files: found.map(({ id }) => ({ id })) });
    }
    if (url.pathname === '/drive/v3/files' && method === 'POST') {
      const body = JSON.parse(init.body as string) as {
        name: string;
        parents?: string[];
        appProperties: Record<string, string>;
      };
      const id = `folder-${(serial += 1)}`;
      files.set(id, { id, ...body, parentId: body.parents?.[0], createdAt: clock() });
      return json(200, { id });
    }
    if (url.pathname.startsWith('/drive/v3/files/') && method === 'GET') {
      const file = files.get(url.pathname.split('/').pop()!);
      const fields = url.searchParams.get('fields') ?? '';
      if (file && fields.includes('ownedByMe')) {
        lookedUp.push(file.id);
        const inTrash = (at?: FakeFile): boolean =>
          at !== undefined && (at.trashed === true || inTrash(files.get(at.parentId ?? '')));
        return json(
          200,
          {
            name: file.name,
            trashed: inTrash(file),
            ownedByMe: !file.notOwned,
            parents: file.parentId ? [file.parentId] : [],
            appProperties: file.appProperties,
            createdTime: new Date(file.createdAt ?? clock()).toISOString(),
            ...(file.data && { size: String(file.data.length) }),
            ...(file.data &&
              !file.noHash && {
                sha256Checksum: createHash('sha256').update(file.data).digest('hex'),
              }),
          },
          { Date: new Date(clock()).toUTCString() },
        );
      }
      if (!file || file.trashed || !file.data) return json(404, {});
      if (url.searchParams.get('alt') === 'media') {
        if (file.refused) {
          return json(403, { error: { errors: [{ reason: 'cannotDownloadAbusiveFile' }] } });
        }
        return content(file, headers.Range, init.signal);
      }
      return json(200, {
        size: String(file.data.length),
        ...(!file.noHash && {
          sha256Checksum: createHash('sha256').update(file.data).digest('hex'),
        }),
      });
    }
    if (url.pathname.startsWith('/drive/v3/files/') && method === 'PATCH') {
      if (trashFails) return json(503, {});
      const file = files.get(url.pathname.split('/').pop()!);
      if (!file) return json(404, {});
      await onTrash?.(file.id);
      Object.assign(file, JSON.parse(init.body as string));
      return json(200, { id: file.id });
    }
    if (url.pathname.startsWith('/drive/v3/files/') && method === 'DELETE') {
      deleted.push(url.pathname);
      return new Response(null, {
        status: files.delete(url.pathname.split('/').pop()!) ? 204 : 404,
      });
    }

    if (url.pathname === '/upload/drive/v3/files') {
      if (method === 'POST') {
        if (storageFull) {
          return json(403, { error: { errors: [{ reason: 'storageQuotaExceeded' }] } });
        }
        const body = JSON.parse(init.body as string) as {
          name: string;
          parents: string[];
          appProperties: Record<string, string>;
        };
        const id = `file-${(serial += 1)}`;
        uploads.set(id, {
          file: { id, ...body, parentId: body.parents[0] },
          total: headers['X-Upload-Content-Length']
            ? Number(headers['X-Upload-Content-Length'])
            : undefined,
          received: Buffer.alloc(0),
          parts: [],
        });
        url.searchParams.set('upload_id', id);
        return json(200, {}, { Location: url.toString() });
      }
      const upload = uploads.get(url.searchParams.get('upload_id') ?? '');
      if (!upload) return json(404, {});
      if (headers['Content-Range']?.startsWith('bytes */')) return resumeFrom(upload);

      const chunk = Buffer.from(await new Response(init.body).arrayBuffer());
      upload.parts.push(chunk.length);
      const [, start, size] = /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(headers['Content-Range'] ?? '') ?? [];
      if (Number(start ?? 0) !== upload.received.length) return json(400, {});
      // Without a range, it is the whole file.
      if (size !== '*') upload.total ??= Number(size ?? chunk.length);
      // Google takes any size only as the last part.
      if (size === '*' && chunk.length % (256 * 1024) !== 0) return json(400, {});
      if (cutUploadAfter !== undefined) {
        upload.received = Buffer.concat([upload.received, chunk.subarray(0, cutUploadAfter)]);
        cutUploadAfter = undefined;
        return json(503, {});
      }
      upload.received = Buffer.concat([upload.received, chunk]);
      if (upload.received.length !== upload.total) return resumeFrom(upload);
      files.set(upload.file.id, { ...upload.file, data: upload.received, createdAt: clock() });
      return json(200, { id: upload.file.id });
    }
    return json(404, {});
  };

  const pathOf = (file: FakeFile): string => {
    const parent = file.parentId ? files.get(file.parentId) : undefined;
    return parent ? `${pathOf(parent)}/${file.name}` : file.name;
  };

  return {
    fetch: fakeFetch as typeof fetch,
    revoked,
    addCode(code: string, scope = 'https://www.googleapis.com/auth/drive.file') {
      codes.set(code, scope);
    },
    /** The customer removes our access in their Google account. */
    withdrawAccess() {
      withdrawn = true;
    },
    setStorageFull(full: boolean) {
      storageFull = full;
    },
    setTrashFails(fails: boolean) {
      trashFails = fails;
    },
    /** Google does not tell this app what is directly in My Drive. */
    hideTop(hidden = true) {
      topHidden = hidden;
    },
    /** What time it is for Google. */
    setClock(next: () => number) {
      clock = next;
    },
    /** Runs while a file is on its way to the trash. Throw to lose the connection there. */
    onTrash(action: typeof onTrash) {
      onTrash = action;
    },
    /** What was deleted for good. */
    deleted,
    /** What was looked at closely before a removal. */
    lookedUp,
    file: (id: string) => files.get(id),
    /** Paths of what was moved to the trash itself; Google takes the contents along. */
    trashed() {
      return [...files.values()].filter((file) => file.trashed).map(pathOf);
    },
    cutNextUpload(afterBytes: number) {
      cutUploadAfter = afterBytes;
    },
    /** Loses the connection of the next downloads after so many bytes, one number for each. */
    cutNextDownloads(...afterBytes: number[]) {
      cutDownloadsAfter.push(...afterBytes);
    },
    downloads,
    /** Every upload that was started, also those that never became a file. */
    uploads: () => [...uploads.values()].map(({ file, parts }) => ({ name: file.name, parts })),
    putFile(file: FakeFile) {
      files.set(file.id, file);
    },
    /** Saved videos with their folder path. */
    videos() {
      return [...files.values()]
        .filter((file) => file.data)
        .map((file) => ({ path: pathOf(file), data: file.data! }));
    },
    /** Test helper to simulate a file missing or modified in Drive after save. */
    setFileData(id: string, data: Buffer | undefined) {
      const file = files.get(id);
      if (!file) return;
      if (data === undefined) files.delete(id);
      else file.data = data;
    },
    folders() {
      return [...files.values()].filter((file) => !file.data).map(pathOf);
    },
  };
}
