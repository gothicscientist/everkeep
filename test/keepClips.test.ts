/** "Keep clips": what goes, and above all what stays. Only made-up files and temporary folders. */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepCutoff } from '../src/backup/keep.js';
import { checkFolder, claimFolder, FolderError, MARKER, placeOf } from '../src/companion/folder.js';
import { pair, type State, syncOnce } from '../src/companion/sync.js';
import type { KeepMonths } from '../src/store/types.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

const account = { accountId: 'ava1.ring.account.keep', email: 'customer@example.com' };
/** 2:00 pm in Chicago. */
const NOW = Date.parse('2026-12-25T20:00:00Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Well over 3 months later, and less than 6. */
const SPRING = Date.parse('2027-04-10T20:00:00Z');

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

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

function cookieFor(context: ReturnType<typeof setup>, userId: string): string {
  let cookie = '';
  const keep = (name: string, value: string) => (cookie = `${name}=${encodeURIComponent(value)}`);
  context.sessions.start({ cookie: keep } as never, userId);
  return cookie;
}

async function linked(options: Parameters<typeof setup>[0] & { drive?: boolean } = {}) {
  const { drive = true, ...rest } = options;
  const context = setup({ companion: true, ...rest });
  vi.setSystemTime(NOW - MINUTE); // linked before anything is recorded
  const response = await link(context, account);
  vi.setSystemTime(NOW);
  const cookie = response.headers['set-cookie']![0]!.split(';')[0]!;
  context.fake.setDevices(account.accountId, [{ id: 'd1', name: 'Front Door' }]);
  const user = (await context.stores.users.findByEmail(account.email))!;
  await context.stores.users.setTimeZone(user.id, 'America/Chicago');
  if (drive) {
    const start = await request(context.app)
      .post('/api/drive/connect')
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ accountId: account.accountId, timeZone: 'America/Chicago' })
      .expect(303);
    context.google.addCode('google-code');
    await request(context.app)
      .get('/api/drive/callback')
      .query({
        state: new URL(start.headers.location!).searchParams.get('state')!,
        code: 'google-code',
      })
      .set('Cookie', cookie)
      .expect(303);
  }
  const all = { ...context, userId: user.id };
  await plan(all);
  return all;
}

type Context = Awaited<ReturnType<typeof linked>>;

/** Ring says that the plan is paid for the next 40 days. */
async function plan(context: Context, paid = true) {
  context.fake.setSubscriptions(
    account.accountId,
    paid ? [{ devices: ['d1'], expiresAt: Date.now() + 40 * DAY }] : [],
  );
  await context.billing.reconcile(account.accountId);
}

let serial = 0;
/** Something happens in front of the camera. Returns its clip, saved in Google Drive if connected. */
async function motion(context: Context, at = Date.now() - 30 * SECOND, length = 25 * SECOND) {
  const id = `event-${++serial}`;
  vi.setSystemTime(at + length + 5 * SECOND);
  context.fake.setEvents('d1', [
    { id, type: 'motion', start: at, end: at + length, preroll: 0 },
  ]);
  await deliver(
    context.app,
    ringPayload({
      accountId: account.accountId,
      type: 'motion_detected',
      attributes: { source: 'd1', timestamp: at + 5 * SECOND, sub_type: 'human' },
    }),
  ).expect(200);
  await context.queue.idle();
  await context.backup.runDue();
  later(6 * MINUTE); // and once more, in case Ring revised it
  await context.backup.runDue();
  const clips = await context.stores.clips.listByAccount(account.accountId);
  return clips.find(({ eventTime }) => Math.abs(eventTime - at) < MINUTE)!.id;
}

async function travel(context: Context, to: number) {
  vi.setSystemTime(to);
  await plan(context);
}

const choose = (context: Context, months: KeepMonths | undefined) =>
  context.stores.users.setKeepMonths(context.userId, months);
const clip = async (context: Context, id: string) => (await context.stores.clips.get(id))!;
const fileOf = async (context: Context, id: string) =>
  context.google.file((await clip(context, id)).saved!.fileIds[0]!)!;
/** The videos that the customer still finds in their Google Drive. */
const inDrive = (context: Context) => context.google.videos().length - context.google.trashed().length;
const get = (context: Context, path: string) =>
  request(context.app).get(path).set('Cookie', cookieFor(context, context.userId));
const post = (context: Context, path: string, body: object) =>
  request(context.app)
    .post(path)
    .set('Cookie', cookieFor(context, context.userId))
    .set('Origin', ORIGIN)
    .type('form')
    .send(body);
async function incident(context: Context, clipId?: string): Promise<string> {
  const made = await post(context, '/api/incidents', { title: 'Porch', ...(clipId && { clipId }) });
  expect(made.status).toBe(303);
  return made.headers.location!.split('/').at(-1)!;
}

describe('how old is too old', () => {
  const at = (now: string, months: KeepMonths, zone: string) =>
    new Date(keepCutoff(Date.parse(now), months, zone)).toISOString();

  it.each([
    ['the same day 3 months ago', '2027-04-10T20:00:00Z', 3, 'America/Chicago', '2027-01-10T06:00:00.000Z'],
    ['in winter time, asked in summer time', '2027-07-01T12:00:00Z', 6, 'America/Chicago', '2027-01-01T06:00:00.000Z'],
    ['a year', '2027-04-10T20:00:00Z', 12, 'UTC', '2026-04-10T00:00:00.000Z'],
    ['no February 31st', '2027-05-31T12:00:00Z', 3, 'UTC', '2027-02-28T00:00:00.000Z'],
    ['February 29th', '2028-05-31T12:00:00Z', 3, 'UTC', '2028-02-29T00:00:00.000Z'],
    ['February 29th, a year later', '2029-02-28T12:00:00Z', 12, 'UTC', '2028-02-28T00:00:00.000Z'],
    ['into the year before', '2027-01-31T12:00:00Z', 3, 'UTC', '2026-10-31T00:00:00.000Z'],
    ['already tomorrow there', '2027-04-10T20:00:00Z', 3, 'Pacific/Kiritimati', '2027-01-10T10:00:00.000Z'],
    ['still yesterday there', '2027-04-10T05:00:00Z', 3, 'Pacific/Honolulu', '2027-01-09T10:00:00.000Z'],
  ] as const)('%s', (_, now, months, zone, expected) => {
    expect(at(now, months, zone)).toBe(expected);
  });

  it('counts whole days in the time zone of the customer', async () => {
    const context = await linked();
    const midnight = Date.parse('2027-01-10T06:00:00Z'); // in Chicago
    vi.setSystemTime(midnight - HOUR);
    await plan(context);
    const before = await motion(context, midnight - MINUTE);
    const after = await motion(context, midnight + MINUTE);
    await travel(context, SPRING);
    await choose(context, 3);
    await context.keep.runDue();
    expect((await clip(context, before)).status).toBe('removed');
    expect((await clip(context, after)).status).toBe('saved');
  });
});

describe('Google Drive', () => {
  it('keeps everything forever until the customer chooses otherwise', async () => {
    const context = await linked();
    await motion(context);
    await travel(context, NOW + 3 * 365 * DAY);
    await context.keep.runDue();
    expect((await context.stores.users.findById(context.userId))!.keepMonths).toBeUndefined();
    expect(inDrive(context)).toBe(1);
    expect(context.google.lookedUp).toEqual([]);
  });

  it('moves old clips to the trash, never deletes them, and says so', async () => {
    const context = await linked();
    const old = await motion(context);
    const file = await fileOf(context, old);
    await travel(context, SPRING - DAY);
    const recent = await motion(context);
    await travel(context, SPRING);
    await choose(context, 3);
    await context.keep.runDue();

    expect(context.google.trashed()).toEqual(['Everkeep/Front Door/2026-12-25/13-59-35 Motion.mp4']);
    expect(file.trashed).toBe(true);
    expect(context.google.deleted).toEqual([]);
    expect(await clip(context, old)).toMatchObject({
      status: 'removed',
      removed: { at: SPRING, months: 3 },
    });
    expect((await clip(context, old)).saved).toBeUndefined();
    expect((await clip(context, recent)).status).toBe('saved');

    const page = await get(context, '/clips').expect(200);
    expect(page.text).toContain('Removed after 3 months');
    const removed = await get(context, '/clips?show=removed').expect(200);
    expect(removed.text).toContain(`data-clip="${old}"`);
    expect(removed.text).not.toContain(`data-clip="${recent}"`);
    expect(removed.text).not.toContain('drive.google.com');
    const saved = await get(context, '/clips?show=kept').expect(200);
    expect(saved.text).not.toContain(`data-clip="${old}"`);
    expect((await get(context, '/activity').expect(200)).text).toContain('Removed after 3 months');
  });

  it('does it once: a second run, or a check of the history, changes nothing', async () => {
    const context = await linked();
    const old = await motion(context);
    await travel(context, SPRING);
    await choose(context, 3);
    await Promise.all([context.keep.runDue(), context.keep.runDue()]);
    const looks = context.google.lookedUp.length;
    const row = await clip(context, old);
    context.keep.chosen([account.accountId]);
    await context.keep.runDue();
    later(DAY);
    await context.keep.runDue();
    await context.maintain();
    await context.backup.runDue();
    expect(context.google.lookedUp).toHaveLength(looks);
    expect(await clip(context, old)).toEqual(row);
    expect(context.google.trashed()).toHaveLength(1);
  });

  it('runs once a day for each account', async () => {
    const context = await linked();
    await travel(context, SPRING - 60 * DAY);
    const old = await motion(context);
    await travel(context, SPRING + 29 * DAY);
    await choose(context, 3);
    await context.keep.runDue();
    expect((await clip(context, old)).status).toBe('saved');
    later(2 * DAY - HOUR);
    await plan(context);
    await context.keep.runDue();
    expect((await clip(context, old)).status).toBe('removed');
  });

  it('never touches a clip in an incident, until it is taken out', async () => {
    const context = await linked();
    const old = await motion(context);
    const id = await incident(context, old);
    await travel(context, SPRING);
    expect((await get(context, `/incidents/${id}`)).text).toContain('Saved clips stay in');
    await choose(context, 3);
    expect((await get(context, `/incidents/${id}`)).text).toContain(
      'Clips older than 3 months are then removed too.',
    );
    await context.keep.runDue();
    expect(context.google.lookedUp).toEqual([]);
    expect((await clip(context, old)).status).toBe('saved');

    await post(context, `/api/incidents/${id}/clips/${old}/remove`, {}).expect(303);
    later(DAY);
    await context.keep.runDue();
    expect((await clip(context, old)).status).toBe('removed');
  });

  it('does not let a clip into an incident while its file is going', async () => {
    const context = await linked();
    const old = await motion(context);
    const id = await incident(context);
    await travel(context, SPRING);
    await choose(context, 3);
    let answer: { status: number; text: string } | undefined;
    context.google.onTrash(async () => {
      answer = await post(context, `/api/incidents/${id}/clips`, { clipId: old });
    });
    await context.keep.runDue();
    expect(answer!.status).toBe(409);
    expect(answer!.text).toContain('Clip not added');
    // And not afterwards either.
    await post(context, `/api/incidents/${id}/clips`, { clipId: old }).expect(409);
    await post(context, '/api/incidents', { title: 'Late', clipId: old }).expect(409);
    expect((await get(context, `/incidents/${id}`).expect(200)).text).not.toContain(old);
  });

  describe('keeps a file that is not certainly ours and unchanged', () => {
    type Change = (context: Context, id: string) => void | Promise<void>;
    const change =
      (what: (file: NonNullable<ReturnType<Context['google']['file']>>) => void): Change =>
      async (context, id) =>
        what(await fileOf(context, id));
    const parentOf = (context: Context, id: string | undefined) =>
      context.google.file(context.google.file(id!)!.parentId!)!;
    const elsewhere = {
      id: 'holiday',
      name: 'Holiday',
      mimeType: 'application/vnd.google-apps.folder',
      appProperties: {},
    };
    it.each<[string, Change]>([
      ['renamed', change((file) => (file.name = 'Burglar.mp4'))],
      ['edited', change((file) => (file.data = Buffer.from('cut')))],
      ['without a fingerprint', change((file) => (file.noHash = true))],
      ['owned by somebody else', change((file) => (file.notOwned = true))],
      ['without our mark', change((file) => (file.appProperties = {}))],
      ['made before it happened', change((file) => (file.createdAt = NOW - 5 * DAY))],
      ['made in the future', change((file) => (file.createdAt = SPRING + 400 * DAY))],
      [
        'moved to another folder',
        async (context, id) => {
          context.google.putFile({ ...elsewhere });
          (await fileOf(context, id)).parentId = 'holiday';
        },
      ],
      ['moved to the top', change((file) => (file.parentId = undefined))],
      [
        'in a day folder that was moved',
        async (context, id) => {
          context.google.putFile({ ...elsewhere });
          parentOf(context, (await fileOf(context, id)).id).parentId = 'holiday';
        },
      ],
      [
        'in a camera folder that was moved',
        async (context, id) => {
          context.google.putFile({ ...elsewhere });
          const day = parentOf(context, (await fileOf(context, id)).id);
          parentOf(context, day.id).parentId = 'holiday';
        },
      ],
      [
        'in a day folder that was renamed',
        async (context, id) => {
          parentOf(context, (await fileOf(context, id)).id).name = '2026-12-25 burglary';
        },
      ],
      [
        'in a camera folder that was renamed',
        async (context, id) => {
          const day = parentOf(context, (await fileOf(context, id)).id);
          parentOf(context, day.id).name = 'Front Door evidence';
        },
      ],
      [
        'in the folder of another day',
        async (context, id) => {
          parentOf(context, (await fileOf(context, id)).id).appProperties = {
            everkeep_folder: 'e'.repeat(32),
          };
        },
      ],
    ])('%s', async (name, alter) => {
      const context = await linked();
      const odd = await motion(context);
      // The next day, because some of these change a whole day folder.
      const plain = await motion(context, NOW + DAY);
      await alter(context, odd);
      await travel(context, SPRING);
      await choose(context, 3);
      const before = await fileOf(context, odd);
      await context.keep.runDue();
      expect(before.trashed).toBeFalsy();
      expect((await clip(context, odd)).status).toBe('saved');
      // And the rest goes on.
      const both = name.startsWith('in a camera folder');
      expect((await clip(context, plain)).status).toBe(both ? 'saved' : 'removed');

      // Not asked about again every day, but not forgotten either.
      const looks = context.google.lookedUp.length;
      later(DAY);
      await context.keep.runDue();
      expect(context.google.lookedUp).toHaveLength(looks);
      later(31 * DAY);
      await plan(context);
      await context.keep.runDue();
      expect(context.google.lookedUp.length).toBeGreaterThan(looks);
      expect(before.trashed).toBeFalsy();
    });

    it('not found, for example because another Google account is connected', async () => {
      const context = await linked();
      const old = await motion(context);
      context.google.setFileData((await fileOf(context, old)).id, undefined);
      await travel(context, SPRING);
      await choose(context, 3);
      await context.keep.runDue();
      expect((await clip(context, old)).status).toBe('saved');
    });

    it('of a clip whose date makes no sense', async () => {
      const context = await linked();
      const old = await motion(context);
      const record = await clip(context, old);
      await context.stores.clips.delete(old);
      const now = NOW + 365 * DAY;
      await travel(context, now);
      // Saved today, but Ring said that it happened a year ago.
      await context.stores.clips.add({ ...record, createdAt: now });
      await choose(context, 3);
      await context.keep.runDue();
      expect(context.google.lookedUp).toEqual([]);
    });

    it('takes all files of a long recording or none', async () => {
      const context = await linked();
      const old = await motion(context, NOW, 20 * MINUTE);
      const ids = (await clip(context, old)).saved!.fileIds;
      expect(ids).toHaveLength(2);
      const second = context.google.file(ids[1]!)!;
      const { name } = second;
      second.name = 'Mine.mp4';
      await travel(context, SPRING);
      await choose(context, 3);
      await context.keep.runDue();
      expect(context.google.trashed()).toEqual([]);

      second.name = name;
      later(31 * DAY);
      await plan(context);
      await context.keep.runDue();
      expect(context.google.trashed()).toHaveLength(2);
      expect((await clip(context, old)).status).toBe('removed');
    });
  });

  describe('the name of a camera folder', () => {
    const cameraFolder = async (context: Context, id: string) => {
      const day = context.google.file((await fileOf(context, id)).parentId!)!;
      return context.google.file(day.parentId!)!;
    };
    /** The customer renames the camera in the Ring app. The next clip goes in the same folder. */
    async function renamedInRing() {
      const context = await linked();
      const first = await motion(context);
      context.fake.setDevices(account.accountId, [{ id: 'd1', name: 'Porch' }]);
      later(HOUR);
      const second = await motion(context, NOW + DAY);
      expect((await clip(context, second)).deviceName).toBe('Porch');
      const folder = await cameraFolder(context, first);
      expect(await cameraFolder(context, second)).toBe(folder);
      expect(folder.name).toBe('Front Door');
      return { context, folder, ids: [first, second] };
    }
    async function clean(context: Context) {
      await travel(context, SPRING);
      await choose(context, 3);
      await context.keep.runDue();
    }
    const statuses = async (context: Context, ids: string[]) =>
      Promise.all(ids.map(async (id) => (await clip(context, id)).status));

    it('is still ours after the camera was renamed in Ring: old clips go', async () => {
      const { context, ids } = await renamedInRing();
      await clean(context);
      expect(await statuses(context, ids)).toEqual(['removed', 'removed']);
    });

    it('is theirs once they change it, also to the new name of the camera', async () => {
      const { context, folder, ids } = await renamedInRing();
      folder.name = 'Porch';
      await clean(context);
      expect(await statuses(context, ids)).toEqual(['saved', 'saved']);
      expect(context.google.trashed()).toEqual([]);

      // New clips are still saved there, and with its old name it is ours again.
      const recent = await motion(context);
      expect(await cameraFolder(context, recent)).toBe(folder);
      folder.name = 'Front Door';
      later(31 * DAY);
      await plan(context);
      await context.keep.runDue();
      expect(await statuses(context, ids)).toEqual(['removed', 'removed']);
    });

    it('is compared with the name at saving in a folder from before we marked it', async () => {
      const { context, folder, ids } = await renamedInRing();
      delete folder.appProperties.everkeep_name;
      await clean(context);
      // Not certain for the second one, so it stays.
      expect(await statuses(context, ids)).toEqual(['removed', 'saved']);
    });

    it('changed during a removal: what is not in the trash yet stays', async () => {
      const context = await linked();
      const long = await motion(context, NOW, 20 * MINUTE); // two files
      const folder = await cameraFolder(context, long);
      context.google.onTrash(() => void (folder.name = 'Evidence'));
      await clean(context);
      expect(context.google.trashed()).toHaveLength(1);
      expect((await clip(context, long)).status).toBe('saved');
      expect((await clip(context, long)).saved!.fileIds).toHaveLength(1);
    });
  });

  describe('the whole Everkeep folder', () => {
    type Folder = NonNullable<ReturnType<Context['google']['file']>>;
    type Change = (context: Context, folder: Folder) => void;
    const topOf = async (context: Context, id: string) => {
      let at = await fileOf(context, id);
      while (at.parentId) at = context.google.file(at.parentId)!;
      return at;
    };
    const move: Change = (context, folder) => {
      context.google.putFile({ id: 'attic', name: 'Attic', appProperties: {} });
      folder.parentId = 'attic';
    };

    it.each<[string, Change]>([
      ['moved', move],
      ['renamed', (_, folder) => void (folder.name = 'Ring evidence')],
      ['renamed by one capital letter', (_, folder) => void (folder.name = 'everkeep')],
      ['at a place that Google does not tell us', ({ google }) => google.hideTop()],
    ])('%s: every clip in it stays, and new ones are still saved', async (_, alter) => {
      const context = await linked();
      const ids = [await motion(context), await motion(context, NOW + DAY)];
      const folder = await topOf(context, ids[0]!);
      alter(context, folder);
      await travel(context, SPRING);
      await choose(context, 3);
      await context.keep.runDue();
      expect(context.google.trashed()).toEqual([]);
      for (const id of ids) expect((await clip(context, id)).status).toBe('saved');

      const recent = await motion(context);
      expect((await clip(context, recent)).status).toBe('saved');
      expect(await topOf(context, recent)).toBe(folder.parentId ? context.google.file('attic') : folder);

      // Asked about again after a month, and still theirs.
      const looks = context.google.lookedUp.length;
      later(DAY);
      await context.keep.runDue();
      expect(context.google.lookedUp).toHaveLength(looks);
      later(31 * DAY);
      await plan(context);
      await context.keep.runDue();
      expect(context.google.lookedUp.length).toBeGreaterThan(looks);
      expect(context.google.trashed()).toEqual([]);

      // Put back as it was, it is ours to clean up again.
      Object.assign(folder, { name: 'Everkeep', parentId: undefined });
      context.google.hideTop(false);
      later(31 * DAY);
      await plan(context);
      await context.keep.runDue();
      for (const id of ids) expect((await clip(context, id)).status).toBe('removed');
    });

    it.each<[string, Change]>([
      ['moved', move],
      ['renamed', (_, folder) => void (folder.name = 'Ring evidence')],
    ])('%s during a removal: what is not in the trash yet stays', async (_, alter) => {
      const context = await linked();
      const long = await motion(context, NOW, 20 * MINUTE); // two files
      const other = await motion(context, NOW + DAY);
      const folder = await topOf(context, long);
      await travel(context, SPRING);
      await choose(context, 3);
      context.google.onTrash(() => alter(context, folder));
      await context.keep.runDue();
      expect(context.google.trashed()).toHaveLength(1);
      expect((await clip(context, long)).status).toBe('saved');
      expect((await clip(context, long)).saved!.fileIds).toHaveLength(1);
      expect((await clip(context, other)).status).toBe('saved');
    });

    it('untouched: old clips go, also when there is another folder with that name', async () => {
      const context = await linked();
      const old = await motion(context);
      context.google.putFile({ id: 'mine', name: 'Everkeep', appProperties: {} });
      await travel(context, SPRING);
      await choose(context, 3);
      await context.keep.runDue();
      expect((await clip(context, old)).status).toBe('removed');
      expect(context.google.trashed()).toHaveLength(1);
      expect(context.google.file('mine')!.trashed).toBeFalsy();
    });
  });

  it('keeps everything after the plan ended', async () => {
    const context = await linked();
    await motion(context);
    vi.setSystemTime(SPRING);
    await choose(context, 3);
    await plan(context, false);
    await context.keep.runDue();
    expect(inDrive(context)).toBe(1);
    expect(context.google.lookedUp).toEqual([]);
  });

  it('stops when the plan ends halfway', async () => {
    const context = await linked();
    for (let i = 0; i < 3; i++) await motion(context, NOW + i * HOUR);
    await travel(context, SPRING);
    await choose(context, 3);
    context.google.onTrash(() => plan(context, false));
    await context.keep.runDue();
    expect(context.google.trashed()).toHaveLength(1);
  });

  it('keeps everything while Ring does not say whether the plan is paid', async () => {
    const context = await linked();
    await motion(context);
    await travel(context, SPRING);
    await choose(context, 3);
    // A server that just started has only the old answer: paid until next month.
    context.fake.silencePlan(account.accountId);
    const { stores, encryptionKey, fake, google } = context;
    const restarted = setup({ stores, encryptionKey, fake, google, companion: true });
    await restarted.billing.reconcile(account.accountId).catch(() => {});
    await restarted.keep.runDue();
    expect(inDrive(context)).toBe(1);

    fake.silencePlan(account.accountId, false);
    await plan({ ...restarted, userId: context.userId });
    later(DAY);
    await restarted.keep.runDue();
    expect(inDrive(context)).toBe(0);
  });

  it('keeps everything while Ring is signed out', async () => {
    const context = await linked();
    await motion(context);
    await travel(context, SPRING);
    await choose(context, 3);
    const connection = (await context.stores.connections.get(account.accountId))!;
    const signedOut = { ...connection, status: 'needs_relink' as const };
    expect(await context.stores.connections.replace(signedOut, connection.version)).toBe(true);
    await context.keep.runDue();
    expect(inDrive(context)).toBe(1);
  });

  it('removes nothing when our clock is wrong', async () => {
    const context = await linked();
    const old = await motion(context);
    const google = Date.now();
    context.google.setClock(() => google); // it is still December
    await travel(context, SPRING);
    await choose(context, 3);
    await context.keep.runDue();
    expect(inDrive(context)).toBe(1);
    expect((await clip(context, old)).driveKeptAt).toBeUndefined(); // the file is fine

    context.google.setClock(Date.now); // the clock was right after all
    await context.keep.runDue();
    expect(inDrive(context)).toBe(0);
  });

  it('removes nothing on an error, and tries again', async () => {
    const context = await linked();
    const old = await motion(context);
    await travel(context, SPRING);
    await choose(context, 3);
    context.google.setTrashFails(true);
    await context.keep.runDue();
    expect((await clip(context, old)).status).toBe('saved');
    expect(inDrive(context)).toBe(1);
    context.google.setTrashFails(false);
    later(DAY);
    await context.keep.runDue();
    expect((await clip(context, old)).status).toBe('removed');
  });

  it('settles a removal that stopped halfway, also after Forever was chosen', async () => {
    const context = await linked();
    const first = await motion(context);
    const second = await motion(context, NOW + HOUR);
    await travel(context, SPRING);
    await choose(context, 3);
    // Google did it, but the answer never came: the same as a server that stopped there.
    context.google.onTrash((id) => {
      context.google.file(id)!.trashed = true;
      context.google.onTrash(() => {
        throw new Error('offline');
      });
      throw new Error('connection lost');
    });
    await context.keep.runDue();
    expect((await clip(context, first)).status).toBe('saved'); // not known yet
    expect(context.google.trashed()).toHaveLength(1);

    context.google.onTrash(undefined);
    await choose(context, undefined);
    later(DAY);
    await context.keep.runDue();
    expect((await clip(context, first)).status).toBe('removed');
    expect((await clip(context, second)).status).toBe('saved');
    expect(context.google.trashed()).toHaveLength(1);
  });

  it('does not call a clip removed when another Google account came in the middle', async () => {
    const context = await linked();
    const old = await motion(context);
    const file = await fileOf(context, old);
    await travel(context, SPRING);
    await choose(context, 3);
    context.google.onTrash(() => {
      throw new Error('offline'); // stopped before Google did it
    });
    await context.keep.runDue();
    // The new account is empty, and does not show us the files of the other one.
    context.google.onTrash(undefined);
    context.google.setFileData(file.id, undefined);
    later(DAY);
    await context.keep.runDue();
    expect((await clip(context, old)).status).toBe('saved');
    expect(context.google.trashed()).toEqual([]);
  });

  it('stops at once when the customer goes back to Forever', async () => {
    const context = await linked();
    const ids = [];
    for (let i = 0; i < 4; i++) ids.push(await motion(context, NOW + i * HOUR));
    await travel(context, SPRING);
    await choose(context, 3);
    context.google.onTrash(async () => {
      await post(context, '/api/settings/keep', { months: 'forever' }).expect(303);
    });
    await context.keep.runDue();
    expect(context.google.trashed()).toHaveLength(1);
    const states = await Promise.all(ids.map(async (id) => (await clip(context, id)).status));
    expect(states).toEqual(['removed', 'saved', 'saved', 'saved']);
    context.google.onTrash(undefined);
    later(DAY);
    await context.keep.runDue();
    expect(context.google.trashed()).toHaveLength(1);
  });

  it('stops between two files when the server stops, and goes on after a restart', async () => {
    const context = await linked();
    for (let i = 0; i < 3; i++) await motion(context, NOW + i * HOUR);
    await travel(context, SPRING);
    await choose(context, 3);
    context.google.onTrash(() => context.keep.stop());
    await context.keep.runDue();
    expect(context.google.trashed()).toHaveLength(1);
    context.google.onTrash(undefined);
    const { stores, encryptionKey, fake, google } = context;
    const restarted = setup({ stores, encryptionKey, fake, google, companion: true });
    await plan({ ...restarted, userId: context.userId });
    await restarted.keep.runDue();
    expect(context.google.trashed()).toHaveLength(3);
  });

  it('takes a file that the customer put in the trash as gone', async () => {
    const context = await linked();
    const old = await motion(context);
    (await fileOf(context, old)).trashed = true;
    await travel(context, SPRING);
    await choose(context, 3);
    await context.keep.runDue();
    expect(await clip(context, old)).toMatchObject({ status: 'removed' });
    expect((await clip(context, old)).removed!.months).toBeUndefined(); // we did not do it
    const page = await get(context, '/clips?show=removed').expect(200);
    expect(page.text).toContain('Removed');
    expect(page.text).not.toContain('Removed after');
  });
});

describe('PC or NAS', () => {
  const expected = ['Front Door', '2026-12-25', '13-59-35 Motion.mp4'];

  async function paired(options: { drive?: boolean } = {}) {
    const context = await linked({ drive: options.drive ?? false });
    const server = context.app.listen(0);
    servers.push(server);
    await new Promise((done) => server.once('listening', done));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const folder = mkdtempSync(join(tmpdir(), 'everkeep-keep-'));
    folders.push(folder);
    const folderId = await claimFolder(folder);
    const place = await placeOf(folder);
    let code = '';
    const token = await pair({
      server: url,
      name: 'Home PC',
      show: (start) => (code = start.code),
      sleep: async () => {
        await request(context.app)
          .post('/api/companion/approve')
          .set('Cookie', cookieFor(context, context.userId))
          .set('Origin', ORIGIN)
          .type('form')
          .send({ accountId: account.accountId, timeZone: 'America/Chicago', code })
          .expect(200);
      },
    });
    const state: State = { clips: {} };
    const sync = (more: Partial<Parameters<typeof syncOnce>[0]> = {}) =>
      syncOnce({
        server: url,
        token,
        folder,
        place,
        state,
        saveState: async () => {},
        checkFolder: () => checkFolder(folder, folderId, 0),
        ...more,
      });
    const old = await motion(context);
    await sync();
    const path = join(folder, ...expected);
    expect(existsSync(path)).toBe(true);
    await travel(context, SPRING);
    await choose(context, 3);
    return { ...context, url, token, folder, folderId, state, sync, old, path };
  }

  type Paired = Awaited<ReturnType<typeof paired>>;
  const copyOf = async (context: Paired, id = context.old) =>
    (await context.stores.companions.listCopies([id])).get(id)?.[0];
  /** Loses the connection at requests that end like this. */
  const cut =
    (end: string): typeof fetch =>
    (input, init) =>
      String(input).endsWith(end) ? Promise.reject(new Error('offline')) : fetch(input, init);

  /** Something happens after the server listed the clip, right before it is asked for a yes. */
  const beforeAsking =
    (act: () => Promise<unknown>): typeof fetch =>
    async (input, init) => {
      if (String(input).endsWith('/remove')) await act();
      return fetch(input, init);
    };

  it('deletes the old file and its empty date folder, and nothing else', async () => {
    const context = await paired();
    const recent = await motion(context);
    writeFileSync(join(context.folder, 'Front Door', 'notes.txt'), 'mine');
    await context.sync();
    expect(existsSync(context.path)).toBe(false);
    expect(readdirSync(context.folder).sort()).toEqual([MARKER, 'Front Door']);
    expect(readdirSync(join(context.folder, 'Front Door')).sort()).toEqual(['2027-04-10', 'notes.txt']);
    expect(await clip(context, context.old)).toMatchObject({
      status: 'removed',
      removed: { months: 3 },
    });
    expect((await clip(context, recent)).status).toBe('saved');
    expect(Object.keys(context.state.clips)).toEqual([recent]);
    expect(context.state.removing).toEqual([]);

    // Not copied again, and nothing more to do.
    expect(await context.sync()).toBe(0);
    expect(existsSync(context.path)).toBe(false);
    expect((await get(context, '/clips?show=removed')).text).toContain('Removed after 3 months');
  });

  it('deletes it also after the camera was renamed in Ring', async () => {
    const context = await paired();
    context.fake.setDevices(account.accountId, [{ id: 'd1', name: 'Porch' }]);
    later(HOUR);
    const recent = await motion(context);
    await context.sync();
    expect(context.state.clips[recent]![0]!.path[0]).toBe('Porch');
    expect(existsSync(context.path)).toBe(false);
    expect((await clip(context, context.old)).status).toBe('removed');
  });

  it('leaves a date folder with something else in it', async () => {
    const context = await paired();
    const own = join(context.path, '..', 'my copy.mp4');
    writeFileSync(own, 'mine');
    await context.sync();
    expect(existsSync(context.path)).toBe(false);
    expect(existsSync(own)).toBe(true);
  });

  it('keeps the clip as saved while the other copy is still there', async () => {
    const context = await paired({ drive: true });
    await context.keep.runDue();
    expect(await clip(context, context.old)).toMatchObject({ status: 'saved' });
    expect((await clip(context, context.old)).saved).toBeUndefined();
    expect((await get(context, '/clips')).text).toContain('On PC');
    await context.sync();
    expect((await clip(context, context.old)).status).toBe('removed');
  });

  it('keeps everything on a computer whose program does not know the setting', async () => {
    const context = await paired();
    const answer = await request(context.url)
      .get('/api/companion/jobs')
      .set('Authorization', `Bearer ${context.token}`)
      .expect(200);
    expect(answer.body).toEqual({ jobs: [] });
    await context.keep.runDue();
    expect(existsSync(context.path)).toBe(true);
    expect((await clip(context, context.old)).status).toBe('saved');
    expect((await get(context, '/settings/keep?months=3')).status).toBe(303); // chosen already

    await choose(context, undefined);
    const page = await get(context, '/settings/keep?months=3').expect(200);
    expect(page.text).toContain('Keep clips for 3 months?');
    expect(page.text).toContain('Clips on Home PC stay until you update Everkeep there.');
  });

  describe('keeps the file', () => {
    it.each<[string, (context: Paired) => void | Promise<unknown>]>([
      ['changed', ({ path }) => writeFileSync(path, 'cut')],
      ['moved, and does not look for it', ({ path }) => renameSync(path, `${path}.bak`)],
      [
        'replaced by a folder',
        ({ path }) => {
          rmSync(path);
          mkdirSync(path);
        },
      ],
      ['that it has no record of', ({ state, old }) => void delete state.clips[old]],
      [
        'whose record differs from the server',
        ({ state, old }) => void (state.clips[old]![0]!.sha256 = 'a'.repeat(64)),
      ],
      [
        'that was changed together with its record',
        ({ state, old, path }) => {
          writeFileSync(path, 'cut');
          state.clips[old]![0]!.sha256 = createHash('sha256').update('cut').digest('hex');
        },
      ],
      [
        'that is not in the folder of its date',
        ({ state, old, path, folder }) => {
          const other = [expected[0]!, '2026-11-02', expected[2]!];
          mkdirSync(join(folder, other[0]!, other[1]!));
          renameSync(path, join(folder, ...other));
          state.clips[old]![0]!.path = other;
        },
      ],
    ])('%s', async (_, alter) => {
      const context = await paired();
      await alter(context);
      const before = readdirSync(context.folder, { recursive: true }).map(String).sort();
      await context.sync();
      expect(readdirSync(context.folder, { recursive: true }).map(String).sort()).toEqual(before);
      expect((await clip(context, context.old)).status).toBe('saved');
      expect((await copyOf(context))!.keptAt).toBe(SPRING);
    });

    // Windows lets only administrators make such a link.
    it.skipIf(process.platform === 'win32')('that is only a link to one elsewhere', async () => {
      const context = await paired();
      const elsewhere = join(context.folder, 'Mine.mp4');
      renameSync(context.path, elsewhere);
      symlinkSync(elsewhere, context.path);
      await context.sync();
      expect(existsSync(context.path)).toBe(true);
      expect(existsSync(elsewhere)).toBe(true);
    });

    it('changed while the server was asked', async () => {
      const context = await paired();
      await context.sync({
        fetch: (input, init) => {
          if (String(input).endsWith('/remove')) writeFileSync(context.path, 'cut');
          return fetch(input, init);
        },
      });
      expect(existsSync(context.path)).toBe(true);
      expect((await clip(context, context.old)).status).toBe('saved');
    });

    it('in an incident', async () => {
      const context = await paired();
      await incident(context, context.old);
      await context.sync();
      expect(existsSync(context.path)).toBe(true);
    });

    it('that went into an incident just before the last question', async () => {
      const context = await paired();
      const id = await incident(context);
      await context.sync({
        fetch: beforeAsking(() =>
          context.stores.incidents.addClip(id, context.old, account.accountId, Date.now()),
        ),
      });
      expect(existsSync(context.path)).toBe(true);
      expect(context.state.removing).toEqual([]);
    });

    it('when Forever is chosen just before the last question', async () => {
      const context = await paired();
      await context.sync({ fetch: beforeAsking(() => choose(context, undefined)) });
      expect(existsSync(context.path)).toBe(true);
      expect((await clip(context, context.old)).status).toBe('saved');
    });

    it('after the plan ended', async () => {
      const context = await paired();
      await plan(context, false);
      await context.sync();
      expect(existsSync(context.path)).toBe(true);
    });

    it('when the plan ends just before the last question', async () => {
      const context = await paired();
      await context.sync({ fetch: beforeAsking(() => plan(context, false)) });
      expect(existsSync(context.path)).toBe(true);
    });

    it('when the server cannot be asked right before', async () => {
      const context = await paired();
      await context.sync({ fetch: cut('/remove') });
      expect(existsSync(context.path)).toBe(true);
      await context.sync();
      expect(existsSync(context.path)).toBe(false);
    });

    it.each([
      ['a year ahead', 365 * DAY],
      ['two days behind', -2 * DAY],
      ['far behind', -100 * DAY],
    ])('when the clock of this computer is %s', async (_, off) => {
      const context = await paired();
      await context.sync({ now: () => Date.now() + off });
      expect(existsSync(context.path)).toBe(true);
    });

    it('when the server calls a new clip old', async () => {
      const context = await paired();
      const recent = await motion(context);
      await context.sync();
      const [file] = context.state.clips[recent]!;
      const lie: typeof fetch = async (input, init) => {
        const before = Date.now();
        if (String(input).endsWith('/remove')) return Response.json({ remove: true, now: before });
        if (!String(input).includes('/jobs')) return fetch(input, init);
        const remove = [
          { clipId: recent, eventTime: before - MINUTE, before, copies: [[file!.sha256]] },
        ];
        return Response.json({ jobs: [], remove });
      };
      await context.sync({ fetch: lie });
      expect(existsSync(join(context.folder, ...file!.path))).toBe(true);
    });

    it('while another drive is in its place, and says that the folder is missing', async () => {
      const context = await paired();
      const away = `${context.folder}-away`;
      renameSync(context.folder, away);
      folders.push(away);
      mkdirSync(context.folder);
      await expect(context.sync()).rejects.toThrow(FolderError);
      // Also when that happens in the middle.
      rmSync(context.folder, { recursive: true });
      renameSync(away, context.folder);
      let swapped = false;
      const swap = async () => {
        await checkFolder(context.folder, context.folderId, 0);
        if (swapped) return;
        swapped = true;
        renameSync(context.folder, away);
        mkdirSync(context.folder);
      };
      await expect(context.sync({ checkFolder: swap })).rejects.toThrow(FolderError);
      expect((await copyOf(context))!.status).toBe('saved');
      expect((await copyOf(context))!.keptAt).toBeUndefined(); // nothing was learned about it
      rmSync(context.folder, { recursive: true });
      renameSync(away, context.folder);
      await context.sync();
      expect(existsSync(context.path)).toBe(false);
    });
  });

  describe('the whole folder', () => {
    /** A link to a folder. Windows lets everybody make this kind. */
    const leaveLink = (from: string, to: string) => symlinkSync(to, from, 'junction');
    const awayFrom = (folder: string) => {
      const away = `${folder}-moved`;
      folders.push(away);
      return away;
    };
    const inside = (folder: string) => join(folder, ...expected);

    it.each(['moved', 'renamed'])('%s: its clips stay, and the program says it is gone', async (how) => {
      const context = await paired();
      let away = awayFrom(context.folder);
      if (how === 'moved') {
        mkdirSync(away);
        away = join(away, basename(context.folder));
      }
      renameSync(context.folder, away);
      await expect(context.sync()).rejects.toThrow(FolderError);
      expect(existsSync(inside(away))).toBe(true);
      expect(existsSync(context.folder)).toBe(false); // and it makes no new one
      expect((await clip(context, context.old)).status).toBe('saved');
    });

    it('moved, with a link at its old place: its clips stay, and new ones are still saved', async () => {
      const context = await paired();
      const recent = await motion(context);
      const away = awayFrom(context.folder);
      renameSync(context.folder, away);
      leaveLink(context.folder, away);
      const log: string[] = [];
      expect(await context.sync({ log: (line) => log.push(line) })).toBe(1);
      expect(existsSync(inside(away))).toBe(true);
      expect((await clip(context, context.old)).status).toBe('saved');
      expect((await copyOf(context))!.keptAt).toBeDefined();
      expect((await copyOf(context, recent))!.status).toBe('saved');
      expect(log[0]).toContain('Old clips stay, because the Everkeep folder may have been moved.');
      // Asked about again after a month, and still theirs.
      later(31 * DAY);
      await plan(context);
      await context.sync();
      expect(existsSync(inside(away))).toBe(true);

      // Until the customer chooses that folder in the program's own settings.
      later(31 * DAY);
      await plan(context);
      await context.sync({
        folder: away,
        place: await placeOf(away),
        checkFolder: () => checkFolder(away, context.folderId, 0),
      });
      expect(existsSync(inside(away))).toBe(false);
      expect((await clip(context, context.old)).status).toBe('removed');
    });

    // Elsewhere, that is another path: "renamed" above.
    it.skipIf(process.platform === 'linux')('renamed by capital letters only', async () => {
      const context = await paired();
      const renamed = join(dirname(context.folder), basename(context.folder).toUpperCase());
      renameSync(context.folder, renamed);
      await context.sync();
      expect(existsSync(inside(renamed))).toBe(true);
      expect((await clip(context, context.old)).status).toBe('saved');
    });

    it.each([
      ['camera', 1],
      ['date', 2],
    ])('stays, but its %s folder was moved, with a link at the old place', async (_, depth) => {
      const context = await paired();
      const from = join(context.folder, ...expected.slice(0, depth));
      const away = awayFrom(context.folder);
      renameSync(from, away);
      leaveLink(from, away);
      await context.sync();
      expect(existsSync(join(away, ...expected.slice(depth)))).toBe(true);
      expect((await clip(context, context.old)).status).toBe('saved');
    });

    it.each([
      ['camera', 1],
      ['date', 2],
    ])('stays, but its %s folder was renamed', async (_, depth) => {
      const context = await paired();
      const from = join(context.folder, ...expected.slice(0, depth));
      renameSync(from, `${from} evidence`);
      await context.sync();
      expect(existsSync(join(`${from} evidence`, ...expected.slice(depth)))).toBe(true);
      expect((await clip(context, context.old)).status).toBe('saved');
      expect((await copyOf(context))!.keptAt).toBe(SPRING);
    });

    it.each([
      ['with', true],
      ['without', false],
    ])('moved during a removal, %s a link: its clips stay', async (_, link) => {
      const context = await paired();
      const away = awayFrom(context.folder);
      const moving = context.sync({
        fetch: (input, init) => {
          if (String(input).endsWith('/remove')) {
            renameSync(context.folder, away);
            if (link) leaveLink(context.folder, away);
          }
          return fetch(input, init);
        },
      });
      if (link) await moving;
      else await expect(moving).rejects.toThrow(FolderError);
      expect(existsSync(inside(away))).toBe(true);
      expect((await clip(context, context.old)).status).toBe('saved');
      expect(context.state.removing).toEqual([]);
    });

    it('at a place that was never written down: its clips stay', async () => {
      const context = await paired();
      await context.sync({ place: undefined });
      expect(existsSync(context.path)).toBe(true);
      expect((await clip(context, context.old)).status).toBe('saved');
    });
  });

  it('makes room on a full disk, and still says when it stays full', async () => {
    const context = await paired();
    const full = () => Promise.reject(new FolderError('full'));
    await expect(context.sync({ checkFolder: full })).rejects.toThrow('almost full');
    expect(existsSync(context.path)).toBe(false);
    expect((await clip(context, context.old)).status).toBe('removed');
  });

  it('tells the server later when the connection was lost right after, also under Forever', async () => {
    const context = await paired();
    await context.sync({ fetch: cut('/removed') });
    expect(existsSync(context.path)).toBe(false);
    expect((await clip(context, context.old)).status).toBe('saved'); // not known yet
    expect(context.state.removing).toMatchObject([{ clipId: context.old, folder: context.folder }]);
    await choose(context, undefined);
    await context.sync();
    expect((await clip(context, context.old)).status).toBe('removed');
    expect(context.state).toEqual({ clips: {}, removing: [] });
  });

  it('finishes a long recording when the program stopped between two files', async () => {
    const context = await paired();
    vi.setSystemTime(NOW);
    const long = await motion(context, NOW + HOUR, 20 * MINUTE);
    await context.sync();
    const paths = context.state.clips[long]!.map(({ path }) => join(context.folder, ...path));
    expect(paths).toHaveLength(2);
    await travel(context, SPRING);
    // As it was written down before the first file went.
    context.state.removing = [
      {
        clipId: long,
        folder: context.folder,
        folderId: context.folderId,
        place: await placeOf(context.folder),
        paths: [context.state.clips[long]![0]!.path.join('/')],
      },
    ];
    rmSync(paths[0]!);
    await context.sync();
    expect(paths.map((path) => existsSync(path))).toEqual([false, false]);
    expect((await clip(context, long)).status).toBe('removed');
  });

  describe('a removal that stopped in the middle', () => {
    /** The customer chooses another folder, new and empty, in the program's settings. */
    async function anotherFolder() {
      const folder = mkdtempSync(join(tmpdir(), 'everkeep-keep-new-'));
      folders.push(folder);
      const folderId = await claimFolder(folder);
      return {
        folder,
        place: await placeOf(folder),
        checkFolder: () => checkFolder(folder, folderId, 0),
      };
    }
    const restarted = (context: Paired) => ({
      state: JSON.parse(JSON.stringify(context.state)) as State,
    });
    const status = async (context: Paired) => (await clip(context, context.old)).status;
    /** A long recording whose first file is gone. The second one is held by another program. */
    async function half() {
      const context = await paired();
      vi.setSystemTime(NOW);
      const long = await motion(context, NOW + HOUR, 20 * MINUTE);
      await context.sync();
      const paths = context.state.clips[long]!.map(({ path }) => join(context.folder, ...path));
      await travel(context, SPRING);
      const written: State[] = [];
      await context.sync({
        saveState: async (next) => {
          written.push(JSON.parse(JSON.stringify(next)) as State);
          // Its content stays the same, but it was touched: not as it was a moment ago.
          if (!existsSync(paths[0]!)) utimesSync(paths[1]!, new Date(NOW), new Date(NOW));
        },
      });
      expect(paths.map((path) => existsSync(path))).toEqual([false, true]);
      return { context, long, paths };
    }

    it('before the file went, then another folder: the clip stays', async () => {
      const context = await paired();
      await context.sync({ fetch: cut('/remove') });
      expect(existsSync(context.path)).toBe(true);
      const next = await anotherFolder();
      await context.sync({ ...next, ...restarted(context) });
      expect(existsSync(context.path)).toBe(true);
      expect(await status(context)).toBe('saved');
    });

    it.each([
      ['camera', 1],
      ['date', 2],
    ])('before the file went, then its %s folder was renamed: the clip stays', async (_, depth) => {
      const context = await paired();
      await context.sync({ fetch: cut('/remove') });
      const from = join(context.folder, ...expected.slice(0, depth));
      renameSync(from, `${from} evidence`);
      await context.sync(restarted(context));
      expect(existsSync(join(`${from} evidence`, ...expected.slice(depth)))).toBe(true);
      expect(await status(context)).toBe('saved');
    });

    it('after the file went, then another folder: looks in the first one', async () => {
      const context = await paired();
      await context.sync({ fetch: cut('/removed') });
      expect(existsSync(context.path)).toBe(false);
      const next = await anotherFolder();
      const { state } = restarted(context);
      await context.sync({ ...next, state });
      expect(await status(context)).toBe('removed');
      expect(state).toEqual({ clips: {}, removing: [] });
      expect(readdirSync(join(context.folder, 'Front Door'))).toEqual([]);
      expect(readdirSync(next.folder)).toEqual([MARKER]);
    });

    it.each(['unplugged', 'replaced by another drive'])(
      'and the first folder is %s: waits for it',
      async (how) => {
        const context = await paired();
        await context.sync({ fetch: cut('/removed') });
        const next = await anotherFolder();
        const away = `${context.folder}-away`;
        renameSync(context.folder, away);
        folders.push(away);
        if (how !== 'unplugged') await claimFolder(context.folder);
        const { state } = restarted(context);
        await context.sync({ ...next, state });
        expect(await status(context)).toBe('saved');

        rmSync(context.folder, { recursive: true, force: true });
        renameSync(away, context.folder);
        await context.sync({ ...next, state: JSON.parse(JSON.stringify(state)) as State });
        expect(await status(context)).toBe('removed');
      },
    );

    it('with one of two files gone, then another folder: the clip stays', async () => {
      const { context, long, paths } = await half();
      await context.sync({ ...(await anotherFolder()), ...restarted(context) });
      expect(existsSync(paths[1]!)).toBe(true);
      expect((await clip(context, long)).status).toBe('saved');
    });

    it('with one of two files gone, and the owner moved the other: the clip stays', async () => {
      const { context, long, paths } = await half();
      const mine = join(context.folder, 'Mine.mp4');
      renameSync(paths[1]!, mine);
      await context.sync(restarted(context));
      later(31 * DAY);
      await plan(context);
      await context.sync(restarted(context));
      expect(existsSync(mine)).toBe(true);
      expect((await clip(context, long)).status).toBe('saved');
    });

    it('with one of two files gone: finishes it later', async () => {
      const { context, long, paths } = await half();
      later(31 * DAY);
      await plan(context);
      await context.sync(restarted(context));
      expect(existsSync(paths[1]!)).toBe(false);
      expect((await clip(context, long)).status).toBe('removed');
    });

    it('as an older version wrote it down, without the folder: not called removed', async () => {
      const context = await paired();
      const mine = join(context.folder, 'Mine.mp4');
      renameSync(context.path, mine);
      const { state } = restarted(context);
      Object.assign(state, { removing: [context.old] });
      await context.sync({ state });
      expect(await status(context)).toBe('saved');
    });
  });

  it('does not let one computer speak for the clips of another account', async () => {
    const context = await paired();
    const other = { accountId: 'ava1.ring.account.other', email: 'other@example.com' };
    vi.setSystemTime(NOW - MINUTE);
    await link(context, other, 'code-2');
    vi.setSystemTime(SPRING);
    await context.stores.clips.add({
      ...(await clip(context, context.old)),
      id: 'theirs',
      accountId: other.accountId,
    });
    const call = (path: string, body: object) =>
      request(context.url)
        .post(`/api/companion/clips/theirs/${path}`)
        .set('Authorization', `Bearer ${context.token}`)
        .send(body);
    await call('remove', {}).expect(409);
    await call('removed', { result: 'removed', files: [] }).expect(404);
    expect((await clip(context, 'theirs')).status).toBe('saved');
  });
});

describe('the setting', () => {
  it('asks once before a shorter time, with the number of clips', async () => {
    const context = await linked();
    await motion(context);
    await motion(context, NOW + HOUR);
    await incident(context, await motion(context, NOW + 2 * HOUR));
    await travel(context, SPRING);
    await motion(context);
    const settings = await get(context, '/settings').expect(200);
    expect(settings.text).toContain('<option value="forever" selected>Forever</option>');

    const asked = await post(context, '/api/settings/keep', { months: '3' }).expect(303);
    expect(asked.headers.location).toBe('/settings/keep?months=3');
    expect((await context.stores.users.findById(context.userId))!.keepMonths).toBeUndefined();

    const page = await get(context, '/settings/keep?months=3').expect(200);
    expect(page.text).toContain('Remove 2 older clips?');
    expect(page.text).toContain(
      'Clips older than 3 months go to the trash in Google Drive. Clips in an incident stay.',
    );
    await context.keep.runDue();
    expect(context.google.trashed()).toEqual([]); // looking is not choosing

    const done = await post(context, '/api/settings/keep', { months: '3', confirm: 'yes' });
    expect(done.headers.location).toBe('/settings?keep=1');
    expect((await get(context, '/settings?keep=1')).text).toContain('Clips are kept for 3 months.');
    // The choice does not wait for the next day.
    await context.keep.runDue();
    expect(context.google.trashed()).toHaveLength(2);
  });

  it('keeps clips longer without a question', async () => {
    const context = await linked();
    await choose(context, 3);
    for (const [months, stored] of [
      ['6', 6],
      ['12', 12],
      ['forever', undefined],
    ] as const) {
      const answer = await post(context, '/api/settings/keep', { months }).expect(303);
      expect(answer.headers.location).toBe('/settings?keep=1');
      expect((await context.stores.users.findById(context.userId))!.keepMonths).toBe(stored);
    }
    await get(context, '/settings/keep?months=forever').expect(303);
  });

  it('refuses other times, other sites and visitors', async () => {
    const context = await linked();
    for (const months of ['', '0', '1', '-3', '3.5', 'Forever']) {
      await post(context, '/api/settings/keep', { months, confirm: 'yes' }).expect(400);
    }
    await post(context, '/api/settings/keep', { months: '3', confirm: 'yes' })
      .set('Origin', 'https://elsewhere.test')
      .expect(403);
    await request(context.app)
      .post('/api/settings/keep')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ months: '3', confirm: 'yes' })
      .expect(403);
    await request(context.app).get('/settings/keep?months=3').expect(401);
    expect((await context.stores.users.findById(context.userId))!.keepMonths).toBeUndefined();
  });

  it('forgets everything about it when the account is deleted', async () => {
    const context = await linked();
    const old = await motion(context);
    await travel(context, SPRING);
    await choose(context, 3);
    await context.keep.claim(
      await clip(context, old),
      'drive',
      (await context.keep.rule(account.accountId))!,
    );
    await context.connections.removeCustomer(context.userId);
    await context.keep.runDue();
    expect(inDrive(context)).toBe(1);
  });
});
