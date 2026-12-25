import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { openTokenKey } from '../src/aws/kms.js';
import { createS3Upload } from '../src/aws/s3.js';
import { NoDestinationError } from '../src/backup/destination.js';
import { createBackup } from '../src/backup/worker.js';
import { loadTokenKeyConfig } from '../src/config.js';
import { createTokenCipher } from '../src/crypto.js';
import { createDriveApi, DriveError } from '../src/drive/api.js';
import { createDriveDestination } from '../src/drive/destination.js';
import { createGoogleOAuth, DRIVE_SCOPE } from '../src/drive/oauth.js';
import { buildZipParts, createZip } from '../src/incidents/zip.js';
import { silentLogger } from '../src/log.js';
import type { DriveConnection, DriveStore, ErasureWatch } from '../src/store/types.js';
import { fakeMp4 } from './helpers/fakeRing.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'everkeep-drive-zip-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function memoryDriveStore(): DriveStore {
  const rows = new Map<string, DriveConnection>();
  return {
    get: async (accountId) => rows.get(accountId),
    put: async (connection) => {
      rows.set(connection.accountId, connection);
      return true;
    },
    replace: async (connection, previous) => {
      const current = rows.get(connection.accountId);
      if (
        !current ||
        current.sealedTokens !== previous.sealedTokens ||
        current.status !== previous.status ||
        current.connectedAt !== previous.connectedAt
      ) {
        return false;
      }
      rows.set(connection.accountId, connection);
      return true;
    },
    remove: async (accountId) => {
      const existing = rows.get(accountId);
      rows.delete(accountId);
      return existing;
    },
  };
}

const NEVER_ERASED: ErasureWatch = { erased: () => false };

describe('Google Drive HTTP 401 forced refresh and retry', () => {
  const driveConfig = {
    clientId: 'cid',
    clientSecret: 'csec',
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
    apiBaseUrl: 'https://www.googleapis.com',
  };

  it('forces a single-flight refresh on 401 before expiry, persists a rotated refresh token, and retries once', async () => {
    const store = memoryDriveStore();
    const cipher = createTokenCipher(randomBytes(32));
    const now = () => Date.parse('2026-12-25T12:00:00Z');
    let refreshCalls = 0;
    const seenRefreshTokens: string[] = [];

    const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      if (url === driveConfig.tokenUrl) {
        const params = new URLSearchParams(String(init.body ?? ''));
        if (params.get('grant_type') === 'authorization_code') {
          return Response.json({
            access_token: 'access-1',
            refresh_token: 'refresh-1',
            expires_in: 3600,
            scope: DRIVE_SCOPE,
          });
        }
        refreshCalls += 1;
        seenRefreshTokens.push(params.get('refresh_token') ?? '');
        // Small async hop so concurrent 401 callers coalesce onto one refresh.
        await Promise.resolve();
        return Response.json({
          access_token: `access-${refreshCalls + 1}`,
          refresh_token: `refresh-${refreshCalls + 1}`,
          expires_in: 3600,
        });
      }

      const auth = new Headers(init.headers).get('Authorization');
      if (url.includes('/drive/v3/files?q=')) {
        // Initial folder check during connect succeeds with access-1.
        return Response.json({ files: [{ id: 'root-folder' }] });
      }
      if (url.includes('/drive/v3/files/file-1?alt=media') || url.includes('/drive/v3/files/file-2?alt=media')) {
        if (auth === 'Bearer access-1') {
          return Response.json(
            { error: { errors: [{ reason: 'authError' }] } },
            { status: 401 },
          );
        }
        if (auth === 'Bearer access-2') {
          return new Response(Buffer.from(url.includes('file-1') ? 'mp4-one' : 'mp4-two'), {
            status: 200,
          });
        }
      }
      return new Response('', { status: 404 });
    }) as typeof fetch;

    const oauth = createGoogleOAuth(driveConfig, 'https://everkeep.test/cb', fetchImpl, now);
    const api = createDriveApi(driveConfig.apiBaseUrl, fetchImpl, {
      sleep: async () => {},
      now,
    });
    const dest = createDriveDestination({
      store,
      cipher,
      oauth,
      api,
      logger: silentLogger,
      now,
    });

    await dest.connect('acc-1', 'auth-code', NEVER_ERASED);

    // Two concurrent downloads both hit 401 on access-1 (still 60 min before expiry).
    const [one, two] = await Promise.all([
      dest.download('acc-1', 'file-1'),
      dest.download('acc-1', 'file-2'),
    ]);
    expect(one?.toString()).toBe('mp4-one');
    expect(two?.toString()).toBe('mp4-two');
    expect(refreshCalls).toBe(1);
    expect(seenRefreshTokens).toEqual(['refresh-1']);

    // Verify rotated refresh_token was persisted in the sealed store row.
    const saved = await store.get('acc-1');
    const tokens = JSON.parse(cipher.open(saved!.sealedTokens, 'drive:acc-1')) as {
      accessToken: string;
      refreshToken: string;
    };
    expect(tokens.accessToken).toBe('access-2');
    expect(tokens.refreshToken).toBe('refresh-2');
  });

  it('marks needs_reconnect immediately when a 401 triggers invalid_grant on refresh', async () => {
    const store = memoryDriveStore();
    const cipher = createTokenCipher(randomBytes(32));
    const now = () => Date.parse('2026-12-25T12:00:00Z');

    const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      if (url === driveConfig.tokenUrl) {
        const params = new URLSearchParams(String(init.body ?? ''));
        if (params.get('grant_type') === 'authorization_code') {
          return Response.json({
            access_token: 'access-1',
            refresh_token: 'refresh-1',
            expires_in: 3600,
            scope: DRIVE_SCOPE,
          });
        }
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      }
      if (url.includes('/drive/v3/files?q=')) {
        return Response.json({ files: [{ id: 'root-folder' }] });
      }
      return Response.json({ error: { errors: [{ reason: 'authError' }] } }, { status: 401 });
    }) as typeof fetch;

    const dest = createDriveDestination({
      store,
      cipher,
      oauth: createGoogleOAuth(driveConfig, 'https://everkeep.test/cb', fetchImpl, now),
      api: createDriveApi(driveConfig.apiBaseUrl, fetchImpl, { sleep: async () => {}, now }),
      logger: silentLogger,
      now,
    });

    await dest.connect('acc-1', 'auth-code', NEVER_ERASED);
    await expect(dest.download('acc-1', 'file-1')).rejects.toBeInstanceOf(NoDestinationError);
    expect(await dest.status('acc-1')).toBe('needs_reconnect');
  });

  it('does not loop when Google returns 401 even with the refreshed token', async () => {
    const store = memoryDriveStore();
    const cipher = createTokenCipher(randomBytes(32));
    const now = () => Date.parse('2026-12-25T12:00:00Z');
    let refreshCalls = 0;

    const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      if (url === driveConfig.tokenUrl) {
        const params = new URLSearchParams(String(init.body ?? ''));
        if (params.get('grant_type') === 'authorization_code') {
          return Response.json({
            access_token: 'access-1',
            refresh_token: 'refresh-1',
            expires_in: 3600,
            scope: DRIVE_SCOPE,
          });
        }
        refreshCalls += 1;
        return Response.json({ access_token: 'access-2', expires_in: 3600 });
      }
      if (url.includes('/drive/v3/files?q=')) {
        return Response.json({ files: [{ id: 'root-folder' }] });
      }
      return Response.json({ error: { errors: [{ reason: 'authError' }] } }, { status: 401 });
    }) as typeof fetch;

    const dest = createDriveDestination({
      store,
      cipher,
      oauth: createGoogleOAuth(driveConfig, 'https://everkeep.test/cb', fetchImpl, now),
      api: createDriveApi(driveConfig.apiBaseUrl, fetchImpl, { sleep: async () => {}, now }),
      logger: silentLogger,
      now,
    });

    await dest.connect('acc-1', 'auth-code', NEVER_ERASED);
    await expect(dest.remove('acc-1', 'file-1')).rejects.toBeInstanceOf(DriveError);
    expect(refreshCalls).toBe(1);
  });
});

describe('Transient network-error retries on idempotent Drive and AWS calls', () => {
  it('retries non-timeout network errors on idempotent Drive reads/deletes, never on createFolder or timeouts', async () => {
    const waits: number[] = [];
    let findAttempts = 0;
    const api = createDriveApi(
      'https://www.googleapis.com',
      (async (input: string | URL | Request, init: RequestInit = {}) => {
        const url = String(input);
        if (init.method === 'POST') throw new TypeError('socket hang up');
        findAttempts += 1;
        if (findAttempts < 3) throw new TypeError('fetch failed');
        if (url.includes('/drive/v3/files?q=')) {
          return Response.json({ files: [{ id: 'found-1' }] });
        }
        return new Response('', { status: 204 });
      }) as typeof fetch,
      { sleep: async (ms) => void waits.push(ms) },
    );

    expect(await api.find('tok', 'everkeep_clip', 'k1')).toBe('found-1');
    expect(findAttempts).toBe(3);
    expect(waits).toEqual([500, 1000]);

    // Non-idempotent createFolder must not retry network throws.
    let createCalls = 0;
    const createApi = createDriveApi(
      'https://www.googleapis.com',
      (async () => {
        createCalls += 1;
        throw new TypeError('socket hang up');
      }) as typeof fetch,
      { sleep: async () => {} },
    );
    await expect(createApi.createFolder('tok', 'Everkeep', undefined, {})).rejects.toThrow(
      'socket hang up',
    );
    expect(createCalls).toBe(1);

    // TimeoutError must not retry even on idempotent GET.
    let timeoutCalls = 0;
    const timeoutApi = createDriveApi(
      'https://www.googleapis.com',
      (async () => {
        timeoutCalls += 1;
        const err = new Error('timed out');
        err.name = 'TimeoutError';
        throw err;
      }) as typeof fetch,
      { sleep: async () => {} },
    );
    await expect(timeoutApi.find('tok', 'everkeep_clip', 'k1')).rejects.toThrow('timed out');
    expect(timeoutCalls).toBe(1);
  });

  it('recovers when a Drive resumable upload status probe hits a transient network error or 503', async () => {
    const payload = Buffer.from('0123456789abcdef');
    let putCalls = 0;
    let probeCalls = 0;
    const api = createDriveApi(
      'https://www.googleapis.com',
      (async (input: string | URL | Request, init: RequestInit = {}) => {
        const url = String(input);
        if (url.includes('uploadType=resumable')) {
          return new Response('', {
            status: 200,
            headers: { Location: 'https://www.googleapis.com/upload/session-1' },
          });
        }
        const range = new Headers(init.headers).get('Content-Range');
        if (range === `bytes */${payload.length}`) {
          probeCalls += 1;
          if (probeCalls === 1) throw new TypeError('connection reset');
          if (probeCalls === 2) return new Response('unavailable', { status: 503 });
          return new Response('', { status: 308, headers: { Range: 'bytes=0-7' } });
        }
        putCalls += 1;
        if (putCalls <= 2) throw new TypeError('dropped mid-upload');
        if (putCalls === 3) return new Response('', { status: 308 });
        expect(range).toBe(`bytes 8-15/${payload.length}`);
        return Response.json({ id: 'uploaded-ok' });
      }) as typeof fetch,
      { sleep: async () => {} },
    );

    const id = await api.upload('tok', {
      name: 'clip.mp4',
      parentId: 'folder-1',
      mimeType: 'video/mp4',
      appProperties: { everkeep_clip: 'k1' },
      data: payload,
    });
    expect(id).toBe('uploaded-ok');
    expect(probeCalls).toBe(3);
  });

  it('retries transient network errors in KMS decrypt and S3 backup upload, without retrying timeouts', async () => {
    const key = randomBytes(32);
    const kmsConfig = loadTokenKeyConfig({
      TOKEN_ENCRYPTION_KEY_WRAPPED: 'd3JhcHBlZA==',
      KMS_KEY_ID: 'arn:aws:kms:us-east-1:1:key/k',
      AWS_REGION: 'us-east-1',
      AWS_ACCESS_KEY_ID: 'AKIDEXAMPLE',
      AWS_SECRET_ACCESS_KEY: 'secret-key',
    });

    let kmsAttempts = 0;
    const opened = await openTokenKey(
      kmsConfig,
      (async () => {
        kmsAttempts += 1;
        if (kmsAttempts === 1) throw new TypeError('ECONNRESET');
        return Response.json({ Plaintext: key.toString('base64') });
      }) as typeof fetch,
      { sleep: async () => {} },
    );
    expect(opened.equals(key)).toBe(true);
    expect(kmsAttempts).toBe(2);

    let kmsTimeouts = 0;
    await expect(
      openTokenKey(
        kmsConfig,
        (async () => {
          kmsTimeouts += 1;
          const err = new Error('timeout');
          err.name = 'TimeoutError';
          throw err;
        }) as typeof fetch,
        { sleep: async () => {} },
      ),
    ).rejects.toThrow('timeout');
    expect(kmsTimeouts).toBe(1);

    const dir = makeTempDir();
    const filePath = join(dir, 'backup.enc');
    writeFileSync(filePath, 'encrypted-bytes');
    let s3Attempts = 0;
    const upload = createS3Upload(
      {
        bucket: 'everkeep-backups',
        aws: { region: 'us-east-1', accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret-key' },
      },
      (async () => {
        s3Attempts += 1;
        if (s3Attempts === 1) throw new TypeError('socket closed');
        return new Response('', { status: 200 });
      }) as typeof fetch,
      { sleep: async () => {} },
    );
    await upload('everkeep-20261225T120000Z.db.enc', filePath);
    expect(s3Attempts).toBe(2);
  });
});

describe('Zero-copy streaming Case Bundle ZIP export', () => {
  it('buildZipParts matches createZip byte-for-byte without copying payload buffers', () => {
    const pdf = Buffer.from('%PDF-1.4\nsummary');
    const mp4 = Buffer.from('\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom', 'latin1');
    const entries = [
      { name: 'case-summary.pdf', data: pdf, mtime: Date.UTC(2026, 11, 25, 12, 0, 0) },
      { name: '01-front-door.mp4', data: mp4, mtime: Date.UTC(2026, 11, 25, 12, 1, 0) },
    ];
    const { parts, totalBytes } = buildZipParts(entries);
    const joined = Buffer.concat(parts);
    const built = createZip(entries);
    expect(totalBytes).toBe(built.length);
    expect(joined.equals(built)).toBe(true);
    // Zero-copy check: the original payload Buffer instances are yielded directly.
    expect(parts.includes(pdf)).toBe(true);
    expect(parts.includes(mp4)).toBe(true);
  });

  it('streams export.zip with exact Content-Length and intact ZIP entries', async () => {
    const now = Date.parse('2026-12-25T20:00:00Z');
    const context = setup({ now: () => now - 60_000 });
    const alice = { accountId: 'ava1.ring.account.zipstream', email: 'zip@example.com' };
    const cookie = (await link(context, alice)).headers['set-cookie']![0]!.split(';')[0]!;
    context.fake.setDevices(alice.accountId, [{ id: 'd1', name: 'Porch' }]);
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['d1'], expiresAt: now + 86_400_000 }]);

    const connect = await request(context.app)
      .post('/api/drive/connect')
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ accountId: alice.accountId, timeZone: 'America/New_York' })
      .expect(303);
    context.google.addCode('code-1');
    await request(context.app)
      .get('/api/drive/callback')
      .query({
        state: new URL(connect.headers.location!).searchParams.get('state')!,
        code: 'code-1',
      })
      .set('Cookie', cookie)
      .expect(303);

    const created = await request(context.app)
      .post('/api/incidents')
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ title: 'Delivery check' })
      .expect(303);
    const incidentPath = created.headers.location!;

    const mp4 = fakeMp4('manual-stream-test');
    await request(context.app)
      .post(`/api${incidentPath}/upload`)
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .field('cameraName', 'Porch')
      .field('date', '2026-12-25')
      .field('time', '14:30')
      .attach('file', mp4, 'clip.mp4')
      .expect(303);

    const res = await request(context.app)
      .get(`${incidentPath}/export.zip`)
      .set('Cookie', cookie)
      .buffer(true)
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);

    const body = res.body as Buffer;
    expect(Number(res.headers['content-length'])).toBe(body.length);
    expect(res.headers['everkeep-videos-included']).toBe('1');
    expect(res.headers['everkeep-videos-left-out']).toBe('0');
    expect(body.readUInt32LE(0)).toBe(0x04034b50);
    expect(body.includes(Buffer.from('case-summary.pdf'))).toBe(true);
    expect(body.includes(mp4)).toBe(true);
  });
});

describe('Backup worker recheck cleanup resilience', () => {
  it('still cleans up remaining replaced files and finishes recheck when one delete fails', async () => {
    // Ahead of the real time, when the account is linked: older clips are not kept.
    let clock = Date.now() + 2 * 3_600_000;
    const context = setup({ now: () => clock });
    const alice = { accountId: 'ava1.ring.account.recheck', email: 'recheck@example.com' };
    await link(context, alice);
    context.fake.setDevices(alice.accountId, [{ id: 'd1', name: 'Driveway' }]);
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['d1'], expiresAt: clock + 86_400_000 }]);

    // 20-minute recording produces 2 parts.
    const baseStart = clock - 20 * 60_000;
    const baseEnd = clock - 5_000;
    context.fake.setEvents('d1', [
      { id: 'ev-long', type: 'motion', start: baseStart, end: baseEnd, preroll: 0 },
    ]);

    clock += 1_000;
    await deliver(
      context.app,
      ringPayload({
        accountId: alice.accountId,
        type: 'motion_detected',
        attributes: { source: 'd1', timestamp: baseStart + 10_000 },
      }),
    ).expect(200);
    await context.queue.idle();

    let nextFileId = 0;
    const removed: string[] = [];
    const backup = createBackup({
      stores: context.stores,
      client: context.client,
      connections: context.connections,
      billing: context.billing,
      logger: silentLogger,
      now: () => clock,
      destination: {
        ready: async () => true,
        save: async () => `drive-file-${++nextFileId}`,
        remove: async (_accountId, fileId) => {
          removed.push(fileId);
          if (fileId === 'drive-file-1') {
            throw new DriveError(500, 'backendError');
          }
        },
      },
    });

    await backup.runDue();
    const afterFirst = (await context.stores.clips.listByAccount(alice.accountId))[0]!;
    expect(afterFirst.saved?.fileIds).toEqual(['drive-file-1', 'drive-file-2']);

    // Ring revises the recording with pre-roll 5 minutes later.
    context.fake.setEvents('d1', [
      { id: 'ev-long', type: 'motion', start: baseStart - 4_000, end: baseEnd, preroll: 4_000 },
    ]);
    clock += 6 * 60_000;
    await backup.runDue();

    const afterRecheck = (await context.stores.clips.listByAccount(alice.accountId))[0]!;
    expect(afterRecheck.saved?.fileIds).toEqual(['drive-file-3', 'drive-file-4']);
    expect(afterRecheck.nextAttemptAt).toBeUndefined();
    // Both old files were attempted even though deleting the first failed.
    expect(removed).toEqual(['drive-file-1', 'drive-file-2']);
  });
});
