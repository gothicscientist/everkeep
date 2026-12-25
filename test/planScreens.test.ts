/**
 * Every page that speaks about the plan, in every mix of plan, Google Drive and encryption, with
 * one Ring account and with two. What holds for one account must never be said about another.
 */
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { link, ORIGIN, setup } from './helpers/setup.js';

const NOW = Date.parse('2026-12-25T20:00:00Z');
const DAY = 24 * 60 * 60_000;
const EMAIL = 'alice@example.com';
const PAGES = ['/ring/linked', '/clips', '/settings', '/onboarding'] as const;
const CHECKED = ['/ring/linked?checked=1', '/settings?checked=1'] as const;
const DO_NOT_PAY = 'If you already paid, do not pay again.';
const PAY = /\$2\.99|Start your plan|Restart your plan|How to (re)?start|Ring Appstore/;

type Plan = 'active' | 'unknown' | 'none' | 'ended';
interface House {
  plan: Plan;
  drive: boolean;
  encrypted: boolean;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const NAMES = [['Front Door', 'Garage'], ['Barn', 'Gate']];
const idOf = (index: number) => `ava1.ring.account.${index + 1}`;

async function open(houses: House[], names = NAMES) {
  const context = setup();
  let cookie = '';
  for (const [index, house] of houses.entries()) {
    const accountId = idOf(index);
    const res = await link(context, { accountId, email: EMAIL }, `code-${index}`);
    cookie ||= res.headers['set-cookie']![0]!.split(';')[0]!;
    context.fake.setDevices(
      accountId,
      names[index]!.map((name, n) => ({ id: `c${index}${n}`, name, encrypted: house.encrypted })),
    );
    const paidUntil = { active: NOW + 30 * DAY, ended: NOW + 2 * DAY }[house.plan as string];
    context.fake.setSubscriptions(
      accountId,
      paidUntil ? [{ devices: [`c${index}0`, `c${index}1`], expiresAt: paidUntil }] : [],
    );
    if (!house.drive) continue;
    const post = await request(context.app).post('/api/drive/connect').set('Cookie', cookie)
      .set('Origin', ORIGIN).type('form').send({ accountId, timeZone: 'America/New_York' }).expect(303);
    context.google.addCode(`google-${index}`);
    await request(context.app).get('/api/drive/callback').set('Cookie', cookie).query({
      state: new URL(post.headers.location!).searchParams.get('state')!,
      code: `google-${index}`,
    }).expect(303);
  }
  await context.maintain();
  if (houses.some(({ plan }) => plan === 'ended')) {
    vi.setSystemTime(NOW + 3 * DAY);
    for (const [index, { plan }] of houses.entries()) {
      if (plan === 'ended') context.fake.setSubscriptions(idOf(index), []);
    }
    await context.maintain();
  }
  for (const [index, { plan }] of houses.entries()) {
    if (plan !== 'unknown') continue;
    context.fake.silencePlan(idOf(index));
    await context.coverage.list(idOf(index)).catch(() => undefined);
  }
  const read = async (path: string) =>
    (await request(context.app).get(path).set('Cookie', cookie).expect(200)).text;
  return { ...context, read };
}

const count = (text: string, part: string | RegExp) => text.split(part).length - 1;
/** What a customer sees without opening anything. */
const shown = (text: string) => text.replace(/<details>.*?<\/details>/gs, '');

const STATES: House[] = (['active', 'unknown', 'none', 'ended'] as const).flatMap((plan) =>
  [true, false].flatMap((drive) => [true, false].map((encrypted) => ({ plan, drive, encrypted }))),
);
const said = ({ plan, drive, encrypted }: House) =>
  `${plan}${drive ? ', Drive' : ''}${encrypted ? ', encrypted' : ''}`;

/** What must be true on every page, whatever the mix. */
async function check(houses: House[]) {
  const { read } = await open(houses);
  const some = (test: (house: House) => boolean) => houses.some(test);
  const every = (test: (house: House) => boolean) => houses.every(test);
  const unknown = some(({ plan }) => plan === 'unknown');
  const lacksPlan = ({ plan }: House) => plan === 'none' || plan === 'ended';
  const saves = ({ plan, drive, encrypted }: House) => plan === 'active' && drive && !encrypted;
  const texts: Record<string, string> = {};
  for (const path of [...PAGES, ...CHECKED]) {
    const text = await read(path);
    texts[path] = text;
    const where = `${path}: ${houses.map(said).join(' + ')}`;
    expect(count(text, 'btn gold'), `${where}: one next thing`).toBeLessThanOrEqual(1);
    // A plan is one of the things that saving takes, so it alone promises nothing.
    expect(text, where).not.toMatch(/once Ring confirms|as soon as Ring confirms/);
    if (!every(saves)) expect(text, where).not.toContain('are saved from now on');
    if (unknown) {
      expect(text, where).toContain(DO_NOT_PAY);
      expect(text, where).toContain('Check again');
      expect(text, where).toContain('Ring did not answer');
    } else {
      expect(text, where).not.toContain(DO_NOT_PAY);
      expect(text, where).not.toContain('Ring did not answer');
    }
    // Only someone who is known to have no plan, and who could use one, is told how to pay.
    if (!some((house) => lacksPlan(house) && !house.encrypted) && !path.startsWith('/settings')) {
      expect(shown(text), where).not.toMatch(PAY);
    }
    if (every(({ plan, encrypted }) => encrypted && plan !== 'active')) {
      expect(text, where).not.toMatch(PAY);
    }
    if (every(({ encrypted }) => encrypted)) {
      if (!unknown) expect(text, where).toContain('No camera to save');
      else expect(text, where).toMatch(/Everkeep cannot save (encrypted|these) cameras/);
      expect(text, where).not.toContain('Press your doorbell');
    }
  }
  expect(texts['/clips']!.includes('Saving new clips')).toBe(some(saves));
  // In Settings each camera has the plan of its own Ring account.
  for (const [index, { plan, drive, encrypted }] of houses.entries()) {
    for (const name of NAMES[index]!) {
      const row = new RegExp(`<strong>${name}</strong><div class="sub">([^<]*)`).exec(texts['/settings']!)![1]!;
      expect(row, `${name}: ${houses.map(said).join(' + ')}`).toMatch(
        encrypted
          ? /^Not saving · Video encryption is on/
          : {
              active: drive ? /^Saving · In your plan/ : /^Not saving · Google Drive is not connected/,
              unknown: /^Plan not confirmed/,
              none: /^Not saving · Not in your plan/,
              ended: /^Not saving · Not in your plan/,
            }[plan],
      );
    }
    if (houses.length > 1) {
      const label = `Ring account with ${NAMES[index]!.join(' and ')}`;
      expect(texts['/settings']).toContain(`<strong>${label}</strong>`);
      expect(texts['/ring/linked']).toContain(label);
    }
  }
  // Setup counts a step only when it is done for every Ring account that needs it.
  const paying = houses.filter(({ plan }) => plan === 'active');
  const placed = (paying.length > 0 ? paying : houses).every(({ drive }) => drive);
  const done = 1 + (paying.length > 0 && !unknown ? 1 : 0) + (placed ? 1 : 0);
  expect(texts['/onboarding'], houses.map(said).join(' + ')).toContain(`aria-label="${done} of 4 steps done"`);
}

describe('every plan page, in every mix', () => {
  it.each(STATES.map((state) => [said(state), state] as const))('one Ring account: %s', async (_, state) => {
    await check([state]);
  });

  it.each(STATES.map((state, index) => [said(state), state, STATES.slice(index)] as const))(
    'two Ring accounts: %s, next to every other',
    async (_, state, others) => {
      for (const other of others) {
        vi.setSystemTime(NOW);
        await check([state, other]);
      }
    },
    30_000,
  );
});

describe('plans of two Ring accounts', () => {
  const paid: House = { plan: 'active', drive: true, encrypted: false };
  const silent: House = { plan: 'unknown', drive: false, encrypted: false };

  it('keeps an account that just paid unconfirmed next to one with an active plan', async () => {
    const context = await open([paid, silent]);
    const second = 'Ring account with Barn and Gate';
    const settings = await context.read('/settings');
    expect(settings).toMatch(/Ring account with Front Door and Garage<\/strong><p><span class="chip">Active<\/span> <strong>Paid through Jan 24, 2027/);
    expect(settings).toContain(`${second}</strong><p><span class="chip warn">Plan not confirmed</span>`);
    expect(settings).toMatch(/btn gold" href="\/settings\?checked=1"><span>Check again/);
    expect(settings).not.toContain('Not in your plan');
    // Clips are saved for one account. That does not hide the other one.
    const clips = await context.read('/clips');
    expect(clips).toContain('Saving new clips');
    expect(clips).toContain(`<strong>Plan not confirmed: ${second}</strong><p>Ring did not answer. ${DO_NOT_PAY}</p>`);
    expect(clips).not.toContain('not backed up yet');
    const setupPage = await context.read('/onboarding');
    expect(setupPage).toContain(`For the ${second}. Ring did not answer, so your plan is not confirmed.`);
    expect(setupPage).toContain('href="/settings?checked=1"><span>Check again');

    // Ring answers: the plan was paid after all.
    context.fake.silencePlan(idOf(1), false);
    context.fake.setSubscriptions(idOf(1), [{ devices: ['c10', 'c11'], expiresAt: NOW + 31 * DAY }]);
    const after = await context.read('/settings?checked=1');
    expect(after).toContain('Your plans are active.');
    expect(after).toContain('4 cameras in your plans.');
    expect(after).not.toContain(DO_NOT_PAY);
    expect(await context.read('/clips')).not.toContain('Plan not confirmed');
  });

  it('does not call a plan in one account and Google Drive in another "saving"', async () => {
    const { read } = await open([{ ...paid, drive: false }, { ...paid, plan: 'none' }]);
    const clips = await read('/clips');
    expect(clips).not.toContain('is-live');
    expect(clips).toContain('Connect Google Drive');
    expect(JSON.parse(await read('/api/status'))).toMatchObject({ live: false });
  });

  it('tells apart two accounts whose cameras have the same names', async () => {
    const same = [['Front Door', 'Garage'], ['Front Door', 'Garage']];
    const { read } = await open([silent, { ...silent, plan: 'none' }], same);
    for (const path of ['/ring/linked', '/settings'] as const) {
      const text = await read(path);
      for (const number of [1, 2]) {
        expect(text, path).toContain(`Ring account with Front Door and Garage (number ${number}, linked Dec 25, 2026`);
      }
    }
    expect(await read('/clips')).toContain('For the Ring account with Front Door and Garage (number 1,');
    expect(await read('/onboarding')).toContain('For the Ring account with Front Door and Garage (number 1,');
  });
});

describe('something else broke, next to a second Ring account', () => {
  const paid: House = { plan: 'active', drive: true, encrypted: false };
  const first = 'Ring account with Front Door and Garage';
  const second = 'Ring account with Barn and Gate';
  type Broken = 'Drive full' | 'Drive signed out' | 'Ring signed out';
  const DRIVE = {
    'Drive full': {
      status: 'Google Drive is full',
      detail: '1 clip is waiting. Free up space today. Everkeep tries again every hour.',
      href: 'https://one.google.com/storage',
      clips: 'See what fills it',
      setup: 'It is full. Free up space today to save waiting clips.',
      setupLink: 'See what fills it',
    },
    'Drive signed out': {
      status: 'Google Drive signed out',
      detail: '1 clip is waiting. Reconnect today to keep saving.',
      href: '/ring/linked',
      clips: 'Reconnect Drive',
      setup: 'Google signed Everkeep out.',
      setupLink: 'Reconnect',
    },
  } as const;

  /** Breaks one account, while one of its clips waits. */
  async function breaks({ stores }: Awaited<ReturnType<typeof open>>, broken: Broken, index = 0) {
    const accountId = idOf(index);
    await stores.clips.add({
      id: `waiting-${index}`,
      accountId,
      deviceId: `c${index}0`,
      kind: 'motion',
      // A clip from before the link is never stored.
      eventTime: Date.now() + 1000,
      createdAt: Date.now(),
      status: 'waiting',
      attempts: 0,
      ...(broken === 'Drive full' ? { reason: 'storage_full' as const } : {}),
    });
    if (broken === 'Drive signed out') {
      await stores.drive.put({ ...(await stores.drive.get(accountId))!, status: 'needs_reconnect' });
    }
    if (broken === 'Ring signed out') {
      const connection = (await stores.connections.get(accountId))!;
      await stores.connections.replace(
        { ...connection, status: 'needs_relink', version: connection.version + 1 },
        connection.version,
      );
    }
  }
  const others = (['active', 'unknown', 'none', 'ended'] as const).flatMap((plan) =>
    [true, false].map((drive) => ({ plan, drive, encrypted: false })),
  );
  const mixes = (['Drive full', 'Drive signed out'] as const).flatMap((broken) =>
    others.map((other) => [broken, said(other), other] as const),
  );

  it.each(mixes)('%s, next to: %s', async (broken, _, other) => {
    const now = DRIVE[broken];
    const context = await open([paid, other]);
    await breaks(context, broken);
    const works = other.plan === 'active' && other.drive;
    const link = (label: string) => `href="${now.href}"><span>${label}</span>`;

    const clips = await context.read('/clips');
    expect(count(clips, 'btn gold')).toBeLessThanOrEqual(1);
    if (works) {
      expect(clips).toContain('Saving new clips');
      expect(clips).toContain(
        `<strong>${now.status}: ${first}</strong><p>${now.detail}</p><p><a href="${now.href}">${now.clips}</a></p>`,
      );
    } else {
      // Clips are given up after a day, so this leads.
      expect(clips).toContain(`<span>${now.status}</span>`);
      expect(clips).toContain(`For the ${first}. ${now.detail}`);
      expect(clips).toContain(`btn gold" ${link(now.clips)}`);
      expect(clips).not.toContain('is-live');
    }
    // The other one keeps its own next step.
    const notice = `<strong>Plan not confirmed: ${second}</strong><p>Ring did not answer. ${DO_NOT_PAY}</p><p><a href="/ring/linked?checked=1">Check again</a></p>`;
    if (other.plan === 'unknown') expect(clips).toContain(notice);
    else expect(clips).not.toContain('Check again');

    const page = await context.read('/onboarding');
    expect(count(page, 'btn gold')).toBeLessThanOrEqual(1);
    expect(page).toContain(`<div class="sub">For the ${first}. ${now.setup}</div>`);
    if (other.plan === 'unknown') {
      expect(page).toContain('btn gold sm" href="/settings?checked=1"><span>Check again');
      expect(page).toContain(`<p><a href="${now.href}">${now.setupLink}</a></p>`);
    } else {
      expect(page).toContain(`btn gold sm" ${link(now.setupLink)}`);
    }
  });

  it('shows both when Google Drive is full for one and signed out for the other', async () => {
    const context = await open([paid, paid]);
    await breaks(context, 'Drive full');
    await breaks(context, 'Drive signed out', 1);
    const clips = await context.read('/clips');
    expect(clips).toContain(`For the ${first}. ${DRIVE['Drive full'].detail}`);
    expect(clips).toContain(`<strong>Google Drive signed out: ${second}</strong>`);
    expect(count(clips, 'btn gold')).toBe(1);
  });

  it.each(others.map((other) => [said(other), other] as const))('Ring signed out, next to: %s', async (_, other) => {
    const context = await open([paid, other]);
    await breaks(context, 'Ring signed out');
    const clips = await context.read('/clips');
    expect(clips).toContain('<span>Ring is signed out</span>');
    expect(clips).toContain(`For the ${first}. 1 clip is waiting. Open Everkeep from the Ring app`);
    expect(count(clips, 'btn gold')).toBe(0);
    // Ring signed out has no button here, so it must not hide the one that can be used.
    if (other.plan === 'unknown') {
      expect(clips).toContain(`<strong>Plan not confirmed: ${second}</strong>`);
      expect(clips).toContain('href="/ring/linked?checked=1">Check again');
    }
    if (other.plan === 'active' && !other.drive) {
      expect(clips).toContain(`<strong>Not saving yet: ${second}</strong>`);
      expect(clips).toContain('href="/ring/linked">Connect Google Drive');
    }
    const page = await context.read('/onboarding');
    expect(page).toContain('Open Everkeep from the Ring app.');
    if (!other.drive) {
      expect(page).toContain(`For the ${second}. Clips go to a folder called Everkeep.`);
    }
  });

  it('says which cameras are encrypted when another account has one that is not', async () => {
    const { read } = await open([{ ...paid, encrypted: true }, { ...paid, plan: 'none' }]);
    const page = await read('/onboarding');
    expect(page).toContain(`For the ${first}. Everkeep cannot save these cameras while video encryption is on.`);
    expect(page).not.toContain('any of your cameras');
  });
});

describe('no camera to save', () => {
  it.each([true, false])('leads Setup before the plan and Google Drive (connected: %s)', async (drive) => {
    for (const plan of ['active', 'none', 'ended'] as const) {
      vi.setSystemTime(NOW);
      const { read } = await open([{ plan, drive, encrypted: true }]);
      const text = await read('/onboarding');
      expect(text, plan).toContain('<h2>No camera to save</h2>');
      expect(text, plan).toContain('Everkeep cannot save any of your cameras while video encryption is on.');
      expect(text.indexOf('No camera to save'), plan).toBeLessThan(text.indexOf('Plan active'));
      expect(text, plan).toMatch(/btn gold" href="\/ring\/linked"><span>Review cameras/);
      expect(text, plan).not.toMatch(/steps? left/);
    }
  });
});
