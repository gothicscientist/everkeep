import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openSqliteStores, type SqliteStores } from '../src/store/sqlite.js';
import { link, linkParams, ORIGIN, setup } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

const alice = { accountId: 'ava1.ring.account.alice', email: 'alice@example.com' };
/** Another Ring account of the same customer. */
const cabin = { accountId: 'ava1.ring.account.cabin', email: alice.email };
const bob = { accountId: 'ava1.ring.account.bob', email: 'bob@example.com' };
const NOW = Date.parse('2026-12-25T20:00:00Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HISTORY = '/v1/history/devices/d1/events';

const folders: string[] = [];
const open: SqliteStores[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  for (const stores of open.splice(0)) stores.close();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

function database() {
  const folder = mkdtempSync(join(tmpdir(), 'everkeep-delete-'));
  folders.push(folder);
  const path = join(folder, 'everkeep.db');
  const stores = openSqliteStores(path);
  open.push(stores);
  return { folder, path, stores };
}

type Context = Awaited<ReturnType<typeof customer>>;

const cookieOf = (response: request.Response) => response.headers['set-cookie']![0]!.split(';')[0]!;

/** A linked, paying customer with one camera and one recording. */
async function customer(stores?: SqliteStores) {
  const context = setup({ companion: true, ...(stores && { stores }) });
  vi.setSystemTime(NOW - MINUTE);
  const cookie = cookieOf(await link(context, alice));
  vi.setSystemTime(NOW);
  context.fake.setDevices(alice.accountId, [{ id: 'd1', name: 'Front Door' }]);
  context.fake.setSubscriptions(alice.accountId, [
    { devices: ['d1'], expiresAt: NOW + 40 * 24 * 60 * MINUTE },
  ]);
  context.fake.setEvents('d1', [
    { id: 'event-1', type: 'motion', start: NOW - 30 * SECOND, end: NOW - 5 * SECOND, preroll: 0 },
  ]);
  return { ...context, cookie };
}

const get = (context: Context, path: string) =>
  request(context.app).get(path).set('Cookie', context.cookie);

const remove = (
  context: Context,
  body: Record<string, string> = { confirm: 'yes' },
  origin = ORIGIN,
) =>
  request(context.app)
    .post('/api/account/delete')
    .set('Cookie', context.cookie)
    .set('Origin', origin)
    .type('form')
    .send(body);

async function driveState(context: Context, { accountId } = alice) {
  const response = await request(context.app)
    .post('/api/drive/connect')
    .set('Cookie', context.cookie)
    .set('Origin', ORIGIN)
    .type('form')
    .send({ accountId, timeZone: 'America/Chicago' })
    .expect(303);
  return new URL(response.headers.location!).searchParams.get('state')!;
}

async function connectDrive(context: Context, account = alice) {
  const state = await driveState(context, account);
  context.google.addCode('google-code');
  await get(context, '/api/drive/callback').query({ state, code: 'google-code' }).expect(303);
}

const poll = (context: Context, secret: string) =>
  request(context.app).post('/api/companion/pair/poll').send({ secret });

async function approved(context: Context) {
  const { body } = await request(context.app)
    .post('/api/companion/pair/start')
    .send({ name: 'Home PC' })
    .expect(201);
  await request(context.app)
    .post('/api/companion/approve')
    .set('Cookie', context.cookie)
    .set('Origin', ORIGIN)
    .type('form')
    .send({ accountId: alice.accountId, timeZone: 'America/Chicago', code: body.code })
    .expect(200);
  return body.secret as string;
}

const pairComputer = async (context: Context) =>
  (await poll(context, await approved(context)).expect(200)).body.token as string;

const jobs = (context: Context, token: string) =>
  request(context.app).get('/api/companion/jobs').set('Authorization', `Bearer ${token}`);

const motionBody = (requestId?: string, timestamp = NOW - 25 * SECOND) =>
  ringPayload({
    accountId: alice.accountId,
    type: 'motion_detected',
    requestId,
    attributes: { source: 'd1', timestamp, sub_type: 'human' },
  });

async function motion(context: Context) {
  await deliver(context.app, motionBody()).expect(200);
  await context.queue.idle();
}

const removedAt = (timestamp?: number) =>
  ringPayload({
    accountId: alice.accountId,
    type: 'app_integration_removed',
    attributes: { source: alice.accountId, source_type: 'users', timestamp },
  });

async function handle(context: Context, body: string) {
  await deliver(context.app, body).expect(200);
  await context.queue.idle();
}

/** The first half of linking: Ring sends the code, the customer has not finished. */
function startLink(context: Context, account = alice, code = 'code-2') {
  context.fake.addCode(code, account);
  return request(context.app).post('/ring/token').type('form').send({ code });
}

const finishLink = (context: Context, account = alice) =>
  request(context.app)
    .post('/api/link')
    .set('Origin', ORIGIN)
    .type('form')
    .send(linkParams(account));

const eventTimes = async (context: Context) =>
  (await context.stores.clips.listByAccount(alice.accountId)).map((clip) => clip.eventTime);

/** Every row in every table except the ones that hold nobody's data. */
function rowsLeft(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('meta')")
    .all()
    .map((row) => String(row.name));
  const left = Object.fromEntries(
    tables.map((name) => [name, db.prepare(`SELECT * FROM ${name}`).all()] as const),
  );
  db.close();
  return left;
}

describe('delete my account', () => {
  it('says that Ring keeps charging, before and after', async () => {
    const context = await customer();
    expect((await get(context, '/ring/linked')).text).toContain('href="/account/delete"');
    const before = await get(context, '/account/delete').expect(200);
    expect(before.text).toContain('does not stop Ring from charging you');
    expect(before.text).toContain('Ring My Apps');
    expect(before.text).not.toContain('trashDrive'); // no Google Drive connected

    const response = await remove(context).expect(303);
    expect(response.headers.location).toBe('/account/deleted');
    const after = await request(context.app).get('/account/deleted').expect(200);
    expect(after.text).toContain('does not stop Ring from charging you');
    expect(after.text).toContain('remove Everkeep in Ring My Apps');
  });

  it('erases every table and leaves no trace in the database files', async () => {
    const { folder, path, stores } = database();
    const context = await customer(stores);
    await connectDrive(context);
    const token = await pairComputer(context);
    await motion(context);
    await context.backup.runDue();
    expect(await stores.clips.listByAccount(alice.accountId)).toHaveLength(1);
    await get(context, '/ring/linked').expect(200);
    expect(rowsLeft(path)).toMatchObject({
      cameras: [{ device_id: 'd1' }],
      camera_status: [{ device_id: 'd1' }],
    });
    const userId = (await stores.connections.get(alice.accountId))!.userId;

    const response = await remove(context).expect(303);
    expect(response.headers['set-cookie']![0]).toMatch(/^everkeep=;.*Expires=Thu, 01 Jan 1970/);

    const { inbox, deletions, ...others } = rowsLeft(path);
    for (const [table, rows] of Object.entries(others)) expect(rows, table).toEqual([]);
    expect(inbox!.every((row) => row.job === null && row.due_at === null)).toBe(true);
    expect(deletions).toEqual([{ deleted_at: NOW, source: 'customer' }]);

    const bytes = readdirSync(folder)
      .map((name) => readFileSync(join(folder, name)).toString('latin1'))
      .join('');
    for (const secret of [alice.email, alice.accountId, userId, 'Front Door', 'Home PC']) {
      expect(bytes).not.toContain(secret);
    }

    // Access is over everywhere, and the customer's clips are still theirs.
    expect(context.google.revoked).toHaveLength(1);
    expect(context.google.videos()).toHaveLength(1);
    expect(context.google.trashed()).toEqual([]);
    await jobs(context, token).expect(401);
    await get(context, '/ring/linked').expect(401); // the old cookie, on another device
  });

  it('can be repeated, and leaves other customers alone', async () => {
    const context = await customer();
    const other = cookieOf(await link(context, bob, 'code-bob'));
    await Promise.all([remove(context).expect(303), remove(context).expect(303)]);
    await remove(context).expect(303);
    await context.connections.remove(alice.accountId);

    expect(await context.stores.connections.get(bob.accountId)).toBeDefined();
    await request(context.app).get('/ring/linked').set('Cookie', other).expect(200);
  });

  it('needs the box ticked, a session and our own page', async () => {
    const context = await customer();
    await remove(context, {}).expect(400);
    await remove(context, { confirm: 'yes' }, 'https://evil.test').expect(403);
    await request(context.app)
      .post('/api/account/delete')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ confirm: 'yes' })
      .expect(403);
    await request(context.app).get('/account/delete').expect(401);
    expect(await context.stores.connections.get(alice.accountId)).toBeDefined();
  });

  it('moves the Google Drive folder to the trash when asked', async () => {
    const context = await customer();
    await connectDrive(context);
    await motion(context);
    await context.backup.runDue();
    expect((await get(context, '/account/delete')).text).toContain('trashDrive');

    await remove(context, { confirm: 'yes', trashDrive: 'yes' }).expect(303);
    expect(context.google.trashed()).toEqual(['Everkeep']);
    expect(context.google.revoked).toHaveLength(1);
  });

  it('deletes both Ring accounts although Google fails on the second folder', async () => {
    const { path, stores } = database();
    const context = await customer(stores);
    await link(context, cabin, 'code-cabin');
    await connectDrive(context);
    await connectDrive(context, cabin);
    const google = context.google.fetch;
    let folders = 0;
    context.google.fetch = async (input, init) =>
      init?.method === 'PATCH' && ++folders === 2
        ? new Response('{}', { status: 502 })
        : google(input, init);

    const response = await remove(context, { confirm: 'yes', trashDrive: 'yes' }).expect(303);
    expect(folders).toBe(2);
    expect(context.google.trashed()).toEqual(['Everkeep']);
    expect(context.google.revoked).toHaveLength(2);
    const { inbox, deletions, ...others } = rowsLeft(path);
    expect(inbox!.every((row) => row.job === null)).toBe(true);
    for (const [table, rows] of Object.entries(others)) expect(rows, table).toEqual([]);
    expect(deletions).toHaveLength(1);

    // The customer is told about the folder that is left.
    const page = await request(context.app).get(response.headers.location!).expect(200);
    expect(page.text).toContain('You can delete it there yourself');
    expect((await request(context.app).get('/account/deleted')).text).not.toContain('yourself');
  });

  it('keeps both Ring accounts when the database fails halfway, so it can be tried again', async () => {
    const { path, stores } = database();
    const context = await customer(stores);
    await link(context, cabin, 'code-cabin');
    await connectDrive(context);
    await motion(context);
    const before = rowsLeft(path);
    const db = new DatabaseSync(path);
    // The customer is the last row to go.
    db.exec(`CREATE TRIGGER broken BEFORE DELETE ON users
             BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
    await remove(context).expect(500);
    expect(rowsLeft(path)).toEqual(before);
    expect(context.google.revoked).toEqual([]);
    await get(context, '/ring/linked').expect(200);

    db.exec('DROP TRIGGER broken');
    db.close();
    await remove(context).expect(303);
    expect(await stores.connections.list()).toEqual([]);
  });
});

describe('work under way during a deletion', () => {
  /** Runs `during` inside the next Ring or Google call that matches. */
  function interrupt(context: Context, part: string, during: () => Promise<unknown>) {
    const host = part.startsWith('/v1') ? context.fake : context.google;
    const original = host.fetch;
    let done = false;
    host.fetch = async (input, init) => {
      const response = await original(input, init);
      if (!done && String(input).includes(part)) {
        done = true;
        await during();
      }
      return response;
    };
    return () => expect(done).toBe(true);
  }

  async function expectGone(context: Context) {
    const { stores } = context;
    expect(await stores.connections.list()).toEqual([]);
    expect(await stores.pendingLinks.list()).toEqual([]);
    expect(await stores.clips.listByAccount(alice.accountId)).toEqual([]);
    expect(await stores.billing.get(alice.accountId)).toBeUndefined();
    expect(await stores.drive.get(alice.accountId)).toBeUndefined();
    expect(await stores.companions.listByAccount(alice.accountId)).toEqual([]);
  }

  it.each([
    ['looking for the recording', HISTORY],
    ['checking the plan', '/v1/accounts/me/subscriptions'],
    ['uploading', '/upload/drive/v3/files'],
  ])('writes nothing back after %s', async (_, part) => {
    const context = await customer();
    await connectDrive(context);
    await motion(context);
    const interrupted = interrupt(context, part, () => remove(context).expect(303));
    await context.backup.runDue();
    interrupted();
    await expectGone(context);
    await context.backup.runDue();
    await expectGone(context);
  });

  it('starts no upload once the account is gone', async () => {
    const context = await customer();
    await connectDrive(context);
    await motion(context);
    const interrupted = interrupt(context, '/v1/devices/d1/media/video/download', () =>
      remove(context).expect(303),
    );
    await context.backup.runDue();
    interrupted();
    expect(context.google.videos()).toEqual([]);
    await expectGone(context);
  });

  it('withdraws a Google Drive connection that finishes too late', async () => {
    const context = await customer();
    const state = await driveState(context);
    context.google.addCode('late');
    const interrupted = interrupt(context, '/token', () => remove(context).expect(303));
    await get(context, '/api/drive/callback').query({ state, code: 'late' }).expect(400);
    interrupted();
    expect(context.google.revoked).toHaveLength(1);
    await expectGone(context);
  });

  it('does not bring back a Google token that was being refreshed', async () => {
    const context = await customer();
    await connectDrive(context);
    later(2 * 60 * MINUTE);
    await motion(context);
    const interrupted = interrupt(context, '/token', () => remove(context).expect(303));
    await context.backup.runDue();
    interrupted();
    await expectGone(context);
  });

  it('does not bring back a Ring token that was being refreshed', async () => {
    const context = await customer();
    later(5 * 60 * MINUTE);
    context.fake.addCode('unused', alice);
    const refresh = context.client.refresh;
    context.client.refresh = async (...args) => {
      const tokens = await refresh(...args);
      await context.connections.remove(alice.accountId);
      return tokens;
    };
    await expect(context.connections.authFor(alice.accountId)).rejects.toThrow('link Ring again');
    await expectGone(context);
  });

  it('gives a computer approved just before the deletion no token', async () => {
    const context = await customer();
    const secret = await approved(context);
    await remove(context).expect(303);
    await poll(context, secret).expect(404);

    // The same, with the deletion landing in the middle of the poll.
    const again = await link(context, alice, 'code-2');
    context.cookie = cookieOf(again);
    const second = await approved(context);
    const { deletePairing } = context.stores.companions;
    context.stores.companions.deletePairing = async (hash) => {
      await deletePairing(hash);
      await context.connections.remove(alice.accountId);
    };
    await poll(context, second).expect(404);
    await expectGone(context);
  });

  it('keeps no Ring token whose owner was looked up while the account was deleted', async () => {
    const context = await customer();
    later(5 * MINUTE);
    const interrupted = interrupt(context, '/v1/users/me', () => remove(context).expect(303));
    expect((await startLink(context)).status).toBeGreaterThanOrEqual(400);
    interrupted();
    await expectGone(context);
    await finishLink(context).expect(404);
    await expectGone(context);
  });

  it('keeps a Ring token that is newer than a removal Ring reports late', async () => {
    const context = await customer();
    later(5 * MINUTE);
    const removed = Date.now();
    later(20 * SECOND);
    const interrupted = interrupt(context, '/v1/users/me', () =>
      handle(context, removedAt(removed)),
    );
    await startLink(context).expect(200);
    interrupted();
    expect(await context.stores.connections.list()).toEqual([]);
    expect(await context.stores.pendingLinks.list()).toHaveLength(1);
  });

  it('drops a Ring token from before the removal that arrives after it', async () => {
    const context = await customer();
    later(5 * MINUTE);
    const interrupted = interrupt(context, '/v1/users/me', () => {
      later(20 * SECOND);
      return handle(context, removedAt(Date.now()));
    });
    expect((await startLink(context)).status).toBeGreaterThanOrEqual(400);
    interrupted();
    await expectGone(context);
  });

  it('does not add another Ring account to a customer who is being deleted', async () => {
    const { path, stores } = database();
    const context = await customer(stores);
    await startLink(context, cabin).expect(200);
    const completeLink = context.client.completeLink;
    context.client.completeLink = async (...args) => {
      await remove(context).expect(303);
      return completeLink(...args);
    };
    await finishLink(context, cabin).expect(404);
    await expectGone(context);
    expect(rowsLeft(path).users).toEqual([]);
  });

  it('does not finish a link that was deleted halfway', async () => {
    const context = await customer();
    await startLink(context).expect(200);
    const completeLink = context.client.completeLink;
    context.client.completeLink = async (...args) => {
      await context.connections.remove(alice.accountId);
      return completeLink(...args);
    };
    await finishLink(context).expect(409);
    await expectGone(context);
    await finishLink(context).expect(404);
  });
});

describe('webhooks around a deletion', () => {
  it('drops queued work and does not run it later', async () => {
    const context = await customer();
    context.fake.failNext('GET /v1/accounts/me/subscriptions', 403);
    const body = ringPayload({
      accountId: alice.accountId,
      type: 'subscription_activated',
      deviceIds: ['d1'],
    });
    await deliver(context.app, body).expect(200);
    await context.queue.idle();
    expect(await context.stores.inbox.due(Date.now() + 60 * MINUTE, 10)).toHaveLength(1);

    await remove(context).expect(303);
    expect(await context.stores.inbox.due(Date.now() + 60 * MINUTE, 10)).toEqual([]);
  });

  it('does not queue work again that failed while the account was erased', async () => {
    const context = await customer();
    context.billing.onSubscriptionEvent = async () => {
      await context.connections.remove(alice.accountId);
      throw new Error('Ring said no');
    };
    const body = ringPayload({ accountId: alice.accountId, type: 'subscription_activated' });
    await deliver(context.app, body).expect(200);
    await context.queue.idle();
    expect(await context.stores.inbox.due(Date.now() + 60 * MINUTE, 10)).toEqual([]);
  });

  it('keeps nothing from events that arrive afterwards, and knows repeated ones', async () => {
    const context = await customer();
    await deliver(context.app, motionBody('seen')).expect(200);
    await context.queue.idle();
    await remove(context).expect(303);

    await deliver(context.app, motionBody('seen')).expect(200);
    await deliver(context.app, motionBody('new')).expect(200);
    await context.queue.idle();
    expect(await context.stores.clips.listByAccount(alice.accountId)).toEqual([]);
    expect(await context.stores.inbox.due(Date.now(), 10)).toEqual([]);
  });

  it('accepts the removal from Ring before, during and after our own', async () => {
    const { path, stores } = database();
    const context = await customer(stores);
    await connectDrive(context);
    later(5 * MINUTE);
    await Promise.all([
      deliver(context.app, removedAt(Date.now())).expect(200),
      remove(context).expect(303),
    ]);
    await deliver(context.app, removedAt(Date.now())).expect(200);
    await context.queue.idle();
    expect(await stores.connections.list()).toEqual([]);
    expect(context.google.revoked).toHaveLength(1);
    expect(rowsLeft(path).deletions).toHaveLength(1);
  });

  /** Linked, with Drive, a computer and one clip; removed at Ring five minutes later. */
  async function removedAtRing(path?: SqliteStores) {
    const context = await customer(path);
    await connectDrive(context);
    const token = await pairComputer(context);
    await motion(context);
    const { userId } = (await context.stores.connections.get(alice.accountId))!;
    later(5 * MINUTE);
    const removed = Date.now();
    later(20 * SECOND);
    return { context, token, userId, removed };
  }

  it('erases the old link although the customer has started to link again', async () => {
    const { path, stores } = database();
    const { context, token, userId, removed } = await removedAtRing(stores);
    await startLink(context).expect(200);
    await handle(context, removedAt(removed));

    const { inbox, deletions, pending_links, ...others } = rowsLeft(path);
    expect(inbox!.every((row) => row.job === null)).toBe(true);
    for (const [table, rows] of Object.entries(others)) expect(rows, table).toEqual([]);
    expect(deletions).toHaveLength(1);
    expect(pending_links).toHaveLength(1);
    expect(context.google.revoked).toHaveLength(1);
    await jobs(context, token).expect(401);

    // What they started still works, as a new customer.
    await finishLink(context);
    const again = await stores.connections.get(alice.accountId);
    expect(again?.userId).toBeDefined();
    expect(again?.userId).not.toBe(userId);
  });

  it('drops an unfinished link from before the removal', async () => {
    const context = await customer();
    await startLink(context).expect(200);
    later(5 * SECOND);
    await handle(context, removedAt(Date.now()));
    expect(await context.stores.pendingLinks.list()).toEqual([]);
    expect(await context.stores.connections.list()).toEqual([]);
  });

  it('keeps a link made seconds after a removal, and only what belongs to it', async () => {
    const { context, token, userId, removed } = await removedAtRing();
    const previous = { ...context };
    const staleDriveState = await driveState(previous);
    const queueBilling = async (
      id: string,
      type: 'subscription_activated' | 'subscription_deactivated',
      timestamp: number,
    ) => {
      const job = {
        requestId: id,
        accountId: alice.accountId,
        type,
        eventId: id,
        source: '',
        timestamp,
        deviceIds: ['d1'],
      };
      await context.stores.inbox.add(id, JSON.stringify(job), Date.now());
      await context.stores.inbox.retry(id, Date.now() + MINUTE);
    };
    await queueBilling('old-before-relink', 'subscription_deactivated', removed - 2 * SECOND);
    context.cookie = cookieOf(await link(context, alice, 'code-2'));
    later(SECOND);
    const fresh = Date.now();
    await handle(context, motionBody('fresh', fresh));
    const newToken = await pairComputer(context);
    // Simulate a pre-removal billing retry still sitting in inbox when removal arrives,
    // alongside a fresh billing retry belonging to the new link.
    await queueBilling('old-at-removal', 'subscription_deactivated', removed - SECOND);
    await queueBilling('current', 'subscription_activated', fresh);
    expect(await eventTimes(context)).toEqual([fresh, NOW - 25 * SECOND]);

    await handle(context, removedAt(removed));
    const { stores } = context;
    expect((await stores.connections.get(alice.accountId))?.userId).toBe(userId);
    await get(context, '/ring/linked').expect(200);
    // Stale pre-removal session cookie is rejected across every authenticated route.
    await get(previous, '/ring/linked').expect(401);
    await get(previous, '/account/delete').expect(401);
    await remove(previous).expect(403);
    await request(context.app)
      .post('/api/drive/connect')
      .set('Cookie', previous.cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ accountId: alice.accountId, timeZone: 'America/Chicago' })
      .expect(403);
    await get(previous, '/api/drive/callback')
      .query({ state: staleDriveState, code: 'google-code' })
      .expect(400);
    await request(context.app)
      .post('/api/companion/approve')
      .set('Cookie', previous.cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ accountId: alice.accountId, timeZone: 'America/Chicago', code: 'AAAA-BBBB' })
      .expect(403);
    await request(context.app)
      .post('/api/companion/remove')
      .set('Cookie', previous.cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ companionId: 'any' })
      .expect(403);
    // Only the new link's queued billing retry remains and executes cleanly.
    const jobsLeft = await stores.inbox.due(Date.now() + 2 * MINUTE, 10);
    expect(jobsLeft.map((job) => job.requestId)).toEqual(['current']);
    later(2 * MINUTE);
    await context.queue.resume();
    await context.queue.idle();
    expect(await stores.inbox.due(Date.now() + 2 * MINUTE, 10)).toEqual([]);
    expect(await context.billing.isEntitled(alice.accountId, { deviceId: 'd1' })).toBe(true);
    expect(await eventTimes(context)).toEqual([fresh]);
    await jobs(context, token).expect(401);
    await jobs(context, newToken).expect(200);
    expect(await stores.drive.get(alice.accountId)).toBeUndefined();
    expect(context.google.revoked).toHaveLength(1);

    later(SECOND);
    await handle(context, removedAt(Date.now()));
    expect(await stores.connections.list()).toEqual([]);
    expect(await eventTimes(context)).toEqual([]);
  });

  it('keeps no event from before the deletion once the customer has linked again', async () => {
    const context = await customer();
    later(5 * MINUTE);
    const before = Date.now();
    later(SECOND);
    await remove(context).expect(303);
    later(20 * SECOND);
    await link(context, alice, 'code-2');

    await handle(context, motionBody('late', before));
    expect(await eventTimes(context)).toEqual([]);
    later(SECOND);
    await handle(context, motionBody('fresh', Date.now()));
    expect(await eventTimes(context)).toEqual([Date.now()]);
  });

  it('keeps no event that was being recorded while the customer deleted and linked again', async () => {
    const context = await customer();
    const { clips } = context.stores;
    const find = clips.get;
    clips.get = async (id) => {
      clips.get = find;
      await remove(context).expect(303);
      later(20 * SECOND);
      await link(context, alice, 'code-2');
      return find(id);
    };
    await handle(context, motionBody());
    expect(clips.get).toBe(find);
    expect(await context.stores.connections.get(alice.accountId)).toBeDefined();
    expect(await eventTimes(context)).toEqual([]);
  });
});
