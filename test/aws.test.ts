import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAwsCredentials } from '../src/aws/credentials.js';
import { openTokenKey } from '../src/aws/kms.js';
import { createS3Upload } from '../src/aws/s3.js';
import { signAwsV4 } from '../src/aws/sign.js';
import { loadAwsConfig, loadDatabaseBackupConfig, loadTokenKeyConfig } from '../src/config.js';

const KEYS = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY' };
const aws = { region: 'us-east-1', ...KEYS };

interface Sent {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

/** Answers every call with `answer` and keeps what was sent. */
function recorder(answer: (sent: Sent) => Response) {
  const calls: Sent[] = [];
  const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const sent = {
      url: String(input),
      method: init.method ?? 'GET',
      headers: { ...(init.headers as Record<string, string>) },
      body: init.body,
    };
    calls.push(sent);
    return answer(sent);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

describe('AWS signature', () => {
  it('signs every x-amz header, in the order AWS expects', () => {
    const headers = signAwsV4({
      ...aws,
      method: 'POST',
      url: 'https://kms.us-east-1.amazonaws.com/',
      service: 'kms',
      sessionToken: 'session',
      contentType: 'application/x-amz-json-1.1',
      amzHeaders: { 'X-Amz-Target': 'TrentService.Decrypt' },
      body: '{}',
      now: new Date('2026-12-25T00:00:00Z'),
    });
    expect(headers.Authorization).toContain(
      'Credential=AKIDEXAMPLE/20261225/us-east-1/kms/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date;x-amz-security-token;x-amz-target,',
    );
    expect(headers).toMatchObject({
      'X-Amz-Date': '20261225T000000Z',
      'X-Amz-Security-Token': 'session',
      'X-Amz-Target': 'TrentService.Decrypt',
    });
  });

  it('uses RFC 3986 URI encoding, ASCII query sorting, and collapsed header spaces', () => {
    const now = new Date('2026-12-25T00:00:00Z');
    const url = "https://bucket.s3.us-east-1.amazonaws.com/dir/a'b(c)*!%20end?a=1&B=2&k=!'()*";
    const headers = signAwsV4({
      ...aws,
      method: 'GET',
      url,
      service: 's3',
      contentType: 'application/octet-stream',
      amzHeaders: { 'X-Amz-Meta-Note': '  two   spaces  ' },
      body: '',
      now,
    });

    const emptyHash = createHash('sha256').update('').digest('hex');
    const canonicalRequest = [
      'GET',
      '/dir/a%27b%28c%29%2A%21%20end',
      'B=2&a=1&k=%21%27%28%29%2A',
      [
        'content-type:application/octet-stream',
        'host:bucket.s3.us-east-1.amazonaws.com',
        `x-amz-content-sha256:${emptyHash}`,
        'x-amz-date:20261225T000000Z',
        'x-amz-meta-note:two spaces',
      ].join('\n') + '\n',
      'content-type;host;x-amz-content-sha256;x-amz-date;x-amz-meta-note',
      emptyHash,
    ].join('\n');
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      '20261225T000000Z',
      '20261225/us-east-1/s3/aws4_request',
      createHash('sha256').update(canonicalRequest).digest('hex'),
    ].join('\n');
    const hmac = (k: string | Buffer, d: string) => createHmac('sha256', k).update(d).digest();
    const kSigning = hmac(
      hmac(hmac(hmac(`AWS4${aws.secretAccessKey}`, '20261225'), 'us-east-1'), 's3'),
      'aws4_request',
    );
    const expectedSig = hmac(kSigning, stringToSign).toString('hex');

    expect(headers.Authorization).toContain(`Signature=${expectedSig}`);

    // Malformed percent sequences in a path segment must not throw URIError.
    expect(() =>
      signAwsV4({
        ...aws,
        method: 'GET',
        url: 'https://bucket.s3.us-east-1.amazonaws.com/bad%ZZname',
        service: 's3',
        contentType: 'application/octet-stream',
        body: '',
        now,
      }),
    ).not.toThrow();
  });
});

describe('AWS credentials', () => {
  it('uses the configured keys without asking the machine', async () => {
    const { calls, fetchImpl } = recorder(() => new Response('', { status: 500 }));
    await expect(createAwsCredentials(aws, fetchImpl)()).resolves.toMatchObject(KEYS);
    expect(calls).toEqual([]);
  });

  it('reads the role of the machine, and again shortly before it expires', async () => {
    let clock = Date.parse('2026-12-25T00:00:00Z');
    let serial = 0;
    const { calls, fetchImpl } = recorder(({ url }) => {
      if (url.endsWith('/api/token')) return new Response('metadata-token');
      if (url.endsWith('/security-credentials/')) return new Response('everkeep-server\n');
      serial += 1;
      return Response.json({
        AccessKeyId: `ASIA${serial}`,
        SecretAccessKey: 'secret',
        Token: 'session',
        Expiration: new Date(clock + 60 * 60_000).toISOString(),
      });
    });
    const credentials = createAwsCredentials({ region: 'us-east-1' }, fetchImpl, () => clock);
    expect(await credentials()).toEqual({
      accessKeyId: 'ASIA1',
      secretAccessKey: 'secret',
      sessionToken: 'session',
    });
    expect(calls.map(({ method, url }) => `${method} ${new URL(url).pathname}`)).toEqual([
      'PUT /latest/api/token',
      'GET /latest/meta-data/iam/security-credentials/',
      'GET /latest/meta-data/iam/security-credentials/everkeep-server',
    ]);
    expect(calls[2]!.headers['X-aws-ec2-metadata-token']).toBe('metadata-token');

    clock += 55 * 60_000;
    expect((await credentials()).accessKeyId).toBe('ASIA1');
    clock += 2 * 60_000;
    expect((await credentials()).accessKeyId).toBe('ASIA2');
  });

  it('needs a region, and both keys or neither', () => {
    expect(() => loadAwsConfig({})).toThrow('AWS_REGION');
    expect(() => loadAwsConfig({ AWS_REGION: 'evil.example/' })).toThrow('AWS_REGION');
    expect(() => loadAwsConfig({ AWS_REGION: 'us-east-1', AWS_ACCESS_KEY_ID: 'a' })).toThrow(
      'or neither',
    );
  });
});

describe('token key', () => {
  const wrapped = {
    TOKEN_ENCRYPTION_KEY_WRAPPED: 'd3JhcHBlZA==',
    KMS_KEY_ID: 'arn:aws:kms:us-east-1:1:key/k',
    AWS_REGION: 'us-east-1',
  };

  it('is unlocked by KMS when the settings hold a wrapped one', async () => {
    const key = randomBytes(32);
    const { calls, fetchImpl } = recorder(() =>
      Response.json({ Plaintext: key.toString('base64') }),
    );
    const config = loadTokenKeyConfig({
      ...wrapped,
      AWS_ACCESS_KEY_ID: KEYS.accessKeyId,
      AWS_SECRET_ACCESS_KEY: KEYS.secretAccessKey,
    });
    expect((await openTokenKey(config, fetchImpl)).equals(key)).toBe(true);
    expect(calls[0]!.url).toBe('https://kms.us-east-1.amazonaws.com/');
    expect(calls[0]!.headers['X-Amz-Target']).toBe('TrentService.Decrypt');
    expect(JSON.parse(String(calls[0]!.body))).toEqual({
      CiphertextBlob: wrapped.TOKEN_ENCRYPTION_KEY_WRAPPED,
      KeyId: wrapped.KMS_KEY_ID,
      EncryptionContext: { app: 'everkeep', purpose: 'token-encryption' },
    });
  });

  it('stops the start when KMS refuses or answers something else', async () => {
    const config = { wrappedKey: 'x', kmsKeyId: 'k', aws };
    for (const [answer, message] of [
      [() => Response.json({ message: 'private detail' }, { status: 400 }), 'AWS KMS answered 400'],
      [() => Response.json({ Plaintext: 'c2hvcnQ=' }), 'no 32-byte key'],
    ] as const) {
      await expect(openTokenKey(config, recorder(answer).fetchImpl)).rejects.toThrow(message);
    }
  });

  it('may be plain locally and on staging, never on the live server', () => {
    const plain = { TOKEN_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64') };
    expect(loadTokenKeyConfig(plain)).toEqual({ key: Buffer.alloc(32) });
    const staging = { ...plain, NODE_ENV: 'production', APP_STAGE: 'staging' };
    expect(loadTokenKeyConfig(staging)).toEqual({ key: Buffer.alloc(32) });
    expect(() => loadTokenKeyConfig({ ...plain, NODE_ENV: 'production' })).toThrow(
      'TOKEN_ENCRYPTION_KEY_WRAPPED is required',
    );
    expect(() => loadTokenKeyConfig({ ...plain, ...wrapped })).toThrow('not both');
    expect(() => loadTokenKeyConfig({})).toThrow('TOKEN_ENCRYPTION_KEY');
  });
});

describe('off-site copies', () => {
  it('puts the file in the bucket', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'everkeep-'));
    try {
      const file = join(folder, 'copy');
      writeFileSync(file, 'sealed bytes');
      const bodies: string[] = [];
      const { calls, fetchImpl } = recorder(() => new Response(''));
      const upload = createS3Upload({ bucket: 'everkeep-backups', aws }, async (input, init) => {
        bodies.push(await (init!.body as Blob).text());
        return fetchImpl(input, init);
      });
      await upload('everkeep-1.db.enc', file);
      expect(calls[0]).toMatchObject({
        method: 'PUT',
        url: 'https://everkeep-backups.s3.us-east-1.amazonaws.com/everkeep-1.db.enc',
        headers: {
          'X-Amz-Content-Sha256': createHash('sha256').update('sealed bytes').digest('hex'),
        },
      });
      expect(bodies).toEqual(['sealed bytes']);

      const refused = recorder(() => new Response('private detail', { status: 403 }));
      await expect(
        createS3Upload({ bucket: 'b-b', aws }, refused.fetchImpl)('n', file),
      ).rejects.toThrow('AWS S3 answered 403');
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('are required on the live server', () => {
    const live = { NODE_ENV: 'production', AWS_REGION: 'us-east-1' };
    const path = join('data', 'everkeep.db');
    expect(() => loadDatabaseBackupConfig(live, path)).toThrow('BACKUP_S3_BUCKET');
    expect(loadDatabaseBackupConfig({ ...live, APP_STAGE: 'staging' }, path)).toEqual({
      folder: join('data', 'backups'),
      s3: undefined,
    });
    expect(() => loadDatabaseBackupConfig({ ...live, BACKUP_S3_BUCKET: 'a.b/c' }, path)).toThrow(
      'bucket name',
    );
    expect(loadDatabaseBackupConfig({ ...live, BACKUP_S3_BUCKET: 'copies' }, path).s3).toMatchObject(
      { bucket: 'copies', aws: { region: 'us-east-1' } },
    );
  });
});

describe('deploy hardening', () => {
  it('monitors crashes, startup failures, deletion-record failures, and dropped jobs in CloudWatch', () => {
    const template = readFileSync(join(process.cwd(), 'deploy', 'cloudformation.yaml'), 'utf8');
    expect(template).toContain('$.message = "crashed"');
    expect(template).toContain('$.message = "could not start"');
    expect(template).toContain('$.message = "deletion record not stored"');
    expect(template).toContain('$.message = "job dropped after a day of failures"');
    expect(template).toContain('MetricName: AppCrashes');
    expect(template).toContain('MetricName: CriticalOpsFailures');
  });

  it('strips Server banner and sets fallback security headers in Caddyfile', () => {
    const caddy = readFileSync(join(process.cwd(), 'deploy', 'caddy', 'Caddyfile'), 'utf8');
    expect(caddy).toContain('-Server');
    expect(caddy).toContain('?Strict-Transport-Security');
    expect(caddy).toContain('?X-Content-Type-Options "nosniff"');
    expect(caddy).toContain('handle_errors');
  });
});
