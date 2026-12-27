/** What a customer hears when the PC or NAS that saves their clips no longer does. */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MARKER } from '../src/companion/folder.js';
import { SAVER_STATES } from '../src/companion/protocol.js';
import { run, type RunOptions, type Status } from '../src/companion/run.js';
import { type Protector, SettingsStore } from '../src/companion/settings.js';
import { STOPPED_AFTER_MS } from '../src/companion/status.js';
import { pair } from '../src/companion/sync.js';
import type { EmailMessage } from '../src/email/ses.js';
import { fakeMp4 } from './helpers/fakeRing.js';
import { link, ORIGIN, setup } from './helpers/setup.js';
import { deliver, ringPayload } from './helpers/webhooks.js';

/**
 * The customer's disk. `fault`: what Windows or the NAS answers when a file is written.
 * `where`: only for files with this in their path.
 */
const disk = vi.hoisted(() => ({
  full: false,
  fault: undefined as 'ENOSPC' | 'EACCES' | 'EROFS' | 'EIO' | 'ENAMETOOLONG' | undefined,
  where: '',
}));
const fails = vi.hoisted(() => (path: unknown) =>
  disk.fault !== undefined && String(path).endsWith('.part') && String(path).includes(disk.where));
const refusedBy = (code?: string) => Object.assign(new Error(`${code}: no`), { code });
const refused = () => refusedBy(disk.fault);

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  return {
    ...fs,
    createWriteStream: ((path: string) =>
      fails(path)
        ? new Writable({ write: (_chunk, _encoding, done) => done(refused()) })
        : fs.createWriteStream(path)) as typeof fs.createWriteStream,
  };
});
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  return {
    ...fs,
    statfs: (async (path: string) => {
      const found = await fs.statfs(path);
      return disk.full ? { ...found, blocks: 1000, bavail: 0, bsize: 4096 } : found;
    }) as typeof fs.statfs,
    writeFile: (async (...given: Parameters<typeof fs.writeFile>) => {
      if (fails(given[0])) throw refused();
      return fs.writeFile(...given);
    }) as typeof fs.writeFile,
    rm: (async (...given: Parameters<typeof fs.rm>) => {
      if (disk.fault === 'EIO' && fails(given[0])) throw refused(); // it cannot tidy up either
      return fs.rm(...given);
    }) as typeof fs.rm,
  };
});

const account = { accountId: 'ava1.ring.account.stopped', email: 'customer@example.com' };
/** Friday, 2:00 pm in Chicago. */
const NOW = Date.parse('2026-12-25T20:00:00Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const servers: Server[] = [];
const folders: string[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  Object.assign(disk, { full: false, fault: undefined, where: '' });
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

function tempFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), 'everkeep-stopped-'));
  folders.push(folder);
  return folder;
}

async function linked() {
  const sent: EmailMessage[] = [];
  const context = setup({
    companion: true,
    emailTransport: {
      async send(message) {
        sent.push(message);
        return { messageId: `m-${sent.length}` };
      },
    },
  });
  vi.setSystemTime(NOW - MINUTE); // linked before anything is recorded
  const response = await link(context, account);
  vi.setSystemTime(NOW);
  const cookie = response.headers['set-cookie']![0]!.split(';')[0]!;
  context.fake.setDevices(account.accountId, [
    { id: 'd1', name: 'Front Door' },
    { id: 'd2', name: 'Garage' },
  ]);
  context.fake.setSubscriptions(account.accountId, [
    { devices: ['d1', 'd2'], expiresAt: NOW + 90 * DAY },
  ]);

  const server = context.app.listen(0);
  servers.push(server);
  await new Promise((done) => server.once('listening', done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const page = async (path: string) =>
    (await request(context.app).get(path).set('Cookie', cookie).expect(200)).text;
  return {
    ...context,
    cookie,
    url,
    page,
    /** The emails that say saving has stopped. */
    async stopped() {
      await context.alerts.runDue();
      return sent.filter(({ subject }) => subject.includes('saving has stopped'));
    },
    /** The line of each computer on the page where they are connected. */
    async computers() {
      const text = await page('/ring/linked');
      return [
        ...text.matchAll(
          /<li><span class="tick( gap| muted)?" aria-hidden="true">.<\/span><div class="grow"><strong>([^<]+)<\/strong><div class="(sub|bad)">([^<]+)<\/div><\/div>\s*<form[^>]*action="\/api\/companion\/remove"/g,
        ),
      ].map(([, tick, name, look, label]) => `${name}:${tick ?? ''} ${look} ${label}`);
    },
  };
}

type Context = Awaited<ReturnType<typeof linked>>;

const approve = (context: Context, code: string) =>
  request(context.app)
    .post('/api/companion/approve')
    .set('Cookie', context.cookie)
    .set('Origin', ORIGIN)
    .type('form')
    .send({ accountId: account.accountId, timeZone: 'America/Chicago', code })
    .expect(200);

const pairAs = (context: Context, name: string) => {
  let code = '';
  return pair({
    server: context.url,
    name,
    show: (start) => (code = start.code),
    sleep: async () => {
      await approve(context, code);
    },
  });
};

/** What the program asks every 30 seconds. An older one leaves `state` out. */
const ask = (context: Context, token: string, state?: string) =>
  request(context.app)
    .get('/api/companion/jobs')
    .query({ can: 'remove', ...(state !== undefined && { state }) })
    .set('Authorization', `Bearer ${token}`)
    .expect(200);

let events = 0;
/** Someone walks past the camera. */
async function motion(context: Context, camera = 'd1') {
  const start = Date.now() - 30 * SECOND;
  const event = {
    id: `event-${(events += 1)}`,
    type: 'motion' as const,
    start,
    end: start + 25 * SECOND,
    preroll: 0,
  };
  context.fake.setEvents(camera, [event]);
  const body = ringPayload({
    accountId: account.accountId,
    type: 'motion_detected',
    attributes: { source: camera, timestamp: start + 5 * SECOND, sub_type: 'human' },
  });
  await deliver(context.app, body).expect(200);
  await context.queue.idle();
  await context.backup.runDue();
  const clips = await context.stores.clips.listByAccount(account.accountId);
  const clip = clips.find(
    ({ deviceId, eventTime }) => deviceId === camera && Math.abs(eventTime - start) < MINUTE,
  );
  expect(clip).toMatchObject({
    status: 'waiting',
    reason: 'waiting_for_pc',
  });
  return fakeMp4(`${camera}|${event.start}|${event.end - event.start}`);
}

describe('what Everkeep says about a PC or NAS', () => {
  it('shows that a computer works, with one line and the button to remove it', async () => {
    const context = await linked();
    const token = await pairAs(context, 'Home PC');
    await ask(context, token, 'ok');
    expect(await context.computers()).toEqual(['Home PC: sub Working']);
    expect(await context.page('/ring/linked')).toContain('Remove<span class="sr-only"> Home PC</span>');
    expect(await context.page('/settings')).toContain('<div class="sub">1 connected</div>');
    const clips = await context.page('/clips');
    expect(clips).toContain('is-live');
    expect(clips).toContain('PC or NAS</span>');
  });

  it('counts a long download as working, and one that breaks off as silence', async () => {
    const context = await linked();
    const token = await pairAs(context, 'Home PC');
    await ask(context, token, 'ok');
    later(34 * MINUTE);
    expect(await context.computers()).toEqual(['Home PC: sub Working']);
    later(2 * MINUTE);
    expect(await context.computers()).toEqual(['Home PC: muted sub Off']);
  });

  it('is calm about a computer that sleeps at night or is off for a weekend', async () => {
    const context = await linked();
    const token = await pairAs(context, 'Home PC');
    await ask(context, token, 'ok');
    await motion(context);
    for (let hour = 1; hour <= 10; hour += 1) {
      later(HOUR);
      expect(await context.stopped()).toEqual([]);
    }
    expect(await context.computers()).toEqual(['Home PC: muted sub Off']);
    const settings = await context.page('/settings');
    expect(settings).toContain('<div class="sub">Off</div>');
    expect(settings).toContain('<span class="chip">In plan</span>');
    expect(settings).not.toContain('>Saving</span>');
    // Saving goes on as soon as it wakes up. Nothing warns, and nothing says that clips are on
    // their way right now.
    const clips = await context.page('/clips');
    expect(clips).toContain('is-live');
    expect(clips.split('PC or NAS: Off')).toHaveLength(2);
    expect(clips).toContain('1 clip waiting.');
    expect(clips).toContain('data-state="idle"');
    expect(clips).not.toContain('Check your PC or NAS');
    expect(clips).not.toMatch(/<span>(Copying|Saving)<\/span>/);

    await ask(context, token, 'ok');
    expect(await context.computers()).toEqual(['Home PC: sub Working']);
    later(63 * HOUR); // Friday evening to Monday morning
    expect(await context.stopped()).toEqual([]);
    expect(await context.computers()).toEqual(['Home PC: muted sub Off']);
  });

  it('writes once when a computer is off for three days, and again only after it worked', async () => {
    const context = await linked();
    const token = await pairAs(context, 'Home <PC>');
    await ask(context, token, 'ok');
    later(MINUTE);
    await motion(context);
    later(STOPPED_AFTER_MS - 2 * MINUTE);
    expect(await context.stopped()).toEqual([]);
    later(2 * MINUTE);

    const [email, ...more] = await context.stopped();
    expect(more).toEqual([]);
    expect(email).toMatchObject({
      to: account.email,
      subject: 'Everkeep: Your PC or NAS is off, saving has stopped',
    });
    expect(email!.text).toContain('Home <PC> is off');
    expect(email!.html).toContain('Home &#60;PC&#62; is off');
    expect(email!.text).toContain(`Check PC or NAS: ${ORIGIN}/ring/linked`);
    expect(email!.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');

    expect(await context.computers()).toEqual(['Home &#60;PC&#62;: gap bad Off']);
    expect(await context.page('/settings')).toContain('<div class="bad">Off</div>');
    const clips = await context.page('/clips');
    expect(clips).toContain('PC or NAS: Off');
    expect(clips).toContain('Check your PC or NAS');
    expect(clips).not.toContain('is-live');

    // The Drive emails come again after 7 and 30 days. This one does not.
    for (let day = 0; day < 40; day += 1) {
      later(DAY);
      await context.backup.runDue();
      expect(await context.stopped()).toHaveLength(1);
    }

    await ask(context, token, 'ok');
    expect(await context.stopped()).toHaveLength(1);
    await motion(context);
    later(STOPPED_AFTER_MS + MINUTE);
    expect(await context.stopped()).toHaveLength(2);
  });

  it.each([
    ['folder_missing', 'Folder missing', 'Folder missing on Home PC'],
    ['disk_full', 'Disk full', 'Disk full on Home PC'],
    ['read_only', "Can't save to folder", "Home PC can't save to its folder"],
    ['drive_failing', "Can't save to drive", "Home PC can't save to its drive"],
  ])('shows %s at once, and writes when it lasts', async (state, label, headline) => {
    const context = await linked();
    const token = await pairAs(context, 'Home PC');
    await ask(context, token, 'ok');
    await motion(context);
    later(MINUTE);
    await ask(context, token, state);
    expect(await context.computers()).toEqual([`Home PC: gap bad ${label}`]);
    expect(await context.page('/settings')).toContain(`<div class="bad">${label}</div>`);
    expect(await context.page('/clips')).toContain(`PC or NAS: ${label.replace("'", '&#39;')}`);
    expect(await context.stopped()).toEqual([]);

    // It keeps asking, but that is not the same as saving.
    for (let day = 0; day < 3; day += 1) {
      later(DAY);
      await ask(context, token, state);
    }
    const [email, ...more] = await context.stopped();
    expect(more).toEqual([]);
    expect(email!.text).toContain(headline);
    expect(email!.text).toContain('before Ring deletes your clips.');

    // Switched off in the meantime: the same standstill, so no second email.
    later(2 * DAY);
    expect(await context.computers()).toEqual(['Home PC: gap bad Off']);
    expect(await context.stopped()).toHaveLength(1);

    await ask(context, token, 'ok');
    expect(await context.computers()).toEqual(['Home PC: sub Working']);
    expect(await context.page('/clips')).toContain('is-live');
    expect(await context.stopped()).toHaveLength(1);
  });

  it('treats a program that says nothing about its state as before', async () => {
    const context = await linked();
    const token = await pairAs(context, 'Old NAS');
    await motion(context);
    for (const state of [undefined, '', 'burning', 'C:\\Users\\customer\\Clips']) {
      const { body } = await ask(context, token, state);
      expect(body.jobs).toHaveLength(1);
      expect(await context.computers()).toEqual(['Old NAS: sub Working']);
    }
    const [computer] = await context.stores.companions.listByAccount(account.accountId);
    expect(computer!.state).toBe('ok'); // and nothing that it made up
    later(STOPPED_AFTER_MS);
    expect((await context.stopped()).map(({ subject }) => subject)).toEqual([
      'Everkeep: Your PC or NAS is off, saving has stopped',
    ]);
  });

  it('makes Google Drive a quiet choice while a computer saves, and the gold step when none does', async () => {
    const context = await linked();
    /** Gold or not, and before the cameras or after them. */
    const drive = async () => {
      const text = await context.page('/ring/linked');
      const [, look] = /action="\/api\/drive\/connect">[\s\S]*?<button class="btn ([^"]+)"/.exec(text)!;
      const place = text.indexOf('action="/api/drive/connect"') < text.indexOf('<h2>Cameras</h2>');
      expect(text.split('btn gold')).toHaveLength(look!.startsWith('gold') ? 2 : 1);
      expect(text.includes('class="panel todo"')).toBe(look!.startsWith('gold'));
      return `${look} ${place ? 'first' : 'later'}`;
    };
    expect(await drive()).toBe('gold first');
    const token = await pairAs(context, 'Home PC');
    await ask(context, token, 'ok');
    expect(await drive()).toBe('soft sm later');
    expect(await context.page('/ring/linked')).toContain('All set');
    later(10 * HOUR); // asleep, which is nothing to fix
    expect(await drive()).toBe('soft sm later');
    expect(await context.page('/ring/linked')).not.toContain('All set');
    await ask(context, token, 'drive_failing');
    expect(await drive()).toBe('gold first');
    await ask(context, token, 'ok');
    expect(await drive()).toBe('soft sm later');
    later(STOPPED_AFTER_MS);
    expect(await drive()).toBe('gold first');
  });

  it('says "Saving new clips" after paying only while something saves', async () => {
    const context = await linked();
    const token = await pairAs(context, 'Home PC');
    await ask(context, token, 'ok');
    /** What the page says about the plan. Clips are one click away each time. */
    const notice = async () => {
      const text = await context.page('/ring/linked?checked=1');
      expect(text).toContain('<span>Go to Clips</span>');
      return /<p class="notice" role="status">([^<]+)</.exec(text)![1];
    };
    expect(await notice()).toBe('Plan active. Saving new clips.');
    later(10 * HOUR); // off, and the only place
    expect(await notice()).toBe('Plan active.');
    await context.stores.drive.put({
      accountId: account.accountId, sealedTokens: 'sealed-drive', status: 'active', connectedAt: NOW,
    });
    expect(await notice()).toBe('Plan active. Saving new clips.'); // to Google Drive
  });

  it('reads computers from before this was written down', async () => {
    const context = await linked();
    const token = await pairAs(context, 'Old NAS');
    const [before] = await context.stores.companions.listByAccount(account.accountId);
    expect(before!.workingAt).toBeUndefined();
    expect(await context.computers()).toEqual(['Old NAS: sub Working']); // connected just now
    later(DAY);
    await ask(context, token, 'disk_full');
    const [after] = await context.stores.companions.listByAccount(account.accountId);
    expect(after!.workingAt).toBe(before!.pairedAt);
  });

  it('is quiet while another computer saves the clips', async () => {
    const context = await linked();
    await pairAs(context, 'Old PC');
    const nas = await pairAs(context, 'NAS');
    await motion(context);
    later(4 * DAY);
    await ask(context, nas, 'ok');
    expect((await context.computers()).sort()).toEqual(['NAS: sub Working', 'Old PC: gap bad Off']);
    expect(await context.page('/settings')).toContain('2 connected');
    expect(await context.stopped()).toEqual([]);

    later(4 * DAY);
    expect(await context.stopped()).toHaveLength(1);
    // Taking the last one of them away is no new standstill.
    const computers = await context.stores.companions.listByAccount(account.accountId);
    await context.stores.companions.delete(computers.find(({ name }) => name === 'NAS')!.id);
    expect(await context.stopped()).toHaveLength(1);
  });

  it('sends nothing without clips at risk', async () => {
    const context = await linked();
    const token = await pairAs(context, 'Home PC');
    await ask(context, token, 'ok');
    later(4 * DAY);
    expect(await context.stopped()).toEqual([]); // nothing was recorded

    await motion(context);
    later(2 * DAY);
    expect(await context.stopped()).toEqual([]); // at Ring for two more days at the least
    later(DAY);
    const [clip] = await context.stores.clips.listByAccount(account.accountId);
    await context.stores.clips.update({ ...clip!, status: 'saved', reason: undefined });
    expect(await context.stopped()).toEqual([]); // safe in Google Drive
    await context.stores.clips.update(clip!);
    expect(await context.stopped()).toHaveLength(1);
  });

  it.each([
    ['the plan has ended', async (context: Context) => {
      context.fake.setSubscriptions(account.accountId, []);
      await context.billing.reconcile(account.accountId);
    }],
    ['the computer was removed', async (context: Context) => {
      const [computer] = await context.stores.companions.listByAccount(account.accountId);
      await request(context.app)
        .post('/api/companion/remove')
        .set('Cookie', context.cookie)
        .set('Origin', ORIGIN)
        .type('form')
        .send({ companionId: computer!.id })
        .expect(303);
    }],
    ['the customer turned these emails off', async (context: Context) => {
      const { userId } = (await context.stores.connections.get(account.accountId))!;
      await context.stores.alerts.setPrefs(userId, { savingStopped: false }, Date.now());
    }],
  ])('sends no email about a computer when %s', async (_why, change) => {
    const context = await linked();
    await pairAs(context, 'Home PC');
    await motion(context);
    later(4 * DAY);
    await change(context);
    const about = (await context.stopped()).filter(({ text }) => text.includes('Home PC'));
    expect(about).toEqual([]);
  });
});

describe('what the program tells Everkeep', () => {
  const protector: Protector = {
    protect: async (token) => token,
    unprotect: async (stored) => stored,
  };

  /** Runs the program with `steps` in place of its waiting, and stops it after the last. */
  async function play(
    context: Context,
    place: { home: string; folder: string },
    steps: (() => unknown)[],
    options: Partial<RunOptions> = {},
  ) {
    const stop = new AbortController();
    const asked: string[] = [];
    const statuses: Status[] = [];
    const left = [...steps];
    await run({
      store: new SettingsStore(place.home, protector),
      server: context.url,
      folder: place.folder,
      name: 'Home NAS',
      signal: stop.signal,
      log: () => {},
      onCode: () => {},
      onStatus: (status) => statuses.push(status),
      fetch: (...given) => {
        const { pathname, search } = new URL(String(given[0]));
        if (pathname.endsWith('/jobs')) asked.push(search);
        return fetch(...given);
      },
      sleep: async () => {
        await left.shift()?.();
        if (left.length === 0) stop.abort();
      },
      ...options,
    });
    return { asked, statuses };
  }

  async function installed(context: Context) {
    const place = { home: tempFolder(), folder: tempFolder() };
    let code = '';
    await play(context, place, [() => approve(context, code), () => {}], {
      onCode: (start) => (code = start.code),
    });
    return place;
  }

  const say = (state: string) => `?can=remove&state=${state}`;
  const saved = (folder: string) =>
    readdirSync(folder, { recursive: true, withFileTypes: true }).filter(
      (entry) => entry.isFile() && entry.name !== MARKER,
    );

  it('says that all is well', async () => {
    const context = await linked();
    const place = await installed(context);
    await motion(context);
    const { asked } = await play(context, place, [() => {}, () => {}]);
    expect(asked).toEqual([say('ok'), say('ok')]);
    expect(saved(place.folder)).toHaveLength(1);
    expect(await context.computers()).toEqual(['Home NAS: sub Working']);
  });

  it('says that its folder is missing, also right after a start, and nothing more', async () => {
    const context = await linked();
    const place = await installed(context);
    const away = `${place.folder}-away`;
    folders.push(away);
    const seen: string[][] = [];
    const look = async () => seen.push(await context.computers());
    const { asked } = await play(context, place, [
      () => {
        renameSync(place.folder, away);
        mkdirSync(place.folder); // what an unmounted share leaves behind
      },
      look,
      async () => {
        await look();
        rmSync(place.folder, { recursive: true });
        renameSync(away, place.folder);
      },
      look,
    ]);
    // The whole question, so no path and no name of a file can hide in it.
    expect(asked).toEqual(['ok', 'folder_missing', 'folder_missing', 'ok'].map(say));
    const missing = ['Home NAS: gap bad Folder missing'];
    expect(seen).toEqual([missing, missing, ['Home NAS: sub Working']]);

    renameSync(place.folder, away);
    expect((await play(context, place, [() => {}])).asked).toEqual([say('folder_missing')]);
    expect(await context.computers()).toEqual(missing);
  });

  it('says that the disk is full, and saves the clip once there is room', async () => {
    const context = await linked();
    const place = await installed(context);
    await motion(context);
    disk.full = true;
    const { asked, statuses } = await play(context, place, [() => {}, () => (disk.full = false), () => {}]);
    expect(asked).toEqual(['disk_full', 'disk_full', 'ok'].map(say));
    expect(statuses[0]).toMatchObject({ phase: 'folder_full' });
    expect(saved(place.folder)).toHaveLength(1);
    expect(await context.computers()).toEqual(['Home NAS: sub Working']);
  });

  it.each([
    ['EACCES', 'read_only', "Can't save to folder"],
    ['EROFS', 'read_only', "Can't save to folder"],
    ['ENOSPC', 'disk_full', 'Disk full'],
  ] as const)('remembers over a restart that writing failed with %s', async (fault, state, label) => {
    const context = await linked();
    const place = await installed(context);
    const content = await motion(context);
    disk.fault = fault;
    // The folder is there and has room, so only a clip that cannot be written shows it.
    const first = await play(context, place, [() => {}, () => {}]);
    expect(first.asked).toEqual(['ok', state, state].map(say));
    expect(await context.computers()).toEqual([`Home NAS: gap bad ${label}`]);

    const second = await play(context, place, [() => {}, () => (disk.fault = undefined), () => {}, () => {}]);
    expect(second.asked).toEqual([state, state, state, 'ok'].map(say));
    const [clip] = saved(place.folder);
    expect(readFileSync(join(clip!.parentPath, clip!.name))).toEqual(content);
    expect(await context.computers()).toEqual(['Home NAS: sub Working']);
  });

  it('says that a failing drive cannot be written, until a write works again', async () => {
    const context = await linked();
    const place = await installed(context);
    const content = await motion(context);
    disk.fault = 'EIO';
    const first = await play(context, place, [() => {}, () => {}]);
    expect(await context.computers()).toEqual(["Home NAS: gap bad Can't save to drive"]);
    expect(first.asked).toEqual(['ok', 'drive_failing', 'drive_failing'].map(say));
    expect(first.statuses.at(-1)).toMatchObject({ phase: 'folder_failing' });
    expect(await context.page('/clips')).toContain('PC or NAS: Can&#39;t save to drive');

    const second = await play(context, place, [() => {}, () => (disk.fault = undefined), () => {}, () => {}]);
    expect(second.asked).toEqual(['drive_failing', 'drive_failing', 'drive_failing', 'ok'].map(say));
    const [clip] = saved(place.folder);
    expect(readFileSync(join(clip!.parentPath, clip!.name))).toEqual(content);
    expect(await context.computers()).toEqual(['Home NAS: sub Working']);
  });

  it('does not blame the drive for one clip that cannot be written', async () => {
    const context = await linked();
    const place = await installed(context);
    await motion(context, 'd1');
    // The only clip there is, and the drive takes everything else.
    Object.assign(disk, { fault: 'EIO', where: 'Front Door' });
    const alone = await play(context, place, [() => {}, () => {}]);
    expect(alone.asked).toEqual([say('ok'), say('ok')]);
    expect(saved(place.folder)).toEqual([]);

    // Two of them do not keep the clip of another camera from being saved.
    later(5 * MINUTE);
    await motion(context, 'd1');
    await motion(context, 'd2');
    disk.fault = 'ENAMETOOLONG';
    const { asked, statuses } = await play(context, place, [() => {}]);
    expect(asked).toEqual([say('ok')]);
    expect(statuses.at(-1)).toMatchObject({ phase: 'saving', saved: 1 });
    expect(saved(place.folder).map(({ parentPath }) => parentPath.includes('Garage'))).toEqual([true]);
    expect(await context.computers()).toEqual(['Home NAS: sub Working']);
  });

  it('knows a drive that takes a small file but no clip', async () => {
    const context = await linked();
    const place = await installed(context);
    await motion(context, 'd1');
    await motion(context, 'd2');
    Object.assign(disk, { fault: 'EIO', where: `${new Date(NOW).getUTCFullYear()}-` }); // the date folders
    const { asked } = await play(context, place, [() => {}, () => {}, () => (disk.fault = undefined), () => {}, () => {}]);
    expect(asked).toEqual([say('ok'), ...Array(4).fill(say('drive_failing')), say('ok')]);
    expect(saved(place.folder)).toHaveLength(2);
    expect(await context.computers()).toEqual(['Home NAS: sub Working']);
  });

  it.each([
    ['never starts', () => Promise.reject(new TypeError('fetch failed', { cause: refusedBy('ECONNREFUSED') }))],
    ['breaks off', () => {
      const body = new ReadableStream<Uint8Array>({
        start: (stream) => stream.enqueue(new Uint8Array(1000)),
        pull: (stream) => stream.error(refusedBy('EIO')), // whatever it calls itself
      });
      return Promise.resolve(new Response(body));
    }],
    ['is cut short', () =>
      Promise.resolve(new Response(new Uint8Array(1000), { headers: { 'content-length': '2000' } }))],
  ])('does not blame the drive for a download that %s', async (_how, broken) => {
    const context = await linked();
    const place = await installed(context);
    await motion(context, 'd1');
    await motion(context, 'd2');
    let down = true;
    const asked: string[] = [];
    const { statuses } = await play(context, place, [() => {}, () => (down = false), () => {}], {
      fetch: (...given) => {
        const { pathname, search } = new URL(String(given[0]));
        if (pathname.endsWith('/jobs')) asked.push(search);
        return down && pathname.includes('/parts/') ? broken() : fetch(...given);
      },
    });
    expect(asked).toEqual([say('ok'), say('ok'), say('ok')]);
    expect(statuses.map(({ phase }) => phase)).not.toContain('folder_failing');
    expect(saved(place.folder)).toHaveLength(2);
    expect(await context.computers()).toEqual(['Home NAS: sub Working']);
  });

  it('starts on a drive that cannot tidy up, and says what is wrong with it', async () => {
    const context = await linked();
    const place = await installed(context);
    await motion(context);
    writeFileSync(join(place.folder, '.0123456789ab.part'), 'left by a power cut');
    disk.fault = 'EIO';
    const { asked } = await play(context, place, [() => {}, () => {}]);
    expect(asked).toEqual(['ok', 'drive_failing', 'drive_failing'].map(say));
  });

  it('tries the folder again when there is no clip left to save', async () => {
    const context = await linked();
    const place = await installed(context);
    await motion(context);
    disk.fault = 'EACCES';
    await play(context, place, [() => {}]);
    context.fake.setSubscriptions(account.accountId, []); // no plan, so no clips to save
    await context.billing.reconcile(account.accountId);

    const { asked } = await play(context, place, [() => {}, () => (disk.fault = undefined), () => {}, () => {}]);
    expect(asked).toEqual(['read_only', 'read_only', 'read_only', 'ok'].map(say));
    expect(saved(place.folder)).toEqual([]); // the file for trying is gone again
  });

  it('stops when the customer removed it while its folder was missing', async () => {
    const context = await linked();
    const place = await installed(context);
    const { statuses } = await play(context, place, [
      async () => {
        rmSync(join(place.folder, MARKER));
        const [computer] = await context.stores.companions.listByAccount(account.accountId);
        await context.stores.companions.delete(computer!.id);
      },
      () => {},
    ]);
    expect(statuses.at(-1)).toMatchObject({ phase: 'removed' });
  });

  it('knows no other words', () => {
    expect(SAVER_STATES).toEqual(['ok', 'folder_missing', 'disk_full', 'read_only', 'drive_failing']);
  });
});
