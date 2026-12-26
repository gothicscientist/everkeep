/** The first-visit tour: opens by itself once, can be skipped, and stays in Help. */
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { link, ORIGIN, setup } from './helpers/setup.js';

const alice = { accountId: 'account-alice', email: 'alice@example.com' };
const bob = { accountId: 'account-bob', email: 'bob@example.com' };
const garage = { id: 'd1', name: 'Garage' };
const porch = { id: 'd2', name: 'Porch' };
type Context = ReturnType<typeof setup>;

const cookieOf = (res: request.Response) => res.headers['set-cookie']![0]!.split(';')[0]!;
const script = readFileSync(new URL('../assets/ui/app.js', import.meta.url), 'utf8');

/** A new customer who shares one camera that Everkeep can save, and has no plan yet. */
async function newCustomer(context: Context, who = alice) {
  context.fake.setDevices(who.accountId, [{ id: 'd1', name: 'Garage' }]);
  return cookieOf(await link(context, who));
}

/** One page with its real script, in a browser stand-in that talks to the real app. */
async function open(context: Context, cookie: string, path: string) {
  const window = new Window({ url: `${ORIGIN}${path}` });
  const { document } = window;
  document.write((await request(context.app).get(path).set('Cookie', cookie).expect(200)).text);
  const sent: Promise<request.Response>[] = [];
  const fetch = (url: string, { method = 'GET' } = {}) => {
    expect(method).toBe('POST');
    const res = request(context.app).post(url).set({ Cookie: cookie, Origin: ORIGIN }).then((r) => r);
    sent.push(res);
    return res;
  };
  new Function('window', 'document', 'fetch', 'DOMParser', 'HTMLElement', 'HTMLAnchorElement', script)(
    { localStorage: window.localStorage, location: window.location, setInterval: () => 0 },
    document,
    fetch,
    window.DOMParser,
    window.HTMLElement,
    window.HTMLAnchorElement,
  );
  const tour = document.querySelector('[data-tour]');
  const click = (part: string) =>
    document.querySelector(part)!.dispatchEvent(new window.Event('click', { bubbles: true }));
  return {
    document,
    click,
    isOpen: () => tour?.hasAttribute('open') ?? false,
    title: () => tour!.querySelector('[data-tour-step]:not([hidden]) h2')!.firstChild!.textContent,
    next: () => tour!.querySelector('[data-tour-next]')!.textContent,
    /** Status codes of what the page sent. */
    answers: async () => (await Promise.all(sent)).map(({ status }) => status),
  };
}

describe('first-visit tour', () => {
  it('opens by itself once per customer, also in another browser', async () => {
    const context = setup();
    const cookie = await newCustomer(context);
    const first = await open(context, cookie, '/ring/linked');
    expect(first.isOpen()).toBe(true);
    expect(await first.answers()).toEqual([204]);

    // A new browser has no local memory of it: the server remembers.
    const again = await open(context, cookie, '/ring/linked');
    expect(again.document.querySelector('[data-tour]')).toBeNull();
    expect(await again.answers()).toEqual([]);

    const other = await open(context, await newCustomer(context, bob), '/ring/linked');
    expect(other.isOpen()).toBe(true);
  });

  it('can be skipped, or read in three steps', async () => {
    const context = setup();
    const cookie = await newCustomer(context);
    const skipped = await open(context, cookie, '/ring/linked');
    skipped.click('[data-tour-skip]');
    expect(skipped.isOpen()).toBe(false);

    const help = await open(context, cookie, '/help');
    expect(help.isOpen()).toBe(false);
    expect(help.document.querySelector('[data-tour-open]')!.hasAttribute('hidden')).toBe(false);
    for (let round = 0; round < 2; round++) {
      help.click('[data-tour-open]');
      expect(help.isOpen()).toBe(true);
      const titles = [];
      while (help.next() === 'Next') {
        titles.push(help.title());
        expect(help.document.activeElement!.localName).toBe('h2');
        help.click('[data-tour-next]');
      }
      titles.push(help.title());
      expect(titles).toEqual(['Clips that save themselves.', 'Find any clip fast.', 'Show what happened.']);
      expect(help.document.querySelector('[data-tour-skip]')!.hasAttribute('hidden')).toBe(true);
      help.click('[data-tour-next]');
      expect(help.isOpen()).toBe(false);
    }
    expect(await help.answers()).toEqual([]);
  });

  /** Each one is wrong on a customer's very first visit, with a plan and Google Drive in place. */
  const troubles: [words: string, start: (of: Awaited<ReturnType<typeof firstVisit>>) => unknown][] = [
    ['Ring signed out', ({ signOut }) => signOut()],
    ['Reconnect Google Drive', ({ drive }) => drive('needs_reconnect')],
    ['Free up space', ({ fillDrive }) => fillDrive()],
    ['Restart your plan', ({ plan }) => plan(-1)],
    ['Your plan is not confirmed', ({ context, plan }) => {
      plan(-1);
      context.fake.failNext('GET /v1/accounts/me/subscriptions', 403);
    }],
    ['We could not read your cameras', ({ context }) => context.fake.failNext('GET /v1/devices', 400)],
    ['Video encryption is on', ({ devices }) => devices([{ ...garage, encrypted: true }])],
    ['Encrypted camera in plan', ({ devices, plan }) => {
      devices([garage, { ...porch, encrypted: true }]);
      plan(30, ['d1', 'd2']);
    }],
    ['Offline', ({ devices }) => devices([{ ...garage, offline: true }])],
    ['Motion off', ({ devices }) => devices([{ ...garage, motion: 'off' }])],
  ];

  async function firstVisit() {
    const context = setup();
    const { accountId } = alice;
    const { stores, fake } = context;
    const cookie = cookieOf(await link(context, alice));
    const devices = (list: Parameters<typeof fake.setDevices>[1]) => fake.setDevices(accountId, list);
    const plan = (days: number, ids = ['d1']) =>
      fake.setSubscriptions(accountId, [{ devices: ids, expiresAt: Date.now() + days * 86_400_000 }]);
    const drive = (status: 'active' | 'needs_reconnect') =>
      stores.drive.put({ accountId, sealedTokens: 'sealed', status, connectedAt: Date.now() });
    const signOut = async () => {
      const connection = (await stores.connections.get(accountId))!;
      await stores.connections.replace(
        { ...connection, status: 'needs_relink', version: connection.version + 1 },
        connection.version,
      );
    };
    const fillDrive = () => {
      const eventTime = Date.now();
      return stores.clips.add({
        id: 'full', accountId, deviceId: 'd1', kind: 'motion', eventTime, createdAt: eventTime,
        status: 'waiting', reason: 'storage_full', attempts: 1,
      });
    };
    devices([garage]);
    plan(30);
    await drive('active');
    return { context, cookie, devices, plan, drive, signOut, fillDrive };
  }

  // Ring asks for the tour on the first visit and names no exception.
  it.each(troubles)('opens on the first visit, also when the page says "%s"', async (words, start) => {
    const visit = await firstVisit();
    await start(visit);
    const page = await open(visit.context, visit.cookie, '/ring/linked');
    expect(page.document.body.textContent).toContain(words);
    expect(page.isOpen()).toBe(true);
    expect(await page.answers()).toEqual([204]);
    // So it must stay true over a page that says something is wrong.
    expect(page.document.querySelector('[data-tour]')!.textContent).not.toMatch(/Saved|Saving/);
    expect(page.document.body.textContent).not.toContain('All set');
  });

  it('says that all is set only when nothing is left or wrong', async () => {
    const { context, cookie } = await firstVisit();
    const page = await open(context, cookie, '/ring/linked');
    expect(page.isOpen()).toBe(true);
    expect(page.document.body.textContent).toContain('All set');
  });

  it('does not say that all is set while one of two cameras in the plan cannot save', async () => {
    for (const fault of [{ offline: true }, { motion: 'off' as const }, { encrypted: true }]) {
      const { context, cookie, devices, plan } = await firstVisit();
      devices([garage, { ...porch, ...fault }]);
      plan(30, ['d1', 'd2']);
      const page = await open(context, cookie, '/ring/linked');
      expect(page.document.body.textContent).toContain('1 of 2 saving');
      expect(page.document.body.textContent).not.toContain('All set');
      // A camera outside the plan is a choice, not a fault.
      plan(30, ['d1']);
      const chosen = await open(context, cookie, '/ring/linked');
      expect(chosen.document.body.textContent).toContain('All set');
    }
  });

  it('opens before a plan too, while no shared camera could be saved', async () => {
    for (const [words, first, devices] of [
      ['No cameras shared from Ring', 'Start your plan', []],
      ['Video encryption is on', 'No camera to save', [garage, porch].map((camera) => ({ ...camera, encrypted: true }))],
      ['Not in plan', 'Start your plan', [{ ...garage, offline: true }]],
      ['Not in plan', 'Start your plan', [garage, { ...porch, encrypted: true }]],
    ] as const) {
      const context = setup();
      const cookie = cookieOf(await link(context, alice));
      context.fake.setDevices(alice.accountId, [...devices]);
      const page = await open(context, cookie, '/ring/linked');
      expect(page.document.body.textContent).toContain(words);
      expect(page.document.querySelector('.panel.todo h2')!.textContent).toBe(first);
      expect(page.isOpen(), words).toBe(true);
      expect(await page.answers()).toEqual([204]);
    }
  });

  it('hands over to the first open setup step', async () => {
    const context = setup();
    const page = await open(context, await newCustomer(context), '/ring/linked');
    while (page.next() === 'Next') page.click('[data-tour-next]');
    expect(page.next()).toBe('Finish setup');
    page.click('[data-tour-next]');
    expect(page.isOpen()).toBe(false);
    expect(page.document.activeElement!.textContent).toBe('Start your plan');
  });

  it('is remembered only for a signed-in customer on our own page', async () => {
    const context = setup();
    const cookie = cookieOf(await link(context, alice));
    const seen = async () => (await context.stores.users.findByEmail(alice.email))!.tourSeen;
    await request(context.app).post('/api/tour/seen').set('Origin', ORIGIN).expect(403);
    await request(context.app)
      .post('/api/tour/seen')
      .set({ Cookie: cookie, Origin: 'https://evil.example' })
      .expect(403);
    expect(await seen()).toBe(false);
    await request(context.app).post('/api/tour/seen').set({ Cookie: cookie, Origin: ORIGIN }).expect(204);
    expect(await seen()).toBe(true);
  });

  it('names the computer only when it can be used', async () => {
    for (const companion of [false, true]) {
      const context = setup({ companion });
      const cookie = await newCustomer(context);
      const { document } = await open(context, cookie, '/ring/linked');
      const words = document.querySelector('[data-tour]')!.textContent;
      expect(words.includes(' or PC')).toBe(companion);
      expect(words).toContain('Ring cameras'); // Ring asks a tour to say how its devices are used
    }
  });
});
