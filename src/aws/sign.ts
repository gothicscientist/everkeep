/**
 * AWS Signature Version 4 with Node's own crypto, so the few AWS calls made here
 * need no SDK.
 */
import { createHash, createHmac } from 'node:crypto';

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function hmac(key: string | Buffer, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

/** RFC 3986 percent-encoding required by AWS Signature Version 4. */
function uriEncode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export interface AwsV4SignInput {
  method: string;
  url: string;
  region: string;
  service: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  contentType: string;
  /** Other `x-amz-` headers of the request: these must be signed too. */
  amzHeaders?: Record<string, string>;
  /** The body, or the SHA-256 of one that is too large to hold in memory. */
  body: string | { sha256: string };
  now?: Date;
}

/** Computes AWS Signature Version 4 headers for an HTTP request. */
export function signAwsV4(input: AwsV4SignInput): Record<string, string> {
  const parsed = new URL(input.url);
  const now = input.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = typeof input.body === 'string' ? sha256Hex(input.body) : input.body.sha256;

  const headerEntries: [string, string][] = [
    ['content-type', input.contentType],
    ['host', parsed.host],
    ['x-amz-content-sha256', payloadHash],
    ['x-amz-date', amzDate],
    ...Object.entries(input.amzHeaders ?? {}).map(([name, value]): [string, string] => [
      name.toLowerCase(),
      value,
    ]),
  ];
  if (input.sessionToken) {
    headerEntries.push(['x-amz-security-token', input.sessionToken]);
  }
  headerEntries.sort(([a], [b]) => compareAscii(a, b)); // by character code, as AWS does

  const canonicalHeaders = headerEntries
    .map(([k, v]) => `${k}:${v.trim().replace(/\s+/g, ' ')}\n`)
    .join('');
  const signedHeaders = headerEntries.map(([k]) => k).join(';');
  const canonicalPath = parsed.pathname
    .split('/')
    .map((segment) => {
      try {
        return uriEncode(decodeURIComponent(segment));
      } catch {
        return uriEncode(segment);
      }
    })
    .join('/');
  const canonicalQuery = [...parsed.searchParams.entries()]
    .map(([k, v]): [string, string] => [uriEncode(k), uriEncode(v)])
    .sort(([ak, av], [bk, bv]) => compareAscii(ak, bk) || compareAscii(av, bv))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

  const canonicalRequest = [
    input.method.toUpperCase(),
    canonicalPath || '/',
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${input.region}/${input.service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmac(`AWS4${input.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, input.region);
  const kService = hmac(kRegion, input.service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = hmac(kSigning, stringToSign).toString('hex');

  const headers: Record<string, string> = {
    'Content-Type': input.contentType,
    'X-Amz-Date': amzDate,
    'X-Amz-Content-Sha256': payloadHash,
    ...input.amzHeaders,
    Authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  if (input.sessionToken) headers['X-Amz-Security-Token'] = input.sessionToken;
  return headers;
}
