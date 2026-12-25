/** The first-visit tour: opens by itself once, can be skipped, and stays in Help. */
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { link, ORIGIN, setup } from './helpers/setup.js';

const alice = { accountId: 'account-alice', email: 'alice@example.com' };
const bob = { accountId: 'account-bob', email: 'bob@example.com' };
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
      expect(titles).toEqual(['New clips save themselves.', 'Find any clip fast.', 'Show what happened.']);
      expect(help.document.querySelector('[data-tour-skip]')!.hasAttribute('hidden')).toBe(true);
      help.click('[data-tour-next]');
      expect(help.isOpen()).toBe(false);
    }
    expect(await help.answers()).toEqual([]);
  });

  it('waits while the page says that clips are not saved, and opens on the next good visit', async () => {
    const context = setup();
    const cookie = cookieOf(await link(context, alice));
    const { accountId } = alice;
    const { stores, fake } = context;
    const camera = { id: 'd1', name: 'Garage' };
    const second = { id: 'd2', name: 'Porch' };
    const plan = (days: number) =>
      fake.setSubscriptions(accountId, [{ devices: ['d1'], expiresAt: Date.now() + days * 86_400_000 }]);
    const drive = (status: 'active' | 'needs_reconnect') =>
      stores.drive.put({ accountId, sealedTokens: 'sealed', status, connectedAt: Date.now() });
    const ring = async (status: 'active' | 'needs_relink') => {
      const connection = (await stores.connections.get(accountId))!;
      await stores.connections.replace(
        { ...connection, status, version: connection.version + 1 },
        connection.version,
      );
    };
    const eventTime = Date.now();
    const troubles: [words: string, start: () => unknown, end: () => unknown][] = [
      ['Ring is signed out', () => ring('needs_relink'), () => ring('active')],
      ['Google Drive stopped accepting saves', () => drive('needs_reconnect'), () => drive('active')],
      [
        'Full. Free up space',
        () =>
          stores.clips.add({
            id: 'full', accountId, deviceId: 'd1', kind: 'motion', eventTime, createdAt: eventTime,
            status: 'waiting', reason: 'storage_full', attempts: 1,
          }),
        () => stores.clips.delete('full'),
      ],
      ['Your plan ended', () => plan(-1), () => plan(30)],
      ['Ring is not answering', () => fake.failNext('GET /v1/devices', 400), () => undefined],
      [
        'Video encryption is on',
        () => fake.setDevices(accountId, [{ ...camera, encrypted: true }]),
        () => fake.setDevices(accountId, [camera]),
      ],
      [
        'You are paying for a camera that cannot be saved',
        () => {
          fake.setDevices(accountId, [camera, { ...second, encrypted: true }]);
          fake.setSubscriptions(accountId, [
            { devices: ['d1', 'd2'], expiresAt: Date.now() + 30 * 86_400_000 },
          ]);
        },
        () => {
          fake.setDevices(accountId, [camera]);
          plan(30);
        },
      ],
      [
        'Offline',
        () => fake.setDevices(accountId, [{ ...camera, offline: true }]),
        () => fake.setDevices(accountId, [camera]),
      ],
      [
        'Motion detection is off',
        () => fake.setDevices(accountId, [{ ...camera, motion: 'off' }]),
        () => fake.setDevices(accountId, [camera]),
      ],
    ];
    fake.setDevices(accountId, [camera]);
    plan(30);
    await drive('active');
    for (const [words, start, end] of troubles) {
      await start();
      const page = await open(context, cookie, '/ring/linked');
      expect(page.document.body.textContent).toContain(words);
      expect(page.document.querySelector('[data-tour]'), words).toBeNull();
      expect(await page.answers()).toEqual([]);
      await end();
    }
    expect((await stores.users.findByEmail(alice.email))!.tourSeen).toBe(false);
    expect((await open(context, cookie, '/ring/linked')).isOpen()).toBe(true);
  });

  it('waits before a plan too, while no shared camera could be saved', async () => {
    const context = setup();
    const { accountId } = alice;
    const garage = { id: 'd1', name: 'Garage' };
    const porch = { id: 'd2', name: 'Porch' };
    const cookie = cookieOf(await link(context, alice));
    for (const [words, first, devices] of [
      ['Ring shared no cameras', 'Start your plan', []],
      // No plan could save these, so nobody is told to start one.
      ['Video encryption is on', 'No camera to save', [garage, porch].map((camera) => ({ ...camera, encrypted: true }))],
      ['Offline', 'Start your plan', [{ ...garage, offline: true }]],
    ] as const) {
      context.fake.setDevices(accountId, [...devices]);
      const page = await open(context, cookie, '/ring/linked');
      expect(page.document.body.textContent).toContain(words);
      expect(page.document.querySelector('.panel.todo h2')!.textContent).toBe(first);
      expect(page.document.querySelector('[data-tour]'), words).toBeNull();
      expect(await page.answers()).toEqual([]);
    }
    // One camera that can be saved is enough to start a plan for.
    context.fake.setDevices(accountId, [garage, { ...porch, encrypted: true }]);
    expect((await open(context, cookie, '/ring/linked')).isOpen()).toBe(true);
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
