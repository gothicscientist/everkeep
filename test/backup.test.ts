import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { safeName } from '../src/backup/naming.js';
import { fakeMp4 } from './helpers/fakeRing.js';
import { link, ORIGIN, setup, soundLine, soundLog } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

const account = { accountId: 'ava1.ring.account.backup', email: 'customer@example.com' };
/** 2:00 pm in Chicago. */
const NOW = Date.parse('2026-12-25T20:00:00Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

/** A finished recording from half a minute ago. */
const recording = {
  id: 'event-1',
  type: 'motion' as const,
  start: NOW - 30 * SECOND,
  end: NOW - 5 * SECOND,
  preroll: 0,
};

async function linked(options: { plan?: boolean; encrypted?: boolean } = {}) {
  const { logger, soundLines } = soundLog();
  const context = setup({ logger });
  vi.setSystemTime(NOW - 60 * SECOND); // linked before anything is recorded
  const response = await link(context, account);
  vi.setSystemTime(NOW);
  const cookie = response.headers['set-cookie']![0]!.split(';')[0]!;
  context.fake.setDevices(account.accountId, [
    { id: 'd1', name: 'Front Door', encrypted: options.encrypted },
  ]);
  context.fake.setSubscriptions(
    account.accountId,
    options.plan === false ? [] : [{ devices: ['d1'], expiresAt: NOW + 40 * 24 * 60 * MINUTE }],
  );
  context.fake.setEvents('d1', [recording]);
  return { ...context, cookie, soundLines };
}

type Context = Awaited<ReturnType<typeof linked>>;

async function startConnect(context: Context) {
  const response = await request(context.app)
    .post('/api/drive/connect')
    .set('Cookie', context.cookie)
    .set('Origin', ORIGIN)
    .type('form')
    .send({ accountId: account.accountId, timeZone: 'America/Chicago' })
    .expect(303);
  return new URL(response.headers.location!);
}

async function connectDrive(context: Context) {
  const state = (await startConnect(context)).searchParams.get('state')!;
  context.google.addCode('google-code');
  await request(context.app)
    .get('/api/drive/callback')
    .query({ state, code: 'google-code' })
    .set('Cookie', context.cookie)
    .expect(303);
}

async function motion(context: Context, attributes: Record<string, unknown> = {}) {
  const body = ringPayload({
    accountId: account.accountId,
    type: 'motion_detected',
    attributes: { source: 'd1', timestamp: NOW - 25 * SECOND, sub_type: 'human', ...attributes },
  });
  await deliver(context.app, body).expect(200);
  await context.queue.idle();
}

const records = (context: Context) => context.stores.clips.listByAccount(account.accountId);
const downloads = (context: Context) =>
  context.fake.calls('POST', '/v1/devices/d1/media/video/download');

describe('backup to Google Drive', () => {
  it('saves a motion clip as an MP4 in a folder per camera and day', async () => {
    const context = await linked();
    await connectDrive(context);
    await motion(context);
    await context.backup.runDue();

    expect(context.google.videos()).toEqual([
      {
        path: 'Everkeep/Front Door/2026-12-25/13-59-35 Motion.mp4',
        data: fakeMp4(`d1|${recording.start}|25000`),
      },
    ]);
    expect(await records(context)).toMatchObject([{ status: 'saved', deviceName: 'Front Door' }]);
    expect(JSON.parse(downloads(context)[0]!.body)).toEqual({
      timestamp: recording.start,
      duration: 25_000,
      audio_options: { audio_enabled: true },
    });
  });

  describe('sound', () => {
    const DOWNLOAD = 'POST /v1/devices/d1/media/video/download';
    const silent = fakeMp4(`d1|${recording.start}|25000`);
    const withSound = fakeMp4(`d1|${recording.start}|25000|sound`);
    const askedForSound = (context: Context) =>
      downloads(context).map(({ body }) => 'audio_options' in (JSON.parse(body) as object));
    const inDrive = (context: Context) => context.google.videos().map(({ data }) => data);

    async function ready(hasSound: boolean, choice = true) {
      const context = await linked();
      context.fake.setDevices(account.accountId, [{ id: 'd1', name: 'Front Door', hasSound }]);
      const user = (await context.stores.users.findByEmail(account.email))!;
      if (!choice) await context.stores.users.setSaveSound(user.id, false);
      await connectDrive(context);
      return context;
    }

    it('is in the copy in Google Drive, and in the ZIP of an incident', async () => {
      const context = await ready(true);
      await motion(context);
      await context.backup.runDue();
      expect(inDrive(context)).toEqual([withSound]);
      expect(context.soundLines()).toEqual([soundLine('given')]);

      const [record] = await records(context);
      const incident = (
        await request(context.app)
          .post('/api/incidents')
          .set('Cookie', context.cookie)
          .set('Origin', ORIGIN)
          .type('form')
          .send({ title: 'Porch' })
          .expect(303)
      ).headers.location!;
      const id = incident.split('/').pop()!;
      await context.stores.incidents.addClip(id, record!.id, account.accountId, Date.now());
      const zip = await request(context.app)
        .get(`${incident}/export.zip`)
        .set('Cookie', context.cookie)
        .buffer(true)
        .parse((res, done) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => done(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect((zip.body as Buffer).includes(withSound)).toBe(true); // stored, not compressed
    });

    it('is not asked for when the customer turned it off', async () => {
      const context = await ready(true, false);
      await motion(context);
      await context.backup.runDue();
      expect(inDrive(context)).toEqual([silent]);
      expect(askedForSound(context)).toEqual([false]);
      expect(context.soundLines()).toEqual([]);
    });

    it('may be missing: that clip is saved like any other', async () => {
      const context = await ready(false);
      await motion(context);
      await context.backup.runDue();
      expect(inDrive(context)).toEqual([silent]);
      const [record] = await records(context);
      expect(record).toMatchObject({ status: 'saved' });
      expect(record!.reason).toBeUndefined();
    });

    it.each([400, 403, 404, 422])('never costs the clip when Ring refuses it with %i', async (status) => {
      const context = await ready(true);
      context.fake.failNext(DOWNLOAD, status);
      await motion(context);
      await context.backup.runDue();
      expect(inDrive(context)).toEqual([silent]);
      expect(askedForSound(context)).toEqual([true, false]);
      expect(await records(context)).toMatchObject([{ status: 'saved' }]);
      expect(context.soundLines()).toEqual([soundLine('refused', status)]);
    });

    it('says why there is no clip when Ring refuses it without sound too', async () => {
      const context = await ready(true);
      context.fake.failNext(DOWNLOAD, 403, 422);
      await motion(context);
      await context.backup.runDue();
      expect(await records(context)).toMatchObject([{ status: 'not_saved', reason: 'unreadable' }]);
      expect(context.soundLines()).toEqual([]); // not a problem with sound
    });

    it('never costs the clip when we cannot read the file with sound', async () => {
      const context = await ready(true);
      context.fake.corruptMedia('sound');
      await motion(context);
      await context.backup.runDue();
      expect(inDrive(context)).toEqual([silent]);
      expect(askedForSound(context)).toEqual([true, false]);
      expect(await records(context)).toMatchObject([{ status: 'saved' }]);
      expect(context.soundLines()).toEqual([soundLine('unreadable')]);

      later(6 * MINUTE);
      await context.backup.runDue(); // the second look adds no other file
      expect(inDrive(context)).toEqual([silent]);
      expect(downloads(context)).toHaveLength(2);
    });

    it.each([
      ['asks once more', true, [true, false]],
      ['asks nothing extra with sound off', false, [false]],
    ])('gives up on a clip that is never readable, and %s', async (_name, choice, asked) => {
      const context = await ready(true, choice);
      context.fake.corruptMedia();
      await motion(context);
      await context.backup.runDue();
      later(6 * MINUTE);
      await context.backup.runDue();
      expect(inDrive(context)).toEqual([]);
      expect(askedForSound(context)).toEqual(asked);
      expect(context.soundLines()).toEqual([]);
      expect(await records(context)).toMatchObject([{ status: 'not_saved', reason: 'unreadable' }]);
    });

    it.each([
      ['not ready', 425, 10 * SECOND],
      ['not found yet', 416, 10 * SECOND],
      ['busy', 503, 60 * MINUTE],
      ['failing', 500, 60 * MINUTE],
    ])('is not given up while Ring is only %s', async (_name, status, wait) => {
      const context = await ready(true);
      context.fake.failNext(DOWNLOAD, status);
      await motion(context);
      await context.backup.runDue();
      expect(inDrive(context)).toEqual([]);
      later(wait);
      await context.backup.runDue();
      expect(inDrive(context)).toEqual([withSound]);
      expect(askedForSound(context)).toEqual([true, true]);
    });

    it.each([
      ['finds nothing', 416, 3 * MINUTE],
      ['fails', 500, 70 * MINUTE],
    ])('is given up for the clip when Ring still %s with it later', async (_name, status, wait) => {
      const context = await ready(true);
      await motion(context);
      later(wait);
      context.fake.failNext(DOWNLOAD, status);
      await context.backup.runDue();
      expect(inDrive(context)).toEqual([silent]);
      expect(askedForSound(context)).toEqual([true, false]);
    });

    it('does not take a silent file for the one with sound after an interrupted try', async () => {
      const context = await ready(true);
      context.fake.failNext(DOWNLOAD, 422);
      await motion(context);
      // Google has the silent file, but the server stops before it can note that.
      const update = context.stores.clips.update;
      context.stores.clips.update = async (record) => {
        if (record.saved) throw new Error('stopped');
        return update(record);
      };
      await context.backup.runDue().catch(() => {});
      expect(inDrive(context)).toEqual([silent]);
      context.stores.clips.update = update;

      later(60 * MINUTE);
      await context.backup.runDue();
      const [record] = await records(context);
      expect(record).toMatchObject({ status: 'saved' });
      expect(record!.saved!.files![0]!.bytes).toBe(withSound.length);
      expect(inDrive(context)).toContainEqual(withSound);
    });
  });

  it('saves one file when the same recording is announced twice', async () => {
    const context = await linked();
    await connectDrive(context);
    await motion(context);
    await motion(context, { timestamp: NOW - 10 * SECOND });
    await context.backup.runDue();

    expect(context.google.videos()).toHaveLength(1);
    expect(await records(context)).toHaveLength(1);
  });

  it('waits for the recording to finish, then replaces it if Ring revises it', async () => {
    const context = await linked();
    await connectDrive(context);
    context.fake.setEvents('d1', [{ ...recording, preroll: null }]);
    await motion(context);
    await context.backup.runDue();
    expect(downloads(context)).toHaveLength(0);

    context.fake.setEvents('d1', [recording]);
    later(10 * SECOND);
    await context.backup.runDue();
    expect(context.google.videos()).toHaveLength(1);

    const revised = { ...recording, start: recording.start - 4 * SECOND, preroll: 4000 };
    context.fake.setEvents('d1', [revised]);
    later(5 * MINUTE);
    await context.backup.runDue();

    expect(context.google.videos().map((video) => video.data)).toEqual([
      fakeMp4(`d1|${revised.start}|29000`),
    ]);
    expect((await records(context))[0]!.nextAttemptAt).toBeUndefined();
  });

  it('asks again when Ring says the video is not ready yet', async () => {
    const context = await linked();
    await connectDrive(context);
    context.fake.failNext('POST /v1/devices/d1/media/video/download', 425);
    await motion(context);
    await context.backup.runDue();
    expect(context.google.videos()).toHaveLength(0);

    later(10 * SECOND);
    await context.backup.runDue();
    expect(context.google.videos()).toHaveLength(1);
  });

  it('splits a recording longer than 15 minutes into parts', async () => {
    const context = await linked();
    await connectDrive(context);
    context.fake.setEvents('d1', [{ ...recording, start: NOW - 21 * MINUTE }]);
    await motion(context);
    await context.backup.runDue();

    expect(context.google.videos().map((video) => video.path.split('/').pop())).toEqual([
      '13-59-35 Motion.mp4',
      '13-59-35 Motion (part 2).mp4',
    ]);
  });

  it('sends only the missing bytes after an interrupted upload', async () => {
    const context = await linked();
    await connectDrive(context);
    context.google.cutNextUpload(10);
    await motion(context);
    await context.backup.runDue();

    expect(context.google.videos().map((video) => video.data)).toEqual([
      fakeMp4(`d1|${recording.start}|25000`),
    ]);
  });

  it('keeps the clip waiting until Drive is connected', async () => {
    const context = await linked();
    await motion(context);
    await context.backup.runDue();
    expect(await records(context)).toMatchObject([{ status: 'waiting', reason: 'no_destination' }]);

    await connectDrive(context);
    later(MINUTE);
    await context.backup.runDue();
    expect(context.google.videos()).toHaveLength(1);
  });

  it('keeps the clip waiting while Drive is full, and records the gap after a day', async () => {
    const context = await linked();
    await connectDrive(context);
    context.google.setStorageFull(true);
    await motion(context);
    await context.backup.runDue();
    expect(await records(context)).toMatchObject([{ status: 'waiting', reason: 'storage_full' }]);

    later(25 * 60 * MINUTE);
    await context.backup.runDue();
    expect(await records(context)).toMatchObject([{ status: 'not_saved', reason: 'storage_full' }]);
  });

  it('rechecks the plan with Ring before calling a camera unpaid', async () => {
    const context = await linked();
    await connectDrive(context);
    context.fake.setSubscriptions(account.accountId, [{ devices: ['d1'], expiresAt: NOW - 1 }]);
    await context.billing.reconcile(account.accountId);
    context.fake.setSubscriptions(account.accountId, [{ devices: ['d1'] }]); // renewed
    await motion(context);
    await context.backup.runDue();

    expect(context.google.videos()).toHaveLength(1);
  });

  it('asks the customer to reconnect when Google access is withdrawn', async () => {
    const context = await linked();
    await connectDrive(context);
    context.google.withdrawAccess();
    later(2 * 60 * MINUTE); // past the life of the access token
    await motion(context);
    await context.backup.runDue();

    const page = await request(context.app).get('/ring/linked').set('Cookie', context.cookie);
    expect(page.text).toContain('Reconnect Google Drive');
  });
});

describe('what is not saved', () => {
  it.each([
    ['not_subscribed', { plan: false }],
    ['encrypted', { encrypted: true }],
  ])('records %s and never downloads', async (reason, options) => {
    const context = await linked(options);
    await connectDrive(context);
    await motion(context);
    await context.backup.runDue();

    expect(await records(context)).toMatchObject([{ status: 'not_saved', reason }]);
    expect(downloads(context)).toHaveLength(0);
  });

  it('never counts an unreadable download as a backup', async () => {
    const context = await linked();
    await connectDrive(context);
    context.fake.corruptMedia();
    await motion(context);
    await context.backup.runDue();

    expect(await records(context)).toMatchObject([{ status: 'not_saved', reason: 'unreadable' }]);
    expect(context.google.videos()).toHaveLength(0);
  });

  it('records a gap when Ring never lists the recording', async () => {
    const context = await linked();
    await connectDrive(context);
    context.fake.setEvents('d1', []);
    await motion(context);
    await context.backup.runDue();
    later(3 * MINUTE);
    await context.backup.runDue();

    expect(await records(context)).toMatchObject([{ status: 'not_saved', reason: 'no_recording' }]);
  });

  it('ignores a glass break sensor, which has no camera', async () => {
    const context = await linked();
    await motion(context, { sub_type: 'glass_break' });
    expect(await records(context)).toEqual([]);
  });
});

describe('first screen and Google connection', () => {
  it('explains how to stop paying for a camera that cannot be saved', async () => {
    const context = await linked({ encrypted: true });
    const page = await request(context.app).get('/ring/linked').set('Cookie', context.cookie);

    expect(page.text).toContain('Video encryption is on');
    expect(page.text).toContain('Ring My Apps');
    expect(page.headers['content-security-policy']).toContain('https://accounts.google.com');
  });

  it('asks Google only for files that Everkeep creates', async () => {
    const context = await linked();
    const url = await startConnect(context);
    expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/drive.file');
  });

  it('refuses an answer from Google that this person did not start', async () => {
    const context = await linked();
    context.google.addCode('google-code');
    await request(context.app)
      .get('/api/drive/callback')
      .query({ state: 'forged', code: 'google-code' })
      .set('Cookie', context.cookie)
      .expect(400);
    const state = (await startConnect(context)).searchParams.get('state')!;
    await request(context.app)
      .get('/api/drive/callback')
      .query({ state, code: 'google-code' })
      .expect(400);
    expect(await context.stores.drive.get(account.accountId)).toBeUndefined();
  });

  it('explains when the Drive permission was left unticked', async () => {
    const context = await linked();
    const state = (await startConnect(context)).searchParams.get('state')!;
    context.google.addCode('google-code', 'openid');
    const page = await request(context.app)
      .get('/api/drive/callback')
      .query({ state, code: 'google-code' })
      .set('Cookie', context.cookie)
      .expect(400);
    expect(page.text).toContain('leave it ticked');
  });

  it('disconnects when the customer asks, keeps their files, and connects again', async () => {
    const context = await linked();
    const page = async () =>
      (await request(context.app).get('/ring/linked').set('Cookie', context.cookie).expect(200)).text;
    const disconnect = (accountId = account.accountId, origin = ORIGIN, cookie = context.cookie) =>
      request(context.app)
        .post('/api/drive/disconnect')
        .set('Cookie', cookie)
        .set('Origin', origin)
        .type('form')
        .send({ accountId });
    expect(await page()).not.toContain('Disconnect Google Drive');
    await connectDrive(context);
    await motion(context);
    await context.backup.runDue();
    expect(await page()).toContain('<summary>Disconnect Google Drive</summary>');
    // Said before the click and again after it: Google ends the access for the whole login.
    const facts = [
      'Other Ring accounts on this Google login stop saving too.',
      'Saved clips stay in Drive. Ring billing continues.',
    ];
    const form = (await page()).split('action="/api/drive/disconnect"')[1]?.split('</form>')[0];
    for (const fact of facts) expect(form).toContain(fact);

    // Nobody else can do it.
    await disconnect(account.accountId, 'https://evil.test').expect(403);
    await disconnect(account.accountId, ORIGIN, '').expect(403);
    await disconnect('ava1.ring.account.someone-else').expect(400);
    expect(context.google.revoked).toEqual([]);

    const done = await disconnect().expect(200);
    expect(done.text).toContain('Google Drive is disconnected');
    for (const fact of facts) expect(done.text).toContain(fact);
    expect(context.google.revoked).toHaveLength(1);
    expect(await context.stores.drive.get(account.accountId)).toBeUndefined();
    expect(context.google.videos()).toHaveLength(1);
    expect(context.google.trashed()).toEqual([]);
    expect(await records(context)).toMatchObject([{ status: 'saved' }]);
    expect(await page()).toContain('Connect Google Drive');
    expect(await page()).not.toContain('Disconnect Google Drive');

    // A second click ends on the same page and signs nothing else out.
    await disconnect().expect(200);
    expect(context.google.revoked).toHaveLength(1);

    await connectDrive(context);
    expect(await context.stores.drive.get(account.accountId)).toMatchObject({ status: 'active' });
  });

  it('forgets everything on removal but leaves the customer their files', async () => {
    const context = await linked();
    await connectDrive(context);
    await motion(context);
    await context.backup.runDue();

    const body = ringPayload({ accountId: account.accountId, type: 'app_integration_removed' });
    await deliver(context.app, body).expect(200);
    await context.queue.idle();

    expect(context.google.revoked).toHaveLength(1);
    expect(await context.stores.drive.get(account.accountId)).toBeUndefined();
    expect(await records(context)).toEqual([]);
    expect(context.google.videos()).toHaveLength(1);
  });
});

describe('file names', () => {
  it('stays safe for Windows, NAS and Drive', () => {
    expect(safeName('Garage: left/right?', 'Camera')).toBe('Garage left right');
    expect(safeName('...', 'Camera')).toBe('Camera');
  });

  it('shortens a long camera name without cutting an emoji in half', () => {
    expect(safeName('x'.repeat(80), 'Camera')).toBe('x'.repeat(60));
    // The emoji would sit on both sides of the limit.
    expect(safeName(`${'x'.repeat(59)}🏠 door`, 'Camera')).toBe('x'.repeat(59));
    expect(safeName(`${'x'.repeat(58)}🏠 door`, 'Camera')).toBe(`${'x'.repeat(58)}🏠`);
    // One picture made of several: all of it or none.
    expect(safeName(`${'x'.repeat(54)} 👨‍👩‍👧 door`, 'Camera')).toBe('x'.repeat(54));
  });
});
