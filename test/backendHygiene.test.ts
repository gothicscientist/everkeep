import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NoDestinationError } from '../src/backup/destination.js';
import { createBackup } from '../src/backup/worker.js';
import { claimFolder } from '../src/companion/folder.js';
import { type State, syncOnce } from '../src/companion/sync.js';
import { createTokenCipher } from '../src/crypto.js';
import { createDriveApi, DriveError } from '../src/drive/api.js';
import { silentLogger } from '../src/log.js';
import { createDatabaseBackup } from '../src/ops/databaseBackup.js';
import { createRingClient } from '../src/ring/client.js';
import { createRingHttp, RingApiError } from '../src/ring/http.js';
import { openSqliteStores } from '../src/store/sqlite.js';
import { fakeMp4 } from './helpers/fakeRing.js';
import { link, setup } from './helpers/setup.js';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'everkeep-hygiene-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

/** Creates a Response whose body stream records whether `.cancel()` was called. */
function trackedResponse(
  status: number,
  headers: Record<string, string>,
  onCancel: () => void,
): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('ignored-body'));
      controller.close();
    },
    cancel() {
      onCancel();
    },
  });
  return new Response(body, { status, headers });
}

describe('Google Drive API response-body hygiene & resumable range guards', () => {
  it('cancels unconsumed bodies on upload session start, 308/503 retries, probe, trash, delete, and 404 info', async () => {
    const cancelled: string[] = [];
    let uploadStep = 0;

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.includes('uploadType=resumable')) {
        return trackedResponse(
          200,
          { Location: 'https://www.googleapis.com/upload/session-1' },
          () => cancelled.push('session-start'),
        );
      }
      if (url === 'https://www.googleapis.com/upload/session-1' && method === 'PUT') {
        const range = new Headers(init?.headers).get('Content-Range');
        if (range === 'bytes */10') {
          return trackedResponse(308, { Range: 'bytes=0-3' }, () =>
            cancelled.push(`probe-${uploadStep}`),
          );
        }
        uploadStep += 1;
        if (uploadStep === 1) {
          return trackedResponse(503, {}, () => cancelled.push('put-503'));
        }
        if (uploadStep === 2) {
          return trackedResponse(308, {}, () => cancelled.push('put-308'));
        }
        return Response.json({ id: 'uploaded-file-1' }, { status: 200 });
      }
      if (method === 'PATCH') {
        return trackedResponse(200, {}, () => cancelled.push('trash'));
      }
      if (method === 'DELETE') {
        return trackedResponse(200, {}, () => cancelled.push('delete-200'));
      }
      if (method === 'GET' && url.includes('fields=size')) {
        return trackedResponse(404, {}, () => cancelled.push('info-404'));
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const api = createDriveApi('https://www.googleapis.com', fakeFetch, {
      sleep: async () => {},
    });

    const id = await api.upload('tok', {
      name: 'clip.mp4',
      parentId: 'folder-1',
      mimeType: 'video/mp4',
      appProperties: { everkeep_clip: 'k1' },
      data: Buffer.from('0123456789'),
    });
    expect(id).toBe('uploaded-file-1');

    await api.trash('tok', 'file-1');
    expect(await api.info('tok', 'missing-file')).toBeUndefined();
    await api.delete('tok', 'file-1');

    expect(cancelled).toEqual([
      'session-start',
      'put-503',
      'probe-1',
      'put-308',
      'probe-2',
      'trash',
      'info-404',
      'delete-200',
    ]);
  });

  it('rejects out-of-bounds Range on a 308 resumable upload probe instead of sending an invalid Content-Range', async () => {
    const putRanges: (string | null)[] = [];
    let probeSeen = false;

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('uploadType=resumable')) {
        return new Response(null, {
          status: 200,
          headers: { Location: 'https://www.googleapis.com/upload/session-bad-range' },
        });
      }
      const range = new Headers(init?.headers).get('Content-Range');
      putRanges.push(range);
      if (range === 'bytes */10') {
        probeSeen = true;
        // Claims byte 9 was received (offset 10 == total), which cannot be resumed with a 308 PUT.
        return new Response(null, { status: 308, headers: { Range: 'bytes=0-9' } });
      }
      return new Response(null, { status: 308 });
    };

    const api = createDriveApi('https://www.googleapis.com', fakeFetch, {
      sleep: async () => {},
    });

    await expect(
      api.upload('tok', {
        name: 'clip.mp4',
        parentId: 'folder-1',
        mimeType: 'video/mp4',
        appProperties: { everkeep_clip: 'k1' },
        data: Buffer.from('0123456789'),
      }),
    ).rejects.toThrow(DriveError);

    expect(probeSeen).toBe(true);
    // Must not issue a second data PUT with invalid Content-Range bytes 10-9/10.
    expect(putRanges).toEqual([null, 'bytes */10']);
  });
});

describe('Ring HTTP global 429 rate-limit coordination', () => {
  it('propagates headerless 429 cooldown to concurrent authenticated callers and re-checks lockouts during retry sleep', async () => {
    let clock = 1_000_000;
    let calls = 0;
    let releaseFirstSleep!: () => void;
    const firstSleeping = new Promise<void>((resolve) => {
      releaseFirstSleep = resolve;
    });
    const waits: number[] = [];

    const http = createRingHttp({
      userAgent: 'Everkeep/0.1.0',
      random: () => 0,
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        if (waits.length === 1) {
          // While request A is sleeping on its 1s retry backoff, request B triggers a 60s lockout.
          await firstSleeping;
        } else {
          clock += ms;
        }
      },
      fetch: async (input) => {
        calls += 1;
        const url = String(input);
        if (url.endsWith('/req-a')) {
          // Headerless 429 on first attempt -> 1000ms fallback cooldown.
          return new Response(null, { status: 429 });
        }
        if (url.endsWith('/req-b')) {
          return new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
        }
        return new Response('ok', { status: 200 });
      },
    });

    // Start request A: gets headerless 429, sets 1s cooldown, enters retry sleep.
    const reqA = http({
      operation: 'device list',
      method: 'GET',
      url: 'https://api.amazonvision.com/req-a',
      hardwareId: 'hw-1',
      accessToken: 'tok-a',
    });

    // Let request A hit fetch and enter sleep.
    await Promise.resolve();
    await Promise.resolve();

    // Unauthenticated token call must NOT be held by the authenticated 429 cooldown.
    const tokenRes = await http({
      operation: 'token refresh',
      method: 'POST',
      url: 'https://oauth.ring.com/oauth/token',
      hardwareId: 'hw-1',
    });
    expect(tokenRes.status).toBe(200);

    // Concurrent authenticated request B sees the 1s headerless cooldown, waits, then gets a 60s 429.
    const resB = await http({
      operation: 'device list',
      method: 'GET',
      url: 'https://api.amazonvision.com/req-b',
      hardwareId: 'hw-2',
      accessToken: 'tok-b',
    });
    expect(resB.status).toBe(429);
    // Request B waited for request A's headerless 429 cooldown (1000ms) before firing.
    expect(waits).toEqual([1000, 1000]);

    // Wake request A up: its retry loop must notice the 60s lockout and NOT call fetch again.
    const callsBeforeWake = calls;
    releaseFirstSleep();
    const resA = await reqA;
    expect(resA.status).toBe(429);
    expect(resA.headers.get('retry-after')).toBe('60');
    expect(calls).toBe(callsBeforeWake);
  });
});

describe('Backup worker recheck cancellation, E2EE, and clean stop', () => {
  const alice = { accountId: 'account-alice', email: 'alice@example.com' };

  it('does not resurrect nextAttemptAt when a saved clip recheck is cancelled mid-flight', async () => {
    const ctx = setup();
    await link(ctx, alice);
    let clock = Date.now() + 60_000;
    const savedAt = clock;
    const clipId = 'clip-recheck-cancel';
    let listEventsCalls = 0;

    await ctx.stores.clips.add({
      id: clipId,
      accountId: alice.accountId,
      deviceId: 'cam-1',
      kind: 'motion',
      eventTime: savedAt,
      createdAt: savedAt,
      eventId: 'ev-1',
      status: 'saved',
      saved: {
        start: savedAt - 5_000,
        end: savedAt + 10_000,
        prerollOffset: null,
        fileIds: ['drive-1'],
        files: [{ id: 'drive-1', name: 'clip.mp4', bytes: 100, sha256: 'a'.repeat(64), savedAt }],
      },
      nextAttemptAt: savedAt + 5 * 60_000,
      attempts: 0,
    });

    clock = savedAt + 5 * 60_000 + 1;
    const fakeClient = {
      ...createRingClient({
        clientId: 'c',
        clientSecret: 's',
        tokenUrl: 'https://oauth.ring.com/oauth/token',
        apiBaseUrl: 'https://api.amazonvision.com',
        http: createRingHttp({ userAgent: 'Everkeep/0.1.0' }),
      }),
      listEvents: async () => {
        listEventsCalls += 1;
        // Simulate subscription revocation / device removal cancelling the clip mid-recheck.
        await ctx.stores.clips.cancel(clipId, 'not_subscribed');
        throw new RingApiError('event history read', 503);
      },
    };

    const backup = createBackup({
      stores: ctx.stores,
      client: fakeClient,
      connections: ctx.connections,
      billing: ctx.billing,
      destination: { ready: async () => true, save: async () => 'drive-2', remove: async () => {} },
      logger: silentLogger,
      now: () => clock,
    });

    await backup.runDue();

    expect(listEventsCalls).toBe(1);
    const after = await ctx.stores.clips.get(clipId);
    expect(after?.status).toBe('saved');
    expect(after?.saved?.fileIds).toEqual(['drive-1']);
    expect(after?.nextAttemptAt).toBeUndefined();
  });

  it('skips re-downloading revised clips when encryption was enabled after the first save', async () => {
    const ctx = setup();
    await link(ctx, alice);
    const savedAt = Date.now() + 60_000;
    const clipId = 'clip-recheck-e2ee';
    let encryptionChecks = 0;
    let downloadCalls = 0;

    await ctx.stores.clips.add({
      id: clipId,
      accountId: alice.accountId,
      deviceId: 'cam-1',
      kind: 'motion',
      eventTime: savedAt,
      createdAt: savedAt,
      eventId: 'ev-1',
      status: 'saved',
      saved: {
        start: savedAt - 5_000,
        end: savedAt + 10_000,
        prerollOffset: null,
        fileIds: ['drive-1'],
        files: [{ id: 'drive-1', name: 'clip.mp4', bytes: 100, sha256: 'a'.repeat(64), savedAt }],
      },
      nextAttemptAt: savedAt + 5 * 60_000,
      attempts: 0,
    });

    const fakeClient = {
      ...createRingClient({
        clientId: 'c',
        clientSecret: 's',
        tokenUrl: 'https://oauth.ring.com/oauth/token',
        apiBaseUrl: 'https://api.amazonvision.com',
        http: createRingHttp({ userAgent: 'Everkeep/0.1.0' }),
      }),
      listEvents: async () => [
        { id: 'ev-1', start: savedAt - 10_000, end: savedAt + 10_000, prerollOffset: 5_000 },
      ],
      isVideoEncrypted: async () => {
        encryptionChecks += 1;
        return true;
      },
      downloadClip: async () => {
        downloadCalls += 1;
        return { data: fakeMp4('revised'), partial: false, sound: false };
      },
    };

    const backup = createBackup({
      stores: ctx.stores,
      client: fakeClient,
      connections: ctx.connections,
      billing: ctx.billing,
      destination: { ready: async () => true, save: async () => 'drive-2', remove: async () => {} },
      logger: silentLogger,
      now: () => savedAt + 5 * 60_000 + 1,
    });

    await backup.runDue();

    expect(encryptionChecks).toBe(1);
    expect(downloadCalls).toBe(0);
    const after = await ctx.stores.clips.get(clipId);
    expect(after?.saved?.fileIds).toEqual(['drive-1']);
    expect(after?.nextAttemptAt).toBeUndefined();
  });

  it('stops recheck immediately without retrying when Drive is disconnected or revision returns 422', async () => {
    const ctx = setup();
    await link(ctx, alice);
    const savedAt = Date.now() + 60_000;

    for (const [clipId, mode] of [
      ['clip-recheck-nodest', 'no_dest'],
      ['clip-recheck-422', 'ring_422'],
    ] as const) {
      let downloadCalls = 0;
      await ctx.stores.clips.add({
        id: clipId,
        accountId: alice.accountId,
        deviceId: 'cam-1',
        kind: 'motion',
        eventTime: savedAt,
        createdAt: savedAt,
        eventId: `ev-${clipId}`,
        status: 'saved',
        saved: {
          start: savedAt - 5_000,
          end: savedAt + 10_000,
          prerollOffset: null,
          fileIds: ['drive-1'],
          files: [{ id: 'drive-1', name: 'clip.mp4', bytes: 100, sha256: 'a'.repeat(64), savedAt }],
        },
        nextAttemptAt: savedAt + 5 * 60_000,
        attempts: 0,
      });

      const fakeClient = {
        ...createRingClient({
          clientId: 'c',
          clientSecret: 's',
          tokenUrl: 'https://oauth.ring.com/oauth/token',
          apiBaseUrl: 'https://api.amazonvision.com',
          http: createRingHttp({ userAgent: 'Everkeep/0.1.0' }),
        }),
        listEvents: async () => [
          {
            id: `ev-${clipId}`,
            start: savedAt - 10_000,
            end: savedAt + 10_000,
            prerollOffset: 5_000,
          },
        ],
        isVideoEncrypted: async () => false,
        downloadClip: async () => {
          downloadCalls += 1;
          if (mode === 'ring_422') throw new RingApiError('media download', 422);
          return { data: fakeMp4('revised'), partial: false, sound: false };
        },
      };

      const backup = createBackup({
        stores: ctx.stores,
        client: fakeClient,
        connections: ctx.connections,
        billing: ctx.billing,
        destination: {
          ready: async () => false,
          save: async () => {
            throw new NoDestinationError();
          },
          remove: async () => {},
        },
        logger: silentLogger,
        now: () => savedAt + 5 * 60_000 + 1,
      });

      await backup.runDue();

      expect(downloadCalls).toBe(1);
      const after = await ctx.stores.clips.get(clipId);
      expect(after?.saved?.fileIds).toEqual(['drive-1']);
      expect(after?.nextAttemptAt).toBeUndefined();
    }
  });
});

describe('Companion sync in-memory state rollback on saveState failure', () => {
  it('restores in-memory state.clips when saveState throws', async () => {
    const folder = makeTempDir();
    await claimFolder(folder);
    const clipBytes = fakeMp4('companion-clip');
    const prior = [{ path: ['Front Door', '2026-12', 'old.mp4'], sha256: 'b'.repeat(64) }];
    const state: State = { clips: { 'clip-1': prior } };

    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/api/companion/jobs?can=remove')) {
        return Response.json({
          jobs: [
            {
              clipId: 'clip-1',
              version: 'v2',
              files: [{ part: 1, folders: ['Front Door', '2026-12'], name: 'new.mp4' }],
            },
          ],
        });
      }
      if (url.includes('/api/companion/clips/clip-1/parts/1')) {
        return new Response(new Uint8Array(clipBytes), {
          status: 200,
          headers: { 'Content-Length': String(clipBytes.length) },
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    };

    const count = await syncOnce({
      server: 'https://everkeep.example',
      token: 'tok-1',
      folder,
      state,
      saveState: async () => {
        throw new Error('disk write failed');
      },
      fetch: fakeFetch,
    });

    expect(count).toBe(0);
    // In-memory state must still point to the previous revision persisted on disk.
    expect(state.clips['clip-1']).toEqual(prior);
  });
});

describe('Database backup pruning safety for .replaced- files', () => {
  it('prunes old stamped .replaced- files and WAL/SHM siblings without touching non-timestamped files', async () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'everkeep.db');
    const backupDir = join(dir, 'backups');
    const key = randomBytes(32);

    const stores = openSqliteStores(dbPath);
    stores.checkKey(createTokenCipher(key));
    stores.close();

    const oldReplaced = join(dir, 'everkeep.db.replaced-20261201T000000Z');
    const oldReplacedWal = `${oldReplaced}-wal`;
    const freshReplaced = join(dir, 'everkeep.db.replaced-20261224T000000Z');
    const unrelatedNote = join(dir, 'everkeep.db.replaced-notes');
    writeFileSync(oldReplaced, 'old');
    writeFileSync(oldReplacedWal, 'old-wal');
    writeFileSync(freshReplaced, 'fresh');
    writeFileSync(unrelatedNote, 'keep-me');

    const backup = createDatabaseBackup({
      databasePath: dbPath,
      folder: backupDir,
      key,
      logger: silentLogger,
      now: () => Date.parse('2026-12-25T12:00:00Z'),
    });

    await backup.run();

    expect(existsSync(oldReplaced)).toBe(false);
    expect(existsSync(oldReplacedWal)).toBe(false);
    expect(existsSync(freshReplaced)).toBe(true);
    expect(existsSync(unrelatedNote)).toBe(true);
  });
});
