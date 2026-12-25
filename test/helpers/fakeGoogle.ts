/** An in-process stand-in for the Google sign-in and Drive calls used here. */
export interface FakeFile {
  id: string;
  name: string;
  parentId?: string;
  appProperties: Record<string, string>;
  data?: Buffer;
  trashed?: boolean;
}

interface Upload {
  file: FakeFile;
  total: number;
  received: Buffer;
}

export function createFakeGoogle() {
  const files = new Map<string, FakeFile>();
  const uploads = new Map<string, Upload>();
  const codes = new Map<string, string>();
  const revoked: string[] = [];
  let serial = 0;
  let withdrawn = false;
  let storageFull = false;
  let trashFails = false;
  let cutUploadAfter: number | undefined;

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
      const found = [...files.values()].filter(
        (file) => !file.trashed && file.appProperties[key] === value,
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
      files.set(id, { id, ...body, parentId: body.parents?.[0] });
      return json(200, { id });
    }
    if (url.pathname.startsWith('/drive/v3/files/') && method === 'GET') {
      const file = files.get(url.pathname.split('/').pop()!);
      if (!file || file.trashed || !file.data) return json(404, {});
      return new Response(new Uint8Array(file.data), {
        status: 200,
        headers: { 'Content-Type': 'video/mp4' },
      });
    }
    if (url.pathname.startsWith('/drive/v3/files/') && method === 'PATCH') {
      if (trashFails) return json(503, {});
      const file = files.get(url.pathname.split('/').pop()!);
      if (!file) return json(404, {});
      Object.assign(file, JSON.parse(init.body as string));
      return json(200, { id: file.id });
    }
    if (url.pathname.startsWith('/drive/v3/files/') && method === 'DELETE') {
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
          total: Number(headers['X-Upload-Content-Length']),
          received: Buffer.alloc(0),
        });
        url.searchParams.set('upload_id', id);
        return json(200, {}, { Location: url.toString() });
      }
      const upload = uploads.get(url.searchParams.get('upload_id') ?? '');
      if (!upload) return json(404, {});
      if (headers['Content-Range']?.startsWith('bytes */')) return resumeFrom(upload);

      const chunk = Buffer.from(await new Response(init.body).arrayBuffer());
      if (cutUploadAfter !== undefined) {
        upload.received = chunk.subarray(0, cutUploadAfter);
        cutUploadAfter = undefined;
        return json(503, {});
      }
      upload.received = Buffer.concat([upload.received, chunk]);
      if (upload.received.length !== upload.total) return resumeFrom(upload);
      files.set(upload.file.id, { ...upload.file, data: upload.received });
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
    /** Paths of what was moved to the trash itself; Google takes the contents along. */
    trashed() {
      return [...files.values()].filter((file) => file.trashed).map(pathOf);
    },
    cutNextUpload(afterBytes: number) {
      cutUploadAfter = afterBytes;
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
