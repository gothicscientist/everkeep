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
