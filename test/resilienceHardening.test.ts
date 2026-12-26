import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createAwsCredentials } from '../src/aws/credentials.js';
import { openTokenKey } from '../src/aws/kms.js';
import { createS3Upload } from '../src/aws/s3.js';
import { createBackup } from '../src/backup/worker.js';
import { loadTokenKeyConfig } from '../src/config.js';
import { createTokenCipher } from '../src/crypto.js';
import { silentLogger } from '../src/log.js';
import { createDatabaseBackup } from '../src/ops/databaseBackup.js';
import { createRingClient } from '../src/ring/client.js';
import { createRingHttp, RingApiError } from '../src/ring/http.js';
import { openSqliteStores } from '../src/store/sqlite.js';
import type { Stores } from '../src/store/types.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

const alice = { accountId: 'account-alice', email: 'alice@example.com' };
const AUTH = { accessToken: 'tok', hardwareId: '11111111-1111-1111-1111-111111111111' };
const MP4 = Buffer.from('\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom', 'latin1');
const SHA256_A = 'a'.repeat(64);
const SHA256_B = 'b'.repeat(64);

async function linkCookie(context: ReturnType<typeof setup>, account = alice): Promise<string[]> {
  const res = await link(context, account);
  return res.headers['set-cookie'] as unknown as string[];
}

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'everkeep-resilience-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Backup worker & companion concurrency safety', () => {
  it('skips a due clip cancelled mid-pass instead of downloading from a stale snapshot', async () => {
    const context = setup();
    await link(context, alice);
    context.fake.setDevices(alice.accountId, [{ id: 'porch', name: 'Porch' }]);
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['porch'] }]);

    const t1 = Date.now() + 1_000;
    const t2 = t1 + 20_000;
    context.fake.setEvents('porch', [
      { id: 'ev-1', type: 'motion', start: t1 - 5_000, end: t1 + 5_000, preroll: 1000 },
      { id: 'ev-2', type: 'motion', start: t2 - 5_000, end: t2 + 5_000, preroll: 1000 },
    ]);

    await deliver(
      context.app,
      ringPayload({
        accountId: alice.accountId,
        type: 'motion_detected',
        attributes: { source: 'porch', timestamp: t1 },
      }),
    ).expect(200);
    await deliver(
      context.app,
      ringPayload({
        accountId: alice.accountId,
        type: 'motion_detected',
        attributes: { source: 'porch', timestamp: t2 },
      }),
    ).expect(200);
    await context.queue.idle();

    const clips = await context.stores.clips.listByAccount(alice.accountId);
    expect(clips).toHaveLength(2);
    const clip2 = clips.find((c) => c.eventTime === t2)!;

    // Intercept destination.save for clip 1 to simulate WH-09 revoking clip 2 mid-pass.
    const savedKeys: string[] = [];
    const backup = createBackup({
      stores: context.stores,
      client: context.client,
      connections: context.connections,
      billing: context.billing,
      logger: silentLogger,
      now: () => t2 + 60_000,
      destination: {
        ready: () => Promise.resolve(true),
        async save(_accountId, file) {
          savedKeys.push(file.key);
          // Cancel clip 2 right while clip 1 is uploading.
          const current2 = await context.stores.clips.get(clip2.id);
          if (current2 && current2.status === 'waiting') {
            await context.stores.clips.update({
              ...current2,
              status: 'not_saved',
              reason: 'not_subscribed',
              nextAttemptAt: undefined,
            });
          }
          return `drive-${savedKeys.length}`;
        },
        remove: async () => {},
      },
    });

    await backup.runDue();

    expect(savedKeys).toHaveLength(1);
    const after2 = await context.stores.clips.get(clip2.id);
    expect(after2?.status).toBe('not_saved');
    expect(after2?.reason).toBe('not_subscribed');
    expect(after2?.nextAttemptAt).toBeUndefined();
    expect(after2?.saved).toBeUndefined();
  });

  it('does not overwrite a mid-flight cancellation when a transient error occurs', async () => {
    const context = setup();
    await link(context, alice);
    context.fake.setDevices(alice.accountId, [{ id: 'porch', name: 'Porch' }]);
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['porch'] }]);

    const t1 = Date.now() + 1_000;
    context.fake.setEvents('porch', [
      { id: 'ev-1', type: 'motion', start: t1 - 5_000, end: t1 + 5_000, preroll: 1000 },
    ]);
    await deliver(
      context.app,
      ringPayload({
        accountId: alice.accountId,
        type: 'motion_detected',
        attributes: { source: 'porch', timestamp: t1 },
      }),
    ).expect(200);
    await context.queue.idle();
    const [clip] = await context.stores.clips.listByAccount(alice.accountId);

    const backup = createBackup({
      stores: context.stores,
      client: context.client,
      connections: context.connections,
      billing: context.billing,
      logger: silentLogger,
      now: () => t1 + 60_000,
      destination: {
        ready: () => Promise.resolve(true),
        async save() {
          // Simulate subscription deactivation cancelling the clip while upload fails transiently.
          await context.stores.clips.update({
            ...clip!,
            status: 'not_saved',
            reason: 'not_subscribed',
            nextAttemptAt: undefined,
          });
          throw new Error('temporary network blip');
        },
        remove: async () => {},
      },
    });

    await backup.runDue();

    const after = await context.stores.clips.get(clip!.id);
    expect(after?.status).toBe('not_saved');
    expect(after?.reason).toBe('not_subscribed');
    expect(after?.nextAttemptAt).toBeUndefined();
  });

  it('preserves concurrent Google Drive metadata when companion reports done or unreadable', async () => {
    const context = setup({ companion: true, trustedProxies: 1 });
    const cookie = await linkCookie(context, alice);

    // Pair a companion cleanly.
    const start = await request(context.app)
      .post('/api/companion/pair/start')
      .send({ name: 'Home-NAS' })
      .expect(201);
    await request(context.app)
      .post('/api/companion/approve')
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ accountId: alice.accountId, code: start.body.code, timeZone: 'America/New_York' })
      .expect(200);
    const poll = await request(context.app)
      .post('/api/companion/pair/poll')
      .send({ secret: start.body.secret })
      .expect(200);
    const token = poll.body.token as string;

    const now = Date.now() + 60_000;
    const clipId = 'clip-race-1';
    const baseClip = {
      id: clipId,
      accountId: alice.accountId,
      deviceId: 'porch',
      kind: 'motion' as const,
      eventTime: now - 30_000,
      createdAt: now - 30_000,
      status: 'waiting' as const,
      reason: 'waiting_for_pc' as const,
      attempts: 0,
      recording: {
        start: now - 35_000,
        end: now - 20_000,
        prerollOffset: 1000,
        version: 'v1',
      },
    };
    await context.stores.clips.add(baseClip);

    // Wrap putCopy to simulate Drive finishing right after companion reads `ownRecord` and calls `putCopy`.
    const originalPutCopy: Stores['companions']['putCopy'] = context.stores.companions.putCopy;
    let injectDriveSave = true;
    context.stores.companions.putCopy = async (copy) => {
      await originalPutCopy(copy);
      if (injectDriveSave) {
        injectDriveSave = false;
        const current = (await context.stores.clips.get(clipId))!;
        await context.stores.clips.update({
          ...current,
          status: 'saved',
          reason: undefined,
          saved: {
            start: current.recording!.start,
            end: current.recording!.end,
            prerollOffset: 1000,
            fileIds: ['drive-file-1'],
            files: [
              {
                id: 'drive-file-1',
                name: 'Porch.mp4',
                bytes: MP4.length,
                sha256: SHA256_A,
                savedAt: now,
              },
            ],
          },
        });
      }
    };

    await request(context.app)
      .post(`/api/companion/clips/${clipId}/done`)
      .set('Authorization', `Bearer ${token}`)
      .send({ version: 'v1', files: [{ bytes: MP4.length, sha256: SHA256_B }], partial: false })
      .expect(204);

    const afterDone = await context.stores.clips.get(clipId);
    expect(afterDone?.status).toBe('saved');
    expect(afterDone?.saved?.fileIds).toEqual(['drive-file-1']);
    expect(afterDone?.saved?.files?.[0]?.sha256).toBe(SHA256_A);

    // Also verify skip()/unreadable never clobbers a clip that Drive just saved concurrently.
    const clipId2 = 'clip-race-2';
    await context.stores.clips.add({ ...baseClip, id: clipId2 });
    injectDriveSave = false;
    context.stores.companions.putCopy = async (copy) => {
      await originalPutCopy(copy);
      const current = (await context.stores.clips.get(clipId2))!;
      await context.stores.clips.update({
        ...current,
        status: 'saved',
        reason: undefined,
        saved: {
          start: current.recording!.start,
          end: current.recording!.end,
          prerollOffset: 1000,
          fileIds: ['drive-file-2'],
        },
      });
    };

    await request(context.app)
      .post(`/api/companion/clips/${clipId2}/unreadable`)
      .set('Authorization', `Bearer ${token}`)
      .send({ version: 'v1' })
      .expect(204);

    const afterSkip = await context.stores.clips.get(clipId2);
    expect(afterSkip?.status).toBe('saved');
    expect(afterSkip?.saved?.fileIds).toEqual(['drive-file-2']);

    // Invalid part numbers return 404 without hitting Ring.
    for (const badPart of ['0', '-1', '1.5', '1abc']) {
      await request(context.app)
        .get(`/api/companion/clips/${clipId}/parts/${badPart}?version=v1`)
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    }
  });

  it('rate-limits /api/companion/pair/poll per IP without blocking other IPs', async () => {
    const context = setup({ companion: true, trustedProxies: 1 });
    for (let i = 0; i < 60; i++) {
      await request(context.app)
        .post('/api/companion/pair/poll')
        .set('X-Forwarded-For', '203.0.113.77')
        .send({ secret: 'missing-secret' })
        .expect(404);
    }
    await request(context.app)
      .post('/api/companion/pair/poll')
      .set('X-Forwarded-For', '203.0.113.77')
      .send({ secret: 'missing-secret' })
      .expect(429);

    // Different IP is unaffected.
    await request(context.app)
      .post('/api/companion/pair/poll')
      .set('X-Forwarded-For', '203.0.113.78')
      .send({ secret: 'missing-secret' })
      .expect(404);
  });
});

describe('Ring HTTP resilience, SSRF redirect guard, and picture deduplication', () => {
  it('retries transient network errors on GET, cancels 429 bodies, and never retries POST network errors', async () => {
    const waits: number[] = [];
    let cancelled = false;
    let getAttempts = 0;
    const http = createRingHttp({
      userAgent: 'Everkeep/0.1',
      random: () => 0,
      sleep: async (ms) => void waits.push(ms),
      fetch: (async (_url, init) => {
        if (init?.method === 'POST') {
          throw new TypeError('socket hang up');
        }
        getAttempts += 1;
        if (getAttempts === 1) throw new TypeError('ECONNRESET');
        if (getAttempts === 2) {
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new Uint8Array([1, 2, 3]));
            },
            cancel() {
              cancelled = true;
            },
          });
          return new Response(stream, { status: 429, headers: { 'Retry-After': '2' } });
        }
        return Response.json({ ok: true });
      }) as typeof fetch,
    });

    const res = await http({
      operation: 'device list',
      method: 'GET',
      url: 'https://api.amazonvision.com/v1/devices',
      hardwareId: AUTH.hardwareId,
    });
    expect(res.status).toBe(200);
    expect(getAttempts).toBe(3);
    expect(cancelled).toBe(true);
    expect(waits).toEqual([1000, 2000]);

    // POST must NOT retry on network error (could double-spend one-time code/nonce).
    let postAttempts = 0;
    const postHttp = createRingHttp({
      userAgent: 'Everkeep/0.1',
      sleep: async () => {},
      fetch: (async () => {
        postAttempts += 1;
        throw new TypeError('connection reset');
      }) as typeof fetch,
    });
    await expect(
      postHttp({
        operation: 'code exchange',
        method: 'POST',
        url: 'https://oauth.ring.com/oauth/token',
        hardwareId: AUTH.hardwareId,
      }),
    ).rejects.toThrow('connection reset');
    expect(postAttempts).toBe(1);
  });

  it('blocks SSRF media redirect targets (metadata IP, loopback, private, and single-label hosts)', async () => {
    const blockedTargets = [
      'https://169.254.169.254/latest/meta-data/',
      'https://127.0.0.1/secret',
      'https://localhost/secret',
      'https://sub.localhost/secret',
      'https://[::1]/secret',
      'https://[::169.254.169.254]/latest/meta-data/',
      'https://[64:ff9b::169.254.169.254]/latest/meta-data/',
      'https://[100::1]/internal',
      'https://[2001:db8::1]/internal',
      'https://10.0.0.5/internal',
      'https://172.16.0.1/internal',
      'https://192.168.1.1/router',
      'https://app/internal',
      'https://caddy.internal/admin',
    ];

    for (const target of blockedTargets) {
      const followUps: string[] = [];
      const client = createRingClient({
        clientId: 'cid',
        clientSecret: 'csec',
        tokenUrl: 'https://oauth.ring.com/oauth/token',
        apiBaseUrl: 'https://api.amazonvision.com',
        http: createRingHttp({
          userAgent: 'Everkeep/0.1',
          fetch: (async (url, init) => {
            if (init?.method === 'POST') {
              return new Response(null, { status: 303, headers: { Location: target } });
            }
            followUps.push(String(url));
            return new Response(MP4, { status: 200 });
          }) as typeof fetch,
        }),
      });

      await expect(
        client.downloadClip(AUTH, 'dev-1', { start: 1000, duration: 5000 }),
      ).rejects.toThrow('unexpected redirect');
      expect(followUps).toEqual([]);
    }
  });

  it('deduplicates simultaneous /clips/:id/picture.jpg fetches without caching images after completion', async () => {
    const context = setup();
    const cookie = await linkCookie(context, alice);
    context.fake.setDevices(alice.accountId, [{ id: 'porch', name: 'Porch', encrypted: false }]);
    await context.coverage.sync(alice.accountId);

    const now = Date.now() + 1_000;
    await context.stores.clips.add({
      id: 'clip-pic-1',
      accountId: alice.accountId,
      deviceId: 'porch',
      kind: 'motion',
      eventTime: now,
      createdAt: now,
      status: 'saved',
      attempts: 0,
    });

    // Delay picture downloads briefly so all 5 requests overlap in flight.
    const origDownload = context.client.downloadPicture;
    let ringCalls = 0;
    context.client.downloadPicture = async (...args) => {
      ringCalls += 1;
      await new Promise((done) => setTimeout(done, 40));
      return origDownload(...args);
    };

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(context.app).get('/clips/clip-pic-1/picture.jpg').set('Cookie', cookie),
      ),
    );
    expect(responses.every((r) => r.status === 200)).toBe(true);
    expect(ringCalls).toBe(1);

    // After the in-flight request finishes, a new request fetches fresh (zero server-side image storage).
    await request(context.app)
      .get('/clips/clip-pic-1/picture.jpg')
      .set('Cookie', cookie)
      .expect(200);
    expect(ringCalls).toBe(2);
  });
});

describe('AWS resilience and restart-safe database backup uploads', () => {
  it('shares a single EC2 IMDSv2 credential refresh across concurrent callers', async () => {
    let tokenCalls = 0;
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      await new Promise((done) => setTimeout(done, 15));
      if (url.endsWith('/api/token')) {
        tokenCalls += 1;
        return new Response('imds-token');
      }
      if (url.endsWith('/security-credentials/')) return new Response('everkeep-role');
      return Response.json({
        AccessKeyId: 'ASIA-SHARED',
        SecretAccessKey: 'sec',
        Token: 'sess',
        Expiration: new Date(Date.now() + 3_600_000).toISOString(),
      });
    }) as typeof fetch;

    const getCreds = createAwsCredentials({ region: 'us-east-1' }, fetchImpl);
    const results = await Promise.all([getCreds(), getCreds(), getCreds(), getCreds()]);
    expect(tokenCalls).toBe(1);
    expect(results.every((c) => c.accessKeyId === 'ASIA-SHARED')).toBe(true);
  });

  it('retries transient KMS 429/503 responses on startup and fails fast on 400', async () => {
    const key = randomBytes(32);
    const config = loadTokenKeyConfig({
      TOKEN_ENCRYPTION_KEY_WRAPPED: 'd3JhcHBlZA==',
      KMS_KEY_ID: 'arn:aws:kms:us-east-1:1:key/k',
      AWS_REGION: 'us-east-1',
      AWS_ACCESS_KEY_ID: 'AKIDEXAMPLE',
      AWS_SECRET_ACCESS_KEY: 'secret-key',
    });

    const waits: number[] = [];
    let attempts = 0;
    const opened = await openTokenKey(
      config,
      (async () => {
        attempts += 1;
        if (attempts === 1) return new Response('throttled', { status: 429, headers: { 'Retry-After': '1' } });
        if (attempts === 2) return new Response('busy', { status: 503 });
        return Response.json({ Plaintext: key.toString('base64') });
      }) as typeof fetch,
      { sleep: async (ms) => void waits.push(ms) },
    );
    expect(opened.equals(key)).toBe(true);
    expect(attempts).toBe(3);
    expect(waits).toEqual([1000, 1000]);

    let permanentAttempts = 0;
    await expect(
      openTokenKey(
        config,
        (async () => {
          permanentAttempts += 1;
          return new Response('bad ciphertext', { status: 400 });
        }) as typeof fetch,
        { sleep: async () => {} },
      ),
    ).rejects.toThrow('AWS KMS answered 400');
    expect(permanentAttempts).toBe(1);
  });

  it('retries transient S3 503/429 uploads and stops immediately on 403', async () => {
    const dir = makeTempDir();
    const filePath = join(dir, 'backup.enc');
    writeFileSync(filePath, 'encrypted-backup-bytes');

    const waits: number[] = [];
    let attempts = 0;
    const upload = createS3Upload(
      {
        bucket: 'everkeep-backups',
        aws: { region: 'us-east-1', accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret-key' },
      },
      (async () => {
        attempts += 1;
        if (attempts === 1) return new Response('SlowDown', { status: 503 });
        if (attempts === 2) return new Response('TooManyRequests', { status: 429, headers: { 'Retry-After': '2' } });
        return new Response('', { status: 200 });
      }) as typeof fetch,
      { sleep: async (ms) => void waits.push(ms) },
    );

    await upload('everkeep-20261225T120000Z.db.enc', filePath);
    expect(attempts).toBe(3);
    expect(waits).toEqual([500, 2000]);

    let deniedAttempts = 0;
    const deniedUpload = createS3Upload(
      {
        bucket: 'everkeep-backups',
        aws: { region: 'us-east-1', accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret-key' },
      },
      (async () => {
        deniedAttempts += 1;
        return new Response('AccessDenied', { status: 403 });
      }) as typeof fetch,
      { sleep: async () => {} },
    );
    await expect(deniedUpload('everkeep-20261225T120000Z.db.enc', filePath)).rejects.toThrow(
      'AWS S3 answered 403',
    );
    expect(deniedAttempts).toBe(1);
  });

  it('persists pending backup upload across server restarts and prunes orphaned pending markers', async () => {
    const dir = makeTempDir();
    const databasePath = join(dir, 'everkeep.db');
    const folder = join(dir, 'backups');
    const key = randomBytes(32);

    const stores = openSqliteStores(databasePath);
    stores.checkKey(createTokenCipher(key));
    stores.close();

    let clock = Date.parse('2026-12-25T12:00:00Z');
    const first = createDatabaseBackup({
      databasePath,
      folder,
      key,
      logger: silentLogger,
      now: () => clock,
      upload: async () => {
        throw new Error('AWS S3 answered 503');
      },
    });
    await expect(first.runIfDue()).rejects.toThrow('503');
    expect(readdirSync(folder).sort()).toEqual([
      'everkeep-20261225T120000Z.db.enc',
      'everkeep-20261225T120000Z.db.enc.pending',
    ]);

    // Simulate a server restart 30 minutes later (< 6h backup interval) with an orphaned pending file too.
    clock += 30 * 60_000;
    writeFileSync(join(folder, 'everkeep-20261224T000000Z.db.enc.pending'), '');
    const uploaded: string[] = [];
    const restarted = createDatabaseBackup({
      databasePath,
      folder,
      key,
      logger: silentLogger,
      now: () => clock,
      upload: async (name) => {
        uploaded.push(name);
      },
    });

    await restarted.runIfDue();
    expect(uploaded).toEqual(['everkeep-20261225T120000Z.db.enc']);
    expect(readdirSync(folder).sort()).toEqual(['everkeep-20261225T120000Z.db.enc']);
  });
});

describe('Ring token rotation concurrency', () => {
  it('reuses an already-rotated token when a second caller receives a staggered 401', async () => {
    const context = setup();
    await link(context, alice);
    const initial = await context.connections.authFor(alice.accountId);
    const refreshesBefore = context.fake.calls('POST', '/oauth/token').length;

    let releaseSecond = () => {};
    const secondBlocked = new Promise<void>((done) => (releaseSecond = done));
    let secondStarted = () => {};
    const secondReady = new Promise<void>((done) => (secondStarted = done));

    // Caller B starts with the old token, waits until Caller A has finished refreshing,
    // and only then receives its staggered 401.
    const seenByB: string[] = [];
    const callB = context.connections.withAuth(alice.accountId, async (auth) => {
      seenByB.push(auth.accessToken);
      if (auth.accessToken === initial.accessToken) {
        secondStarted();
        await secondBlocked;
        throw new RingApiError('device list', 401);
      }
      return 'b-ok';
    });
    await secondReady;

    const seenByA: string[] = [];
    const callA = context.connections.withAuth(alice.accountId, async (auth) => {
      seenByA.push(auth.accessToken);
      if (auth.accessToken === initial.accessToken) {
        throw new RingApiError('device list', 401);
      }
      return 'a-ok';
    });

    expect(await callA).toBe('a-ok');
    expect(context.fake.calls('POST', '/oauth/token')).toHaveLength(refreshesBefore + 1);

    releaseSecond();
    expect(await callB).toBe('b-ok');
    // Caller B reused the token Caller A already stored: Ring was NOT refreshed a second time.
    expect(context.fake.calls('POST', '/oauth/token')).toHaveLength(refreshesBefore + 1);
    expect(seenByA[1]).not.toBe(initial.accessToken);
    expect(seenByB[1]).toBe(seenByA[1]);
  });
});
