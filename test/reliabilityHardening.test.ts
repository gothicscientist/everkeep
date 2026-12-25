import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadDriveConfig, loadEmailConfig } from '../src/config.js';
import { createDriveApi, DriveError } from '../src/drive/api.js';
import { createDriveDestination } from '../src/drive/destination.js';
import { createGoogleOAuth } from '../src/drive/oauth.js';
import { createEmailTransport, EmailSendError } from '../src/email/ses.js';
import { silentLogger } from '../src/log.js';
import { createRingClient } from '../src/ring/client.js';
import { createRingHttp } from '../src/ring/http.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

const alice = { accountId: 'account-alice', email: 'alice@example.com' };
const AUTH = { accessToken: 'tok', hardwareId: '11111111-1111-1111-1111-111111111111' };

function streamFromChunks(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

describe('Google Drive reliability & security hardening', () => {
  it('shares a single OAuth refresh across concurrent Drive operations without racing', async () => {
    const context = setup();
    await link(context, alice);
    let clock = Date.now();
    let refreshCalls = 0;

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === '/token') {
        const form = new URLSearchParams(String(init?.body ?? ''));
        if (form.get('grant_type') === 'authorization_code') {
          return Response.json({
            access_token: 'initial-access',
            refresh_token: 'refresh-1',
            expires_in: 3600,
            scope: 'https://www.googleapis.com/auth/drive.file',
          });
        }
        refreshCalls += 1;
        await new Promise((done) => setTimeout(done, 25));
        return Response.json({
          access_token: `refreshed-access-${refreshCalls}`,
          expires_in: 3600,
        });
      }
      if (url.pathname === '/drive/v3/files' && (init?.method ?? 'GET') === 'GET') {
        return Response.json({ files: [{ id: 'root-folder' }] });
      }
      if (url.pathname.startsWith('/drive/v3/files/')) {
        return new Response(Buffer.from('mp4-bytes'), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    };

    const config = loadDriveConfig({
      GOOGLE_CLIENT_ID: 'gid',
      GOOGLE_CLIENT_SECRET: 'gsec',
    })!;
    const oauth = createGoogleOAuth(config, `${ORIGIN}/api/drive/callback`, fakeFetch, () => clock);
    const api = createDriveApi(config.apiBaseUrl, fakeFetch, {
      sleep: async () => {},
      now: () => clock,
    });
    const dest = createDriveDestination({
      store: context.stores.drive,
      cipher: context.cipher,
      oauth,
      api,
      logger: silentLogger,
      now: () => clock,
    });

    await context.stores.watchErasures((watch) => dest.connect(alice.accountId, 'code-1', watch));
    // Advance within the 5-minute early refresh window.
    clock += 3_400_000;

    const results = await Promise.all([
      dest.download(alice.accountId, 'file-1'),
      dest.download(alice.accountId, 'file-2'),
      dest.download(alice.accountId, 'file-3'),
    ]);

    expect(refreshCalls).toBe(1);
    expect(results.map((b) => b?.toString())).toEqual(['mp4-bytes', 'mp4-bytes', 'mp4-bytes']);
  });

  it('retries 429 and userRateLimitExceeded with Retry-After and backoff', async () => {
    const waits: number[] = [];
    let calls = 0;
    const fakeFetch: typeof fetch = async (input, init) => {
      calls += 1;
      const url = new URL(String(input));
      if (url.pathname === '/drive/v3/files' && (init?.method ?? 'GET') === 'GET') {
        if (calls === 1) {
          return new Response('{}', { status: 429, headers: { 'Retry-After': '2' } });
        }
        if (calls === 2) {
          return Response.json(
            { error: { errors: [{ reason: 'userRateLimitExceeded' }] } },
            { status: 403 },
          );
        }
        return Response.json({ files: [{ id: 'found-1' }] });
      }
      return new Response('unexpected', { status: 500 });
    };

    const api = createDriveApi('https://www.googleapis.com', fakeFetch, {
      sleep: async (ms) => void waits.push(ms),
    });

    expect(await api.find('token', 'everkeep_clip', 'abc')).toBe('found-1');
    expect(calls).toBe(3);
    expect(waits).toEqual([2000, 1000]);
  });

  it('refuses off-origin Google Drive upload session redirects before sending Bearer tokens', async () => {
    const seenUrls: string[] = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      seenUrls.push(String(input));
      if (init?.method === 'POST') {
        return new Response('{}', {
          status: 200,
          headers: { Location: 'https://evil.example/steal-token' },
        });
      }
      return new Response('should never be reached', { status: 200 });
    };

    const api = createDriveApi('https://www.googleapis.com', fakeFetch, {
      sleep: async () => {},
    });

    await expect(
      api.upload('secret-google-token', {
        name: 'clip.mp4',
        parentId: 'folder-1',
        mimeType: 'video/mp4',
        appProperties: { everkeep_clip: 'k' },
        data: Buffer.from('test'),
      }),
    ).rejects.toThrow('unexpected upload session');
    expect(seenUrls).toHaveLength(1);
  });

  it('enforces bounded download size caps for both declared Content-Length and streamed bodies', async () => {
    const declaredFetch: typeof fetch = async () =>
      new Response(Buffer.alloc(200), {
        status: 200,
        headers: { 'Content-Length': '200' },
      });
    const api1 = createDriveApi('https://www.googleapis.com', declaredFetch, {
      maxDownloadBytes: 100,
    });
    await expect(api1.download('tok', 'f1')).rejects.toMatchObject({
      httpStatus: 413,
      reason: 'fileTooLarge',
    });

    const streamedFetch: typeof fetch = async () =>
      new Response(streamFromChunks([new Uint8Array(60), new Uint8Array(60)]), { status: 200 });
    const api2 = createDriveApi('https://www.googleapis.com', streamedFetch, {
      maxDownloadBytes: 100,
    });
    await expect(api2.download('tok', 'f2')).rejects.toBeInstanceOf(DriveError);
  });
});

describe('Ring media download OOM guards', () => {
  it('aborts oversized Ring clip downloads and drops oversized pictures', async () => {
    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/media/video/download') || url.includes('/media/image/download')) {
        return new Response(null, {
          status: 303,
          headers: { Location: 'https://media.ring.example/object?sig=ok' },
        });
      }
      return new Response(streamFromChunks([new Uint8Array(80), new Uint8Array(80)]), {
        status: 200,
      });
    };

    const client = createRingClient({
      clientId: 'c',
      clientSecret: 's',
      tokenUrl: 'https://oauth.ring.com/oauth/token',
      apiBaseUrl: 'https://api.amazonvision.com',
      http: createRingHttp({ userAgent: 'Everkeep/0.1.0', fetch: fakeFetch }),
      maxClipBytes: 100,
      maxPictureBytes: 100,
    });

    await expect(
      client.downloadClip(AUTH, 'cam-1', { start: 1000, duration: 10_000 }),
    ).rejects.toThrow('exceeded 100 bytes');

    expect(await client.downloadPicture(AUTH, 'cam-1', { at: 1000 })).toBeUndefined();
  });
});

describe('Ring billing deactivation hardening (WH-09)', () => {
  it('immediately revokes location-scoped coverage on empty-device deactivation even if reconcile fails', async () => {
    const context = setup();
    await link(context, alice);
    context.fake.setSubscriptions(alice.accountId, [{ locations: ['home'] }]);
    expect(await context.billing.isEntitled(alice.accountId, { deviceId: 'porch', locationId: 'home' })).toBe(true);

    context.fake.failNext('GET /v1/accounts/me/subscriptions', 403);
    await expect(
      context.billing.onSubscriptionEvent(alice.accountId, 'subscription_deactivated', []),
    ).rejects.toThrow();

    expect(await context.billing.isEntitled(alice.accountId, { deviceId: 'porch', locationId: 'home' })).toBe(false);
  });

  it('cancels pending unsaved clip jobs for revoked devices while preserving saved clips', async () => {
    const context = setup();
    await link(context, alice);
    context.fake.setDevices(alice.accountId, [
      { id: 'porch', name: 'Porch' },
      { id: 'driveway', name: 'Driveway' },
    ]);
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['porch', 'driveway'] }]);
    await context.coverage.sync(alice.accountId);
    await context.billing.reconcile(alice.accountId);

    const now = Date.now() + 10_000;
    await context.stores.clips.add({
      id: 'clip-pending-porch',
      accountId: alice.accountId,
      deviceId: 'porch',
      kind: 'motion',
      eventTime: now,
      createdAt: now,
      status: 'waiting',
      nextAttemptAt: now + 60_000,
      attempts: 1,
    });
    await context.stores.clips.add({
      id: 'clip-saved-porch',
      accountId: alice.accountId,
      deviceId: 'porch',
      kind: 'motion',
      eventTime: now + 1_000,
      createdAt: now + 1_000,
      status: 'saved',
      nextAttemptAt: now + 60_000,
      attempts: 0,
      saved: { start: now, end: now + 2_000, prerollOffset: 0, fileIds: ['f1'] },
    });
    await context.stores.clips.add({
      id: 'clip-pending-driveway',
      accountId: alice.accountId,
      deviceId: 'driveway',
      kind: 'motion',
      eventTime: now + 2_000,
      createdAt: now + 2_000,
      status: 'waiting',
      nextAttemptAt: now + 60_000,
      attempts: 1,
    });

    // Porch subscription ends; driveway remains active.
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['driveway'] }]);
    await deliver(
      context.app,
      ringPayload({
        accountId: alice.accountId,
        type: 'subscription_deactivated',
        deviceIds: ['porch'],
      }),
    ).expect(200);
    await context.queue.idle();

    const porchPending = await context.stores.clips.get('clip-pending-porch');
    expect(porchPending?.status).toBe('not_saved');
    expect(porchPending?.reason).toBe('not_subscribed');
    expect(porchPending?.nextAttemptAt).toBeUndefined();

    const porchSaved = await context.stores.clips.get('clip-saved-porch');
    expect(porchSaved?.status).toBe('saved');

    const drivewayPending = await context.stores.clips.get('clip-pending-driveway');
    expect(drivewayPending?.status).toBe('waiting');
    expect(drivewayPending?.nextAttemptAt).toBeDefined();
  });
});

describe('Public endpoint abuse & rate-limit hardening', () => {
  it('validates client_id on /ring/token and throttles repeated failed code exchanges per IP', async () => {
    const context = setup({ trustedProxies: 1 });
    context.fake.addCode('good-code', alice);

    // Mismatched client_id is rejected before calling Ring OAuth.
    await request(context.app)
      .post('/ring/token')
      .set('X-Forwarded-For', '203.0.113.10')
      .type('form')
      .send({ code: 'good-code', client_id: 'other-app' })
      .expect(400);
    expect(context.fake.calls('POST', '/oauth/token')).toHaveLength(0);

    // Matching client_id succeeds.
    await request(context.app)
      .post('/ring/token')
      .set('X-Forwarded-For', '203.0.113.10')
      .type('form')
      .send({ code: 'good-code', client_id: context.ring.clientId })
      .expect(200);

    // 20 failed code exchanges from an abusive IP trigger 429 on the 21st.
    for (let i = 0; i < 20; i++) {
      await request(context.app)
        .post('/ring/token')
        .set('X-Forwarded-For', '203.0.113.99')
        .type('form')
        .send({ code: `bogus-${i}` })
        .expect(400);
    }
    await request(context.app)
      .post('/ring/token')
      .set('X-Forwarded-For', '203.0.113.99')
      .type('form')
      .send({ code: 'bogus-21' })
      .expect(429);
  });

  it('throttles per-IP sign-in code verification attempts without blocking other IPs (POL-22)', async () => {
    const sent: { text: string }[] = [];
    const context = setup({
      trustedProxies: 1,
      emailTransport: {
        async send(message) {
          sent.push({ text: message.text });
          return { messageId: 'm1' };
        },
      },
    });
    await link(context, alice);
    await context.emailAuth.requestSignIn(alice.email, '198.51.100.1');
    const code = /(\d{6})/.exec(sent[0]!.text)![1]!;

    // Flood invalid guesses from attacker IP against an unrelated address.
    for (let i = 0; i < 30; i++) {
      expect(await context.emailAuth.verifyCode('other@example.com', '000000', '198.51.100.99')).toEqual({
        ok: false,
      });
    }
    // Even with the real code, the throttled attacker IP is rejected.
    expect(await context.emailAuth.verifyCode(alice.email, code, '198.51.100.99')).toEqual({
      ok: false,
    });
    // Legitimate customer IP still succeeds cleanly.
    const ok = await context.emailAuth.verifyCode(alice.email, code, '198.51.100.1');
    expect(ok.ok).toBe(true);
  });

  it('rate-limits companion pairing start per IP so one caller cannot exhaust the global queue', async () => {
    const context = setup({ companion: true, trustedProxies: 1 });
    for (let i = 0; i < 20; i++) {
      await request(context.app)
        .post('/api/companion/pair/start')
        .set('X-Forwarded-For', '198.51.100.50')
        .send({ name: `PC-${i}` })
        .expect(201);
    }
    await request(context.app)
      .post('/api/companion/pair/start')
      .set('X-Forwarded-For', '198.51.100.50')
      .send({ name: 'PC-flood' })
      .expect(429);

    // Another customer's IP is unaffected.
    await request(context.app)
      .post('/api/companion/pair/start')
      .set('X-Forwarded-For', '198.51.100.51')
      .send({ name: 'Real-NAS' })
      .expect(201);
  });
});

describe('AWS SES transient retries & single-flight maintenance', () => {
  it('retries SES 429 and 503 with Retry-After and stops immediately on 400', async () => {
    const waits: number[] = [];
    let attempts = 0;
    const retryFetch: typeof fetch = async () => {
      attempts += 1;
      if (attempts === 1) return new Response('slow down', { status: 429, headers: { 'Retry-After': '1' } });
      if (attempts === 2) return new Response('unavailable', { status: 503 });
      return Response.json({ MessageId: 'ses-recovered' }, { status: 200 });
    };
    const sesCfg = loadEmailConfig({
      SES_FROM_EMAIL: 'alerts@everkeep.example',
      AWS_REGION: 'us-east-1',
      AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE',
      AWS_SECRET_ACCESS_KEY: 'secret-key',
    })!;
    const transport = createEmailTransport(
      sesCfg,
      retryFetch,
      () => new Date('2026-12-25T12:00:00.000Z'),
      { sleep: async (ms) => void waits.push(ms) },
    );

    const out = await transport.send({ to: 'a@b.com', subject: 'hi', html: '<p>hi</p>', text: 'hi' });
    expect(out.messageId).toBe('ses-recovered');
    expect(attempts).toBe(3);
    expect(waits).toEqual([1000, 1000]);

    let permanentCalls = 0;
    const badFetch: typeof fetch = async () => {
      permanentCalls += 1;
      return new Response('bad request', { status: 400 });
    };
    await expect(
      createEmailTransport(sesCfg, badFetch, () => new Date(), { sleep: async () => {} }).send({
        to: 'a@b.com',
        subject: 'hi',
        html: '<p>hi</p>',
        text: 'hi',
      }),
    ).rejects.toBeInstanceOf(EmailSendError);
    expect(permanentCalls).toBe(1);
  });

  it('deduplicates overlapping maintain() calls and resolves maintainIdle() after completion', async () => {
    const context = setup();
    await link(context, alice);
    context.fake.setDevices(alice.accountId, [{ id: 'porch', name: 'Porch' }]);

    const [a, b] = [context.maintain(), context.maintain()];
    expect(a).toBe(b);
    let settled = false;
    const idle = context.maintainIdle().then(() => {
      settled = true;
    });
    await a;
    await idle;
    expect(settled).toBe(true);
    // Only one billing + device reconcile pass ran for both overlapping calls.
    expect(context.fake.calls('GET', '/v1/accounts/me/subscriptions')).toHaveLength(1);
  });
});
