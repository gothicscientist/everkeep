import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import http, { type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGoogleOAuth } from '../src/drive/oauth.js';
import { removeUnfinished } from '../src/companion/folder.js';
import { pair, safeSegment, type State, syncOnce } from '../src/companion/sync.js';
import { companionRouter } from '../src/routes/companion.js';
import { createApp } from '../src/app.js';
import { silentLogger } from '../src/log.js';
import { fakeMp4 } from './helpers/fakeRing.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

const account = { accountId: 'ava1.ring.account.hardening', email: 'hardening@example.com' };
const NOW = Date.parse('2026-12-25T20:00:00Z');
const SECOND = 1000;
const DAY = 24 * 60 * 60_000;

const servers: Server[] = [];
const folders: string[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'everkeep-hardening-'));
  folders.push(dir);
  return dir;
}

function spyResponse(status: number, bodyText = '', headers?: Record<string, string>) {
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      if (bodyText) controller.enqueue(new TextEncoder().encode(bodyText));
      controller.close();
    },
    cancel() {
      cancelled = true;
    },
  });
  return {
    response: new Response(stream, { status, headers }),
    wasCancelled: () => cancelled,
  };
}

describe('cleaning up after a power cut', () => {
  /** Like "System Volume Information" on every Windows drive. Returns how to undo it. */
  function protect(folder: string): () => void {
    if (process.platform !== 'win32') {
      chmodSync(folder, 0o000);
      return () => chmodSync(folder, 0o700);
    }
    const { username } = userInfo();
    const icacls = (...args: string[]) => execFileSync('icacls', [folder, ...args], { stdio: 'ignore' });
    icacls('/deny', `${username}:(RD)`);
    return () => icacls('/remove:d', username);
  }

  it('skips a folder it may not open, and still cleans the others', async () => {
    const folder = tempDir();
    const closed = join(folder, 'A closed folder');
    const day = join(folder, 'Front Door', '2026-12-25');
    mkdirSync(closed);
    mkdirSync(day, { recursive: true });
    const half = join(day, '.0123456789ab.part');
    writeFileSync(half, 'half a clip');
    writeFileSync(join(day, 'mine.part'), 'keep');
    const undo = protect(closed);
    try {
      expect(await removeUnfinished(folder)).toBe(1);
    } finally {
      undo();
    }
    expect(existsSync(half)).toBe(false);
    expect(existsSync(join(day, 'mine.part'))).toBe(true);
  });

  it('still says so when the chosen folder itself cannot be read', async () => {
    await expect(removeUnfinished(join(tempDir(), 'gone'))).rejects.toThrow(/ENOENT/);
  });
});

describe('companion sync hardening', () => {
  it('prefixes leading-dot segments so camera names never collide with .everkeep or .part files', () => {
    expect(safeSegment('.everkeep')).toBe('_.everkeep');
    expect(safeSegment('.a1b2c3d4e5f6.part')).toBe('_.a1b2c3d4e5f6.part');
    expect(safeSegment('.hidden')).toBe('_.hidden');
  });

  it('retries truncated or empty downloads instead of marking the clip permanently unreadable', async () => {
    const folder = tempDir();
    const calls: string[] = [];
    const job = {
      clipId: 'clip-trunc',
      version: 'v1',
      files: [{ part: 1, folders: ['Front Door', '2026-12-25'], name: '13-59-35 Motion.mp4' }],
    };

    for (const badResponse of [
      // Truncated relative to Content-Length (starts with valid ftyp, stops short)
      () =>
        new Response(fakeMp4('short'), {
          status: 200,
          headers: { 'Content-Length': '99999' },
        }),
      // Cleanly closed 0-byte body
      () => new Response(new Uint8Array(0), { status: 200 }),
      // Null response body
      () => new Response(null, { status: 200 }),
    ]) {
      calls.length = 0;
      const fetcher = (async (input: string | URL | Request) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith('/api/companion/jobs?can=remove')) return Response.json({ jobs: [job] });
        if (url.includes('/parts/1')) return badResponse();
        return new Response('', { status: 204 });
      }) as typeof fetch;

      const logs: string[] = [];
      const saved = await syncOnce({
        server: 'https://everkeep.example',
        token: 'tok',
        folder,
        state: { clips: {} },
        saveState: async () => {},
        fetch: fetcher,
        log: (m) => logs.push(m),
      });
      expect(saved).toBe(0);
      expect(calls.some((u) => u.endsWith('/unreadable'))).toBe(false);
      expect(calls.some((u) => u.endsWith('/done'))).toBe(false);
      expect(logs).toContain('A download was interrupted. It will be tried again.');
    }
  });

  it('persists state and reports /done even if cleaning up a replaced file fails', async () => {
    const folder = tempDir();
    const mp4 = fakeMp4('new-revision');
    // Put a non-empty directory at the old path so hashFile() fails with EISDIR when inspecting it.
    const oldDir = join(folder, 'Front Door', '2026-12-25', 'old-replaced.mp4');
    mkdirSync(oldDir, { recursive: true });
    writeFileSync(join(oldDir, 'nested'), 'keep');

    const state: State = {
      clips: {
        'clip-1': [{ path: ['Front Door', '2026-12-25', 'old-replaced.mp4'], sha256: 'a'.repeat(64) }],
      },
    };
    let savedStates = 0;
    let doneCalled = false;
    const logs: string[] = [];

    const fetcher = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/api/companion/jobs?can=remove')) {
        return Response.json({
          jobs: [
            {
              clipId: 'clip-1',
              version: 'v2',
              files: [{ part: 1, folders: ['Front Door', '2026-12-25'], name: 'new.mp4' }],
            },
          ],
        });
      }
      if (url.includes('/parts/1')) {
        return new Response(mp4, {
          status: 200,
          headers: { 'Content-Length': String(mp4.length) },
        });
      }
      if (url.endsWith('/done')) {
        doneCalled = true;
        return new Response(null, { status: 204 });
      }
      throw new Error(`unexpected ${url}`);
    }) as typeof fetch;

    const count = await syncOnce({
      server: 'https://everkeep.example',
      token: 'tok',
      folder,
      state,
      saveState: async () => {
        savedStates += 1;
      },
      fetch: fetcher,
      log: (m) => logs.push(m),
    });

    expect(count).toBe(1);
    expect(savedStates).toBe(1);
    expect(doneCalled).toBe(true);
    expect(state.clips['clip-1']?.[0]?.path).toEqual(['Front Door', '2026-12-25', 'new.mp4']);
    expect(readFileSync(join(folder, 'Front Door', '2026-12-25', 'new.mp4'))).toEqual(mp4);
    expect(logs.some((m) => m.includes('Could not remove replaced file'))).toBe(true);
  });

  it('cancels discarded HTTP bodies in pair(), syncOnce(), and googleOAuth.revoke()', async () => {
    const startErr = spyResponse(503, 'busy');
    await expect(
      pair({
        server: 'https://everkeep.example',
        name: 'PC',
        show: () => {},
        fetch: (async () => startErr.response) as typeof fetch,
      }),
    ).rejects.toThrow('503');
    expect(startErr.wasCancelled()).toBe(true);

    const jobsErr = spyResponse(502, 'down');
    await expect(
      syncOnce({
        server: 'https://everkeep.example',
        token: 'tok',
        folder: tempDir(),
        state: { clips: {} },
        saveState: async () => {},
        fetch: (async () => jobsErr.response) as typeof fetch,
      }),
    ).rejects.toThrow('502');
    expect(jobsErr.wasCancelled()).toBe(true);

    const revokeOk = spyResponse(200, '{}');
    const revokeErr = spyResponse(400, '{"error":"invalid_token"}');
    const oauth = createGoogleOAuth(
      {
        clientId: 'cid',
        clientSecret: 'csec',
        authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenUrl: 'https://oauth2.googleapis.com/token',
        revokeUrl: 'https://oauth2.googleapis.com/revoke',
        apiBaseUrl: 'https://www.googleapis.com',
      },
      'https://everkeep.example/api/drive/callback',
      (async (_u, _i) => (revokeOk.wasCancelled() ? revokeErr.response : revokeOk.response)) as typeof fetch,
    );
    await oauth.revoke('rt-1');
    expect(revokeOk.wasCancelled()).toBe(true);
    await expect(oauth.revoke('rt-2')).rejects.toThrow('revoke 400');
    expect(revokeErr.wasCancelled()).toBe(true);
  });
});

describe('companion server route hardening', () => {
  async function linkedCompanion(maxClipBytes?: number) {
    const context = setup({ companion: true });
    vi.setSystemTime(NOW - 60 * SECOND);
    const linkedRes = await link(context, account);
    vi.setSystemTime(NOW);
    const cookie = linkedRes.headers['set-cookie']![0]!.split(';')[0]!;
    context.fake.setDevices(account.accountId, [{ id: 'd1', name: 'Front Door' }]);
    context.fake.setSubscriptions(account.accountId, [
      { devices: ['d1'], expiresAt: NOW + 40 * DAY },
    ]);
    const rec = {
      id: 'event-1',
      type: 'motion' as const,
      start: NOW - 30 * SECOND,
      end: NOW - 5 * SECOND,
      preroll: 0,
    };
    context.fake.setEvents('d1', [rec]);

    const app =
      maxClipBytes === undefined
        ? context.app
        : createApp({
            logger: silentLogger,
            trustedProxies: 0,
            routers: [
              companionRouter({
                sessions: context.sessions,
                stores: context.stores,
                client: context.client,
                connections: context.connections,
                billing: context.billing,
                keep: context.keep,
                logger: silentLogger,
                publicBaseUrl: ORIGIN,
                maxClipBytes,
                onPaired: () => {},
              }).router,
            ],
          });

    const startRes = await request(app)
      .post('/api/companion/pair/start')
      .send({ name: 'NAS' })
      .expect(201);
    await request(app)
      .post('/api/companion/approve')
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({
        accountId: account.accountId,
        timeZone: 'America/Chicago',
        code: startRes.body.code,
      })
      .expect(200);
    const pollRes = await request(app)
      .post('/api/companion/pair/poll')
      .send({ secret: startRes.body.secret })
      .expect(200);

    const body = ringPayload({
      accountId: account.accountId,
      type: 'motion_detected',
      attributes: { source: 'd1', timestamp: NOW - 25 * SECOND, sub_type: 'human' },
    });
    await deliver(context.app, body).expect(200);
    await context.queue.idle();
    await context.backup.runDue();

    return { ...context, app, token: pollRes.body.token as string, rec };
  }

  it('does not skip a newer revised recording version when Ring returns 422 for an older version', async () => {
    const context = await linkedCompanion();
    const [record] = await context.stores.clips.listByAccount(account.accountId);
    const oldVersion = record!.recording!.version;
    const newVersion = `${record!.recording!.start - 4000}-${record!.recording!.end}-4000`;

    const origOpenClip = context.client.openClip;
    context.client.openClip = async (...args) => {
      // Simulate worker revising the clip while Ring is answering 422 for the old version.
      const latest = await context.stores.clips.get(record!.id);
      await context.stores.clips.update({
        ...latest!,
        recording: { ...latest!.recording!, version: newVersion },
      });
      context.fake.failNext('POST /v1/devices/d1/media/video/download', 422, 422); // also without sound
      return origOpenClip(...args);
    };

    await request(context.app)
      .get(`/api/companion/clips/${record!.id}/parts/1?version=${encodeURIComponent(oldVersion)}`)
      .set('Authorization', `Bearer ${context.token}`)
      .expect(410);

    // The clip must NOT be marked not_saved, and the new version must still be offered!
    const after = await context.stores.clips.get(record!.id);
    expect(after?.status).toBe('waiting');
    const jobsRes = await request(context.app)
      .get('/api/companion/jobs')
      .set('Authorization', `Bearer ${context.token}`)
      .expect(200);
    expect(jobsRes.body.jobs).toHaveLength(1);
    expect(jobsRes.body.jobs[0].version).toBe(newVersion);
  });

  it('rejects oversized companion clip responses with 502 and cancels the upstream body', async () => {
    const context = await linkedCompanion(16);
    const [record] = await context.stores.clips.listByAccount(account.accountId);
    const version = record!.recording!.version;

    let cancelled = false;
    context.client.openClip = async () => ({
      partial: false,
      sound: false,
      response: new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(64));
            controller.close();
          },
          cancel() {
            cancelled = true;
          },
        }),
        { status: 200, headers: { 'Content-Length': '64' } },
      ),
    });

    await request(context.app)
      .get(`/api/companion/clips/${record!.id}/parts/1?version=${encodeURIComponent(version)}`)
      .set('Authorization', `Bearer ${context.token}`)
      .expect(502);
    expect(cancelled).toBe(true);
  });
});

describe('multipart upload abort cleanup', () => {
  it('handles client disconnect mid-multipart upload without hanging or crashing', async () => {
    const context = setup();
    const linkedRes = await link(context, account);
    const cookie = linkedRes.headers['set-cookie']![0]!.split(';')[0]!;
    const createRes = await request(context.app)
      .post('/api/incidents')
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ title: 'Abort test' })
      .expect(303);
    const incidentId = createRes.headers.location!.split('/').pop()!;

    const server = context.app.listen(0);
    servers.push(server);
    await new Promise((done) => server.once('listening', done));
    const port = (server.address() as AddressInfo).port;

    await new Promise<void>((resolve) => {
      const req = http.request({
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: `/api/incidents/${incidentId}/upload`,
        headers: {
          Cookie: cookie,
          Origin: ORIGIN,
          'Content-Type': 'multipart/form-data; boundary=----EverkeepAbort',
          'Transfer-Encoding': 'chunked',
        },
      });
      req.on('error', () => resolve());
      req.write(
        '------EverkeepAbort\r\nContent-Disposition: form-data; name="file"; filename="cut.mp4"\r\nContent-Type: video/mp4\r\n\r\npartial-bytes',
      );
      setTimeout(() => {
        req.destroy();
        resolve();
      }, 40);
    });

    // Server remains healthy and responsive after mid-upload disconnect.
    await request(context.app).get('/healthz').expect(200);
    expect(existsSync(join(tmpdir()))).toBe(true);
  });
});
