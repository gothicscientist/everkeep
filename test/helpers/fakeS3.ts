/** An S3 bucket in memory: versions, delete markers and unfinished uploads included. */
import { createHash } from 'node:crypto';

interface Version {
  key: string;
  id: string;
  /** Undefined is a delete marker. */
  data?: Buffer;
  headers: Record<string, string>;
}

export function createFakeS3(bucket = 'everkeep-clips', { versioned = false, page = 1000 } = {}) {
  const host = `${bucket}.s3.us-east-2.amazonaws.com`;
  let versions: Version[] = [];
  const uploads = new Map<string, { key: string; parts: Buffer[]; headers: Record<string, string> }>();
  const calls: string[] = [];
  const state = {
    /** Answers instead of the bucket when it returns something. */
    fail: undefined as ((method: string, url: URL) => Response | undefined) | undefined,
  };
  let next = 1;

  const xml = (body: string) => new Response(body, { headers: { 'content-type': 'application/xml' } });
  const latest = (key: string) => versions.find((version) => version.key === key);
  const add = (key: string, data: Buffer | undefined, headers: Record<string, string>) => {
    if (!versioned) versions = versions.filter((version) => version.key !== key);
    versions.unshift({ key, id: versioned ? `v${next++}` : 'null', data, headers });
  };

  function answer(method: string, url: URL, headers: Record<string, string>, body: Buffer): Response {
    const key = decodeURIComponent(url.pathname.slice(1));
    const query = url.searchParams;
    const prefix = query.get('prefix') ?? '';
    if (method === 'GET' && query.has('versions')) {
      const found = versions.filter((version) => version.key.startsWith(prefix));
      const list = found.slice(0, page).map((version) => {
        const kind = version.data ? 'Version' : 'DeleteMarker';
        return `<${kind}><Key>${version.key}</Key><VersionId>${version.id}</VersionId></${kind}>`;
      });
      return xml(
        `<ListVersionsResult xmlns="s3"><IsTruncated>${found.length > page}</IsTruncated>${list.join('')}</ListVersionsResult>`,
      );
    }
    if (method === 'GET' && query.has('list-type')) {
      const folders = new Set(versions.map((version) => version.key.split('/').slice(0, 2).join('/')));
      const list = [...folders].map(
        (folder) => `<CommonPrefixes><Prefix>${folder}/</Prefix></CommonPrefixes>`,
      );
      return xml(
        `<ListBucketResult><Prefix>clips/</Prefix><IsTruncated>false</IsTruncated>${list.join('')}</ListBucketResult>`,
      );
    }
    if (method === 'GET' && query.has('uploads')) {
      const found = [...uploads].filter(([, upload]) => upload.key.startsWith(prefix));
      const list = found.map(
        ([id, upload]) => `<Upload><Key>${upload.key}</Key><UploadId>${id}</UploadId></Upload>`,
      );
      return xml(
        `<ListMultipartUploadsResult xmlns="s3"><IsTruncated>false</IsTruncated>${list.join('')}</ListMultipartUploadsResult>`,
      );
    }
    if (method === 'POST' && query.has('uploads')) {
      const id = `up+load/${next++}`;
      uploads.set(id, { key, parts: [], headers });
      return xml(`<InitiateMultipartUploadResult><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`);
    }
    const upload = uploads.get(query.get('uploadId') ?? '');
    if (query.has('uploadId')) {
      if (!upload) return new Response('', { status: 404 });
      if (method === 'PUT') {
        upload.parts[Number(query.get('partNumber')) - 1] = body;
        return new Response('', {
          headers: { etag: `"${createHash('md5').update(body).digest('hex')}"` },
        });
      }
      uploads.delete(query.get('uploadId')!);
      if (method === 'DELETE') return new Response(null, { status: 204 });
      add(upload.key, Buffer.concat(upload.parts), upload.headers);
      return xml('<CompleteMultipartUploadResult></CompleteMultipartUploadResult>');
    }
    if (method === 'PUT') {
      add(key, body, headers);
      return new Response('');
    }
    if (method === 'DELETE') {
      const id = query.get('versionId');
      if (id) versions = versions.filter((version) => version.key !== key || version.id !== id);
      else if (versioned) add(key, undefined, headers);
      else versions = versions.filter((version) => version.key !== key);
      return new Response(null, { status: 204 });
    }
    const data = latest(key)?.data;
    if (!data) return new Response(method === 'HEAD' ? null : '', { status: 404 });
    if (method === 'HEAD') {
      return new Response(null, { headers: { 'content-length': String(data.length) } });
    }
    const range = /^bytes=(\d+)-(\d+)$/.exec(headers.range ?? '');
    if (!range) return new Response(new Uint8Array(data));
    const part = data.subarray(Number(range[1]), Number(range[2]) + 1);
    return new Response(new Uint8Array(part), { status: 206 });
  }

  const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    if (url.host !== host) throw new Error(`Not the fake bucket: ${url.host}`);
    const method = init.method ?? 'GET';
    calls.push(`${method} ${decodeURIComponent(url.pathname)}${url.search}`);
    const headers = Object.fromEntries(new Headers(init.headers));
    const body = init.body ? Buffer.from(init.body as Uint8Array) : Buffer.alloc(0);
    return state.fail?.(method, url) ?? answer(method, url, headers, body);
  }) as typeof fetch;

  return {
    host,
    fetchImpl,
    calls,
    state,
    uploads,
    /** The files a customer could read now. */
    files: () =>
      new Map(
        [...new Set(versions.map((version) => version.key))].flatMap((key) => {
          const found = latest(key);
          return found?.data ? [[key, found] as const] : [];
        }),
      ),
    /** Everything held, hidden or not. */
    held: () => versions.length + uploads.size,
  };
}

export type FakeS3 = ReturnType<typeof createFakeS3>;
