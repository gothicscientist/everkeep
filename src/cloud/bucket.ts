/**
 * The bucket behind Everkeep cloud: AWS S3 now. Everything else talks to `ClipBucket`, so
 * another store that speaks S3 can replace it. Objects are private and encrypted with our own
 * KMS key; the only way to read one from outside is a short signed link.
 */
import { createHash } from 'node:crypto';
import { createAwsCredentials } from '../aws/credentials.js';
import { presignS3Get, signAwsV4 } from '../aws/sign.js';
import type { AwsConfig } from '../config.js';
import { inPieces } from '../drive/api.js';
import { parseRetryAfterMs } from '../ring/http.js';

const TIMEOUT_MS = 2 * 60_000;
const MAX_ATTEMPTS = 3;
const MAX_RETRY_WAIT_MS = 5_000;
const LINK_SECONDS = 5 * 60;
/** Read in pieces, so a slow download never holds one long request open. */
const READ_BYTES = 8 * 1024 * 1024;
const DELETES_AT_ONCE = 8;
const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
/** One customer's folder, or one file in it. Nothing shorter can ever be deleted. */
const DELETABLE = new RegExp(`^clips/${UUID}/(?:${UUID}\\.mp4)?$`);
const FILE = new RegExp(`^clips/${UUID}/${UUID}\\.mp4$`);

export class BucketError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfterMs?: number,
  ) {
    super(`The clip bucket answered ${status}`);
    this.name = 'BucketError';
  }
}

export interface Purged {
  /** Files, with their old versions and delete markers. */
  objects: number;
  /** Uploads that were never finished. */
  uploads: number;
}

export interface ClipBucket {
  put(key: string, data: Buffer): Promise<void>;
  /** For a file too large to hold in memory. Each part but the last is at least 5 MB. */
  putParts(key: string, parts: AsyncIterable<Buffer>): Promise<void>;
  /** The size in bytes. Undefined when the file is not there. */
  size(key: string): Promise<number | undefined>;
  /** `bytes` is the size of the whole file. */
  read(key: string, bytes: number, stop?: AbortSignal): AsyncGenerator<Buffer>;
  /** Works for 5 minutes. `download` is the file name to save it under. */
  link(key: string, download?: string): Promise<string>;
  /** The folders of all customers. */
  folders(): Promise<string[]>;
  /** Deletes for good everything at `prefix`: a file, or a folder that ends in "/". */
  purge(prefix: string): Promise<Purged>;
}

export interface ClipBucketOptions {
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const unescapeXml = (text: string) =>
  text.replace(/&(lt|gt|quot|apos|amp);/g, (_, name: string) =>
    name === 'lt' ? '<' : name === 'gt' ? '>' : name === 'quot' ? '"' : name === 'apos' ? "'" : '&',
  );

const field = (xml: string, name: string): string => {
  const text = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1];
  if (text === undefined) throw new Error(`The clip bucket's list has no ${name}`);
  return unescapeXml(text);
};

export function createClipBucket(
  { bucket, kmsKeyId, aws }: { bucket: string; kmsKeyId: string; aws: AwsConfig },
  fetchImpl: typeof fetch = fetch,
  options: ClipBucketOptions = {},
): ClipBucket {
  const sleep = options.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));
  const now = options.now ?? Date.now;
  const credentials = createAwsCredentials(aws, fetchImpl, now);
  const host = `https://${bucket}.s3.${aws.region}.amazonaws.com/`;
  const encryption = {
    'x-amz-server-side-encryption': 'aws:kms',
    'x-amz-server-side-encryption-aws-kms-key-id': kmsKeyId,
    // One KMS call covers many clips, instead of one for each.
    'x-amz-server-side-encryption-bucket-key-enabled': 'true',
  };

  interface Ask {
    body?: Buffer | string;
    contentType?: string;
    amzHeaders?: Record<string, string>;
    range?: string;
    signal?: AbortSignal;
  }

  /** Answers with any status below 500 except "slow down"; those are tried again. */
  async function request(method: string, path: string, ask: Ask = {}): Promise<Response> {
    const url = host + path;
    const body = ask.body ?? '';
    const video = typeof ask.body === 'object' ? ask.body : undefined;
    const sha256 = createHash('sha256').update(body).digest('hex');
    for (let attempt = 1; ; attempt++) {
      const at = now();
      let response: Response;
      try {
        const timeout = AbortSignal.timeout(TIMEOUT_MS);
        response = await fetchImpl(url, {
          method,
          headers: {
            ...signAwsV4({
              method,
              url,
              region: aws.region,
              service: 's3',
              ...(await credentials()),
              contentType: ask.contentType,
              amzHeaders: ask.amzHeaders,
              body: { sha256 },
              now: new Date(at),
            }),
            ...(ask.range ? { Range: ask.range } : {}),
            ...(video && { 'Content-Length': String(video.length) }),
          },
          ...(video ? { body: inPieces(video), duplex: 'half' } : { body: ask.body as string | undefined }),
          signal: ask.signal ? AbortSignal.any([ask.signal, timeout]) : timeout,
        });
      } catch (error) {
        if (ask.signal?.aborted || attempt >= MAX_ATTEMPTS) throw error;
        await sleep(500 * 2 ** (attempt - 1));
        continue;
      }
      if (response.status !== 429 && response.status < 500) return response;
      const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'), at);
      await response.body?.cancel();
      const waitMs = retryAfterMs ?? 500 * 2 ** (attempt - 1);
      if (attempt >= MAX_ATTEMPTS || waitMs > MAX_RETRY_WAIT_MS) {
        throw new BucketError(response.status, retryAfterMs);
      }
      await sleep(waitMs);
    }
  }

  async function text(method: string, path: string, ask?: Ask): Promise<string> {
    const response = await request(method, path, ask);
    const answer = await response.text();
    if (!response.ok) throw new BucketError(response.status);
    return answer;
  }

  /** A file or upload that is already gone is what we wanted. */
  async function remove(path: string): Promise<void> {
    const response = await request('DELETE', path);
    await response.body?.cancel();
    if (!response.ok && response.status !== 404) throw new BucketError(response.status);
  }

  async function removeAll(paths: string[]): Promise<void> {
    for (let start = 0; start < paths.length; start += DELETES_AT_ONCE) {
      await Promise.all(paths.slice(start, start + DELETES_AT_ONCE).map(remove));
    }
  }

  const file = (key: string): string => {
    if (!FILE.test(key)) throw new Error('Not the name of a clip in the bucket');
    return key;
  };

  /** Deleting changes the list, so each round reads it from the start until it is empty. */
  async function clear(
    prefix: string,
    list: string,
    entry: RegExp,
    path: (xml: string, key: string) => string,
  ): Promise<number> {
    let removed = 0;
    for (;;) {
      const xml = await text('GET', `?${list}&prefix=${encodeURIComponent(prefix)}`);
      const root = list === 'uploads' ? 'ListMultipartUploadsResult' : 'ListVersionsResult';
      if (!new RegExp('<' + root + '[ >]').test(xml) || !xml.trimEnd().endsWith('</' + root + '>')) {
        throw new Error("The clip bucket's list cannot be read");
      }
      const paths = [...xml.matchAll(entry)].map(([found]) => {
        const key = field(found, 'Key');
        // Never trust a list with what it deletes.
        if (!key.startsWith(prefix) || (!prefix.endsWith('/') && key !== prefix)) {
          throw new Error('The clip bucket listed another folder');
        }
        return path(found, file(key));
      });
      if (paths.length === 0) {
        // An answer we cannot read must not pass for "all gone".
        if (!xml.includes('<IsTruncated>false</IsTruncated>') ||
            /<(Version|DeleteMarker|Upload)[\s>]/.test(xml)) {
          throw new Error("The clip bucket's list cannot be read");
        }
        return removed;
      }
      await removeAll(paths);
      removed += paths.length;
    }
  }

  return {
    async put(key, data) {
      await text('PUT', file(key), {
        body: data,
        contentType: 'video/mp4',
        amzHeaders: encryption,
      });
    },

    async putParts(key, parts) {
      const started = await text('POST', `${file(key)}?uploads`, {
        body: '',
        contentType: 'video/mp4',
        amzHeaders: encryption,
      });
      const upload = `${key}?uploadId=${encodeURIComponent(field(started, 'UploadId'))}`;
      try {
        const tags: string[] = [];
        for await (const part of parts) {
          const number = tags.length + 1;
          const response = await request('PUT', `${upload}&partNumber=${number}`, { body: part });
          await response.body?.cancel();
          const tag = response.headers.get('etag');
          if (!response.ok || !tag) throw new BucketError(response.status);
          tags.push(tag);
        }
        const list = tags.map(
          (tag, index) =>
            `<Part><PartNumber>${index + 1}</PartNumber><ETag>${tag.replace(/"/g, '&quot;')}</ETag></Part>`,
        );
        const done = await text('POST', upload, {
          body: `<CompleteMultipartUpload>${list.join('')}</CompleteMultipartUpload>`,
          contentType: 'application/xml',
        });
        // S3 can answer 200 and then say in the text that it failed.
        if (!done.includes('<CompleteMultipartUploadResult')) throw new BucketError(500);
      } catch (error) {
        await remove(upload).catch(() => undefined);
        throw error;
      }
    },

    async size(key) {
      const response = await request('HEAD', file(key));
      await response.body?.cancel();
      if (response.status === 404) return undefined;
      const bytes = Number(response.headers.get('content-length') ?? NaN);
      if (!response.ok || !Number.isInteger(bytes)) throw new BucketError(response.status);
      return bytes;
    },

    async *read(key, bytes, stop) {
      for (let start = 0; start < bytes; start += READ_BYTES) {
        const end = Math.min(start + READ_BYTES, bytes) - 1;
        const response = await request('GET', file(key), {
          range: `bytes=${start}-${end}`,
          signal: stop,
        });
        if (response.status !== 206) {
          await response.body?.cancel();
          throw new BucketError(response.status);
        }
        const piece = Buffer.from(await response.arrayBuffer());
        if (piece.length !== end - start + 1) throw new Error('A clip in the bucket ended early');
        yield piece;
      }
    },

    async link(key, download) {
      const query = new URLSearchParams({ 'response-content-type': 'video/mp4' });
      if (download) {
        const plain = download.replace(/[^\w .()-]/g, '_');
        query.set('response-content-disposition', `attachment; filename="${plain}"`);
      }
      return presignS3Get({
        url: `${host}${file(key)}?${query}`,
        region: aws.region,
        ...(await credentials()),
        expiresSeconds: LINK_SECONDS,
        now: new Date(now()),
      });
    },

    async folders() {
      const found: string[] = [];
      for (let after = ''; ; ) {
        const xml = await text(
          'GET',
          `?list-type=2&delimiter=${encodeURIComponent('/')}&prefix=${encodeURIComponent('clips/')}${after}`,
        );
        for (const [entry] of xml.matchAll(/<CommonPrefixes>[\s\S]*?<\/CommonPrefixes>/g)) {
          found.push(field(entry, 'Prefix'));
        }
        if (!/<IsTruncated>true</.test(xml)) return found;
        after = `&continuation-token=${encodeURIComponent(field(xml, 'NextContinuationToken'))}`;
      }
    },

    async purge(prefix) {
      if (!DELETABLE.test(prefix)) throw new Error('Not a folder or file that can be deleted');
      // Uploads first: one that finishes in between is then found as a file.
      const uploads = await clear(
        prefix,
        'uploads',
        /<Upload>[\s\S]*?<\/Upload>/g,
        (xml, key) => `${key}?uploadId=${encodeURIComponent(field(xml, 'UploadId'))}`,
      );
      const objects = await clear(
        prefix,
        'versions',
        /<(Version|DeleteMarker)>[\s\S]*?<\/\1>/g,
        (xml, key) => `${key}?versionId=${encodeURIComponent(field(xml, 'VersionId'))}`,
      );
      return { objects, uploads };
    },
  };
}
