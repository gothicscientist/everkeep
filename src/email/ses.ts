/**
 * Outbound email delivery over AWS SES v2 (signed with AWS Signature Version 4
 * using Node's built-in crypto so no AWS SDK dependency is needed) or a local
 * test simulator.
 */
import { createHash, createHmac } from 'node:crypto';
import type { EmailConfig } from '../config.js';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
}

export interface EmailTransport {
  send(message: EmailMessage): Promise<{ messageId: string }>;
}

export class EmailSendError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'EmailSendError';
  }
}

const TIMEOUT_MS = 15_000;

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function hmac(key: string | Buffer, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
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
  body: string;
  now?: Date;
}

/** Computes AWS Signature Version 4 headers for an HTTP request. */
export function signAwsV4(input: AwsV4SignInput): Record<string, string> {
  const parsed = new URL(input.url);
  const now = input.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(input.body);

  const headerEntries: [string, string][] = [
    ['content-type', input.contentType],
    ['host', parsed.host],
    ['x-amz-content-sha256', payloadHash],
    ['x-amz-date', amzDate],
  ];
  if (input.sessionToken) {
    headerEntries.push(['x-amz-security-token', input.sessionToken]);
  }
  headerEntries.sort(([a], [b]) => a.localeCompare(b));

  const canonicalHeaders = headerEntries.map(([k, v]) => `${k}:${v.trim()}\n`).join('');
  const signedHeaders = headerEntries.map(([k]) => k).join(';');
  const canonicalPath = parsed.pathname
    .split('/')
    .map((segment) => encodeURIComponent(decodeURIComponent(segment)))
    .join('/');
  const canonicalQuery = [...parsed.searchParams.entries()]
    .sort(([ak, av], [bk, bv]) => ak.localeCompare(bk) || av.localeCompare(bv))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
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
    Authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  if (input.sessionToken) headers['X-Amz-Security-Token'] = input.sessionToken;
  return headers;
}

function formatFrom(fromName: string, fromEmail: string): string {
  const safeName = fromName.replace(/[\r\n"<>]/g, '').trim();
  const safeEmail = fromEmail.replace(/[\r\n<>]/g, '').trim();
  return safeName ? `"${safeName}" <${safeEmail}>` : safeEmail;
}

export function createEmailTransport(
  config: EmailConfig,
  fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): EmailTransport {
  const fromAddress = formatFrom(config.fromName, config.fromEmail);

  if (config.simulatorUrl) {
    const endpoint = `${config.simulatorUrl.replace(/\/$/, '')}/send`;
    return {
      async send(message) {
        const res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: fromAddress, ...message }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!res.ok) {
          throw new EmailSendError(`Email simulator returned ${res.status}`, res.status);
        }
        const parsed = (await res.json().catch(() => ({}))) as { messageId?: string };
        return { messageId: parsed.messageId ?? 'sim-ok' };
      },
    };
  }

  const ses = config.ses!;
  const endpoint = `${ses.endpoint.replace(/\/$/, '')}/v2/email/outbound-emails`;

  return {
    async send(message) {
      const simpleHeaders = message.headers
        ? Object.entries(message.headers).map(([Name, Value]) => ({ Name, Value }))
        : undefined;
      const payload: Record<string, unknown> = {
        FromEmailAddress: fromAddress,
        Destination: { ToAddresses: [message.to] },
        Content: {
          Simple: {
            Subject: { Data: message.subject, Charset: 'UTF-8' },
            Body: {
              Text: { Data: message.text, Charset: 'UTF-8' },
              Html: { Data: message.html, Charset: 'UTF-8' },
            },
            ...(simpleHeaders && simpleHeaders.length > 0 ? { Headers: simpleHeaders } : {}),
          },
        },
        ...(ses.configurationSet ? { ConfigurationSetName: ses.configurationSet } : {}),
      };
      const body = JSON.stringify(payload);
      const headers = signAwsV4({
        method: 'POST',
        url: endpoint,
        region: ses.region,
        service: 'ses',
        accessKeyId: ses.accessKeyId,
        secretAccessKey: ses.secretAccessKey,
        sessionToken: ses.sessionToken,
        contentType: 'application/json',
        body,
        now: now(),
      });

      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) {
        throw new EmailSendError(`AWS SES returned ${res.status}`, res.status);
      }
      const parsed = (await res.json().catch(() => ({}))) as { MessageId?: string };
      return { messageId: parsed.MessageId ?? 'ses-ok' };
    },
  };
}
