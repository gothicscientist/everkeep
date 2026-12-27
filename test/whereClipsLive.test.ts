/** "Where should we keep your clips?", with Everkeep cloud as one of the places. */
import { Window } from 'happy-dom';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClipRecord } from '../src/store/types.js';
import type { CloudStatus } from '../src/ui/cloud.js';
import { createFakeCloud } from './helpers/fakeCloud.js';
import { link, ORIGIN, setup } from './helpers/setup.js';

const ava = { accountId: 'ava1.ring.account.ava', email: 'ava@example.com' };
const ben = { accountId: 'ava1.ring.account.ben', email: 'ben@example.com' };
const NOW = Date.parse('2026-12-10T20:00:00Z');
const DAY = 24 * 60 * 60_000;
const ZONE = 'America/New_York';
const QUESTION = 'Where should we keep your clips?';
/** Every signed-in page that can name a place for clips. */
const PAGES = ['/ring/linked', '/clips', '/settings', '/onboarding', '/help'];

const HIGH = { chosen: true, hasClips: true, month: 'high', monthBytes: 32.9e9 } as const;
const USED = { chosen: true, hasClips: true, month: 'used', monthBytes: 40.1e9 } as const;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

interface Options {
  on?: boolean;
  companion?: boolean;
  plan?: boolean;
  ends?: number;
}

async function home({ on = true, companion = true, plan = true, ends = NOW + 20 * DAY }: Options = {}) {
  const stand = createFakeCloud();
  const context = setup({ companion, ...(on && { cloud: stand.cloud }) });

  async function customer(account: typeof ava, code: string) {
    context.fake.setDevices(account.accountId, [{ id: `${code}-door`, name: 'Front Door' }]);
    if (plan) {
      context.fake.setSubscriptions(account.accountId, [{ devices: [`${code}-door`], expiresAt: ends }]);
    }
    const linked = await link(context, account, code);
    const cookie = linked.headers['set-cookie']![0]!.split(';')[0]!;
    await context.maintain();
    const page = async (path: string) => {
      const { text } = await request(context.app).get(path).set('Cookie', cookie).expect(200);
      const window = new Window();
      window.document.write(text);
      return { text, document: window.document };
    };
    return {
      cookie,
      page,
      /** What someone reads there, on one line. */
      words: async (path: string) => {
        const { document } = await page(path);
        for (const el of document.querySelectorAll('script, style')) el.remove();
        return document.body.textContent.replace(/\s+/g, ' ');
      },
      post: (path: string, body: Record<string, string>, origin = ORIGIN) =>
        request(context.app).post(path).set('Cookie', cookie).set('Origin', origin).type('form').send(body),
      choose: { accountId: account.accountId, timeZone: ZONE },
    };
  }

  const clip = async (id: string, more: Partial<ClipRecord> = {}) => {
    vi.setSystemTime(Date.now() + 60_000); // it happened after Ring was linked
    const record: ClipRecord = {
      id,
      accountId: ava.accountId,
      deviceId: 'ava-door',
      deviceName: 'Front Door',
      kind: 'motion',
      eventTime: Date.now(),
      createdAt: Date.now(),
      status: 'saved',
      attempts: 1,
      ...more,
    };
    await context.stores.clips.add(record);
    const stored = (await context.stores.clips.get(id))!;
    expect(stored.id).toBe(id);
    return stored;
  };
  /** The storage writes this reason once it exists. */
  const leftOut = (id: string, more: Partial<ClipRecord> = {}) =>
    clip(id, { status: 'not_saved', reason: 'month_used' as ClipRecord['reason'], ...more });
  const computer = (accountId = ava.accountId) =>
    context.stores.companions.add({
      id: `pc-${accountId}`, accountId, name: 'Home PC', tokenHash: `x-${accountId}`, pairedAt: Date.now(),
    });
  return { ...context, stand, clip, leftOut, computer, customer, me: await customer(ava, 'ava') };
}

const panelOf = (document: Window['document'], title: string) =>
  [...document.querySelectorAll('.panel')].find((panel) => panel.querySelector('h2')?.textContent === title);

describe('with the switch off', () => {
  it('names Everkeep cloud nowhere and has no routes for it', async () => {
    const { me, computer } = await home({ on: false });
    const check = async () => {
      for (const path of PAGES) {
        expect((await me.page(path)).text, path).not.toMatch(/everkeep cloud|\/cloud|where should we keep/i);
      }
    };
    await check();
    await computer();
    await check();
    for (const verb of ['start', 'stop', 'save']) {
      await me.post(`/api/cloud/${verb}`, { ...me.choose, clipId: 'any' }).expect(403);
    }
  });
});

describe('right after paying', () => {
  it('asks one question with three equal choices, and one of them ready', async () => {
    const { me, stand } = await home();
    const { document } = await me.page('/ring/linked');
    const panel = panelOf(document, QUESTION)!;
    expect(document.querySelector('.panel')).toBe(panel); // it comes first
    expect([...panel.querySelectorAll('.places > li strong')].map((el) => el.textContent)).toEqual([
      'Everkeep cloud', 'Your Google Drive', 'Your computer or NAS',
    ]);
    // Each says in one short line what it takes.
    for (const line of panel.querySelectorAll('.places .grow > .sub')) {
      expect(line.textContent.split(' ').length, line.textContent).toBeLessThanOrEqual(11);
    }
    // One gold button on the page, on the easy choice.
    expect([...document.querySelectorAll('.btn.gold')].map((el) => el.textContent)).toEqual(['Choose Everkeep cloud']);
    // Nothing is chosen, ticked or said to be the best one.
    expect(panel.querySelectorAll('input:not([type=hidden]):not([name=code]), [checked], [selected]')).toHaveLength(0);
    expect(panel.textContent).not.toMatch(/recommended|best|default/i);
    expect(stand.calls).toEqual([]);
  });

  it('can be used by keyboard and read aloud', async () => {
    const { me } = await home();
    const { document } = await me.page('/ring/linked');
    const panel = panelOf(document, QUESTION)!;
    const controls = [...panel.querySelectorAll('.places > li > form > button, .places > li > details > summary')];
    // Real buttons in reading order. Each says which place it chooses.
    expect(controls.map((el) => el.textContent.replace(/\s+/g, ' ').trim())).toEqual([
      'Choose Everkeep cloud',
      'Choose Your Google Drive',
      expect.stringMatching(/^Your computer or NAS.*Choose$/),
    ]);
    expect(panel.querySelector('[tabindex], [onclick]')).toBeNull();
    expect(document.querySelectorAll('[id]').length).toBe(new Set([...document.querySelectorAll('[id]')].map(({ id }) => id)).size);
  });

  it('leaves out the computer while that program is switched off', async () => {
    const { me } = await home({ companion: false });
    const { document } = await me.page('/ring/linked');
    expect(panelOf(document, QUESTION)!.querySelectorAll('.places > li')).toHaveLength(2);
  });

  it('asks nothing before there is a plan', async () => {
    const { me } = await home({ plan: false });
    const { text } = await me.page('/ring/linked');
    expect(text).toContain('Then choose where your clips go');
    expect(text).not.toContain('/api/cloud/start');
  });

  it('asks on Clips and in the setup list too', async () => {
    const { me } = await home();
    const clips = await me.page('/clips');
    expect(clips.document.querySelector('.vault')!.textContent).toContain(QUESTION);
    expect(clips.document.querySelector('.vault a.btn')!.getAttribute('href')).toBe('/ring/linked');
    expect(await me.words('/onboarding')).toContain('Place for clips');
  });

  it('opens none of the pages with a word that is not true', async () => {
    const { me, stand, clip } = await home();
    const states: Partial<CloudStatus>[] = [{}, { chosen: true }, HIGH, USED, { downloadUntil: NOW + 30 * DAY, hasClips: true, chosen: true }];
    await clip('one');
    for (const state of states) {
      stand.set(ava.accountId, state);
      for (const path of PAGES) {
        // The choice of "Keep clips" is sent as value="forever". Nobody reads that.
        expect(await me.words(path), `${path} ${JSON.stringify(state)}`)
          .not.toMatch(/\bforever\b|never touches|end-to-end encrypted cloud|only Everkeep cloud|nearly full/i);
      }
    }
  });
});

describe('one tap', () => {
  it('starts Everkeep cloud for that Ring account and shows Clips', async () => {
    const { me, stand, stores } = await home();
    await me.post('/api/cloud/start', me.choose).expect(303).expect('Location', '/clips');
    expect(stand.calls).toEqual([`start ${ava.accountId}`]);
    expect((await stores.users.findByEmail(ava.email))!.timeZone).toBe(ZONE);
    const clips = await me.words('/clips');
    expect(clips).toContain('Everkeep cloud');
    expect(clips).not.toContain(QUESTION);
    const settings = await me.words('/settings');
    expect(settings).toContain('0 of 40 GB this month');
    expect(settings).toContain('As long as your plan');
  });

  it('never starts it by itself: not by looking around, and not by choosing another place', async () => {
    const { me, stand, computer, maintain, backup } = await home();
    for (const path of PAGES) await me.page(path);
    await me.post('/api/drive/connect', me.choose).expect(303);
    await computer();
    for (const path of PAGES) await me.page(path);
    await maintain();
    await backup.runDue();
    expect(stand.calls).toEqual([]);
  });

  it('is refused from another site, signed out, for another customer, or with parts missing', async () => {
    const { me, stand, customer, app } = await home();
    const other = await customer(ben, 'ben');
    for (const path of ['/api/cloud/start', '/api/cloud/stop']) {
      await me.post(path, me.choose, 'https://evil.test').expect(403);
      await request(app).post(path).set('Origin', ORIGIN).type('form').send(me.choose).expect(403);
      await other.post(path, me.choose).expect(400);
      await me.post(path, { timeZone: ZONE }).expect(400);
    }
    await me.post('/api/cloud/start', { ...me.choose, timeZone: 'Moon/Base' }).expect(400);
    expect(stand.calls).toEqual([]);
  });
});

describe('changing it later', () => {
  it('offers the places that are left, and no gold button', async () => {
    const { me } = await home();
    await me.post('/api/cloud/start', me.choose);
    const { document } = await me.page('/ring/linked');
    expect(panelOf(document, QUESTION)).toBeUndefined();
    const more = panelOf(document, 'Add another place')!;
    expect([...more.querySelectorAll('.places > li strong')].map((el) => el.textContent)).toEqual([
      'Your Google Drive', 'Your computer or NAS',
    ]);
    expect(document.querySelector('.btn.gold')).toBeNull();
  });

  it('offers Everkeep cloud to someone who saves to a computer', async () => {
    const { me, computer } = await home();
    await computer();
    const { document } = await me.page('/ring/linked');
    expect(panelOf(document, QUESTION)).toBeUndefined();
    expect(panelOf(document, 'Add another place')!.textContent).toContain('Everkeep cloud');
  });

  it('stops after two taps, says what stays, and asks again', async () => {
    const { me, stand } = await home();
    await me.post('/api/cloud/start', me.choose);
    const panel = panelOf((await me.page('/ring/linked')).document, 'Everkeep cloud')!;
    const stop = panel.querySelector('details')!;
    expect(stop.hasAttribute('open')).toBe(false);
    expect(stop.textContent).toContain('Saved clips stay as long as your plan.');
    await me.post('/api/cloud/stop', me.choose).expect(303).expect('Location', '/ring/linked');
    expect(stand.calls.at(-1)).toBe(`stop ${ava.accountId}`);
    expect(await me.words('/ring/linked')).toContain(QUESTION);
  });
});

describe('the space of a month', () => {
  it('is said calmly at 80%, and clips are still "Saving"', async () => {
    const { me, stand } = await home();
    stand.set(ava.accountId, HIGH);
    const place = panelOf((await me.page('/ring/linked')).document, 'Everkeep cloud')!;
    // Rounded down, so it never says more than was used.
    expect(place.textContent).toContain('82% of this month used');
    expect(place.textContent).toContain('Starts again Jan 1, 2027.');
    expect(place.querySelector('.chip')!.textContent).toBe('On');
    const clips = await me.page('/clips');
    expect([...clips.document.querySelectorAll('.slim-bar')].map((el) => el.textContent.trim())).toEqual([
      expect.stringContaining('82% of this month’s space used'),
    ]);
    expect(clips.document.querySelector('.vault')!.textContent).toContain('Saving');
  });

  it('is said once it is used: what still saves, when it starts again, and what to do', async () => {
    const { me, stand, clip, leftOut } = await home();
    stand.set(ava.accountId, USED);
    await clip('kept', { kind: 'ding' });
    await leftOut('left');
    const hero = (await me.page('/clips')).document.querySelector('.vault')!;
    expect(hero.textContent).toContain('Monthly space used');
    expect(hero.textContent).toContain('Doorbell presses still save. Everything again Jan 1, 2027.');
    expect(await me.words('/clips')).toContain('Monthly space usedSave Front Door');
    expect(hero.querySelector('a.btn')!.textContent).toBe('Add another place');
    const place = await me.words('/ring/linked');
    expect(place).toContain('Limit reached');
    expect(place).not.toMatch(/All set|Saving/);
    expect(await me.words('/settings')).toContain('Monthly space used');
  });

  it('is not a problem on Clips while Google Drive or a computer saves too', async () => {
    const { me, stand, computer } = await home();
    await computer();
    for (const state of [HIGH, USED]) {
      stand.set(ava.accountId, state);
      const clips = await me.words('/clips');
      expect(clips).not.toMatch(/space used|Add another place/);
    }
  });
});

describe('a clip that was left out', () => {
  it('has a Save button that says which clip, as long as Ring has it', async () => {
    const { me, leftOut, clip, stand, stores } = await home();
    stand.set(ava.accountId, USED);
    await leftOut('left');
    await stores.clips.update({ ...(await leftOut('gone')), eventTime: NOW - 181 * DAY });
    await clip('other', { status: 'not_saved', reason: 'encrypted' as ClipRecord['reason'] });
    const { document } = await me.page('/clips');
    const forms = [...document.querySelectorAll('form[action="/api/cloud/save"]')];
    expect(forms.map((form) => form.closest('[data-clip]')!.getAttribute('data-clip'))).toEqual(['left']);
    expect(forms[0]!.textContent).toMatch(/^Save Front Door, .*\d:\d\d/);
    await me.post('/api/cloud/save', { clipId: 'left' }).expect(303).expect('Location', '/clips');
    expect(stand.calls).toEqual(['save left']);
  });

  it('says so when Ring no longer has it', async () => {
    const { me, leftOut, stand } = await home();
    await leftOut('left');
    stand.cloud.save = async () => false;
    const answer = await me.post('/api/cloud/save', { clipId: 'left' }).expect(409);
    expect(answer.text).toContain('Ring no longer has this clip');
  });

  it('cannot be saved by another customer or site, and nothing else can be sent there', async () => {
    const { me, leftOut, clip, stand, customer, app } = await home();
    const other = await customer(ben, 'ben');
    await leftOut('left');
    await clip('saved');
    await other.post('/api/cloud/save', { clipId: 'left' }).expect(400);
    await me.post('/api/cloud/save', { clipId: 'left' }, 'https://evil.test').expect(403);
    await request(app).post('/api/cloud/save').set('Origin', ORIGIN).type('form').send({ clipId: 'left' }).expect(403);
    for (const clipId of ['saved', 'none', '']) await me.post('/api/cloud/save', { clipId }).expect(400);
    expect(stand.calls).toEqual([]);
  });
});

describe('after the plan ended', () => {
  it('gives the last day and the download first, on every page', async () => {
    const { me, stand, clip, fake, maintain } = await home({ ends: NOW + DAY });
    await me.post('/api/cloud/start', me.choose);
    await clip('kept');
    vi.setSystemTime(NOW + 2 * DAY);
    fake.setSubscriptions(ava.accountId, []);
    await maintain();
    stand.set(ava.accountId, { hasClips: true, downloadUntil: NOW + 31 * DAY });

    const bars = [...(await me.page('/clips')).document.querySelectorAll('.slim-bar')];
    expect(bars).toHaveLength(1);
    expect(bars[0]!.textContent).toContain('Download clips by Jan 10, 2027');
    expect(bars[0]!.querySelector('a')!.getAttribute('href')).toBe('/cloud/download');

    const { document } = await me.page('/ring/linked');
    const titles = [...document.querySelectorAll('.panel h2')].map((el) => el.textContent);
    expect(titles.slice(0, 2)).toEqual(['Restart your plan', 'Everkeep cloud']);
    const panel = panelOf(document, 'Everkeep cloud')!;
    expect(panel.textContent).toContain('Download your clips by Jan 10, 2027. Then they are deleted.');
    expect(panel.querySelector('a.btn')!.getAttribute('href')).toBe('/cloud/download');
    expect(panel.querySelector('form')).toBeNull();
    expect(await me.words('/settings')).toContain('Download by Jan 10, 2027');
  });
});
