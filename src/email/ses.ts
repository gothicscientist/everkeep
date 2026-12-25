/**
 * Outbound email delivery over AWS SES v2 or a local test simulator.
 */
import { createAwsCredentials } from '../aws/credentials.js';
import { signAwsV4 } from '../aws/sign.js';
import type { EmailConfig } from '../config.js';
import { parseRetryAfterMs } from '../ring/http.js';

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

export interface EmailTransportOptions {
  sleep?: (ms: number) => Promise<void>;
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
const MAX_ATTEMPTS = 3;
const MAX_RETRY_WAIT_MS = 5_000;

function formatFrom(fromName: string, fromEmail: string): string {
  const safeName = fromName.replace(/[\r\n"<>]/g, '').trim();
  const safeEmail = fromEmail.replace(/[\r\n<>]/g, '').trim();
  return safeName ? `"${safeName}" <${safeEmail}>` : safeEmail;
}

export function createEmailTransport(
  config: EmailConfig,
  fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date(),
  options: EmailTransportOptions = {},
): EmailTransport {
  const fromAddress = formatFrom(config.fromName, config.fromEmail);
  const sleep = options.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));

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
          await res.body?.cancel();
          throw new EmailSendError(`Email simulator returned ${res.status}`, res.status);
        }
        const parsed = (await res.json().catch(() => ({}))) as { messageId?: string };
        return { messageId: parsed.messageId ?? 'sim-ok' };
      },
    };
  }

  const ses = config.ses!;
  const credentials = createAwsCredentials(ses, fetchImpl);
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

      for (let attempt = 1; ; attempt++) {
        const current = now();
        const headers = signAwsV4({
          method: 'POST',
          url: endpoint,
          region: ses.region,
          service: 'ses',
          ...(await credentials()),
          contentType: 'application/json',
          body,
          now: current,
        });

        const res = await fetchImpl(endpoint, {
          method: 'POST',
          headers,
          body,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (res.ok) {
          const parsed = (await res.json().catch(() => ({}))) as { MessageId?: string };
          return { messageId: parsed.MessageId ?? 'ses-ok' };
        }
        const retryable = res.status === 429 || res.status >= 500;
        const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'), current.getTime());
        await res.body?.cancel();
        if (!retryable || attempt >= MAX_ATTEMPTS) {
          throw new EmailSendError(`AWS SES returned ${res.status}`, res.status);
        }
        const waitMs = retryAfterMs ?? 500 * 2 ** (attempt - 1);
        if (waitMs > MAX_RETRY_WAIT_MS) {
          throw new EmailSendError(`AWS SES returned ${res.status}`, res.status);
        }
        await sleep(waitMs);
      }
    },
  };
}
