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

const cookieOf = (response: request.Response) =>
  response.headers['set-cookie']![0]!.split(';')[0]!;

/** A linked, paying customer with one camera and one recording. */
async function customer(stores?: SqliteStores) {
  const context = setup({ companion: true, ...(stores && { stores }) });
  const cookie = cookieOf(await link(context, alice));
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

async function driveState(context: Context) {
  const response = await request(context.app)
    .post('/api/drive/connect')
    .set('Cookie', context.cookie)
    .set('Origin', ORIGIN)
    .type('form')
    .send({ accountId: alice.accountId, timeZone: 'America/Chicago' })
    .expect(303);
  return new URL(response.headers.location!).searchParams.get('state')!;
}

async function connectDrive(context: Context) {
  const state = await driveState(context);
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

const motionBody = (requestId?: string) =>
  ringPayload({
    accountId: alice.accountId,
    type: 'motion_detected',
    requestId,
    attributes: { source: 'd1', timestamp: NOW - 25 * SECOND, sub_type: 'human' },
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

  it('deletes nothing when the Drive folder cannot be moved, so it can be tried again', async () => {
    const context = await customer();
    await connectDrive(context);
    context.google.setTrashFails(true);
    const page = await remove(context, { confirm: 'yes', trashDrive: 'yes' }).expect(502);
    expect(page.text).toContain('not deleted yet');
    expect(await context.stores.connections.get(alice.accountId)).toBeDefined();

    context.google.setTrashFails(false);
    await remove(context, { confirm: 'yes', trashDrive: 'yes' }).expect(303);
    expect(context.google.trashed()).toEqual(['Everkeep']);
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

  it('does not finish a link that was deleted halfway', async () => {
    const context = await customer();
    context.fake.addCode('code-2', alice);
    await request(context.app).post('/ring/token').type('form').send({ code: 'code-2' });
    const completeLink = context.client.completeLink;
    context.client.completeLink = async (...args) => {
      await context.connections.remove(alice.accountId);
      return completeLink(...args);
    };
    const submit = () =>
      request(context.app)
        .post('/api/link')
        .set('Origin', ORIGIN)
        .type('form')
        .send(linkParams(alice));
    await submit().expect(409);
    await expectGone(context);
    await submit().expect(404);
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

  it('does not let a late removal delete a newer link', async () => {
    const context = await customer();
    later(5 * MINUTE);
    const removed = Date.now();
    await remove(context).expect(303);
    later(10 * MINUTE);
    await link(context, alice, 'code-2');

    await deliver(context.app, removedAt(removed)).expect(200);
    await context.queue.idle();
    expect(await context.stores.connections.get(alice.accountId)).toBeDefined();

    await deliver(context.app, removedAt(Date.now())).expect(200);
    await context.queue.idle();
    expect(await context.stores.connections.get(alice.accountId)).toBeUndefined();
  });
});
