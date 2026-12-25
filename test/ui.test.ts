import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClipRecord } from '../src/store/types.js';
import { auroraBannerSvg } from '../src/ui/pine.js';
import { link, ORIGIN, setup } from './helpers/setup.js';

const alice = { accountId: 'ava1.ring.account.alice', email: 'alice@example.com' };
const NOW = Date.parse('2026-12-25T20:00:00Z');
const DAY = 24 * 60 * 60_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const cookieOf = (res: request.Response) => res.headers['set-cookie']![0]!.split(';')[0]!;

async function linked(companion = false) {
  const context = setup({ companion });
  const cookie = cookieOf(await link(context, alice));
  context.fake.setDevices(alice.accountId, [
    { id: 'd1', name: 'Front Door' },
    { id: 'd2', name: 'Garage' },
    { id: 'd3', name: 'Encrypted Shed', encrypted: true },
  ]);
  context.fake.setSubscriptions(alice.accountId, [{ devices: ['d1'], expiresAt: NOW + 30 * DAY }]);
  await context.maintain();
  return { ...context, cookie };
}

async function connectDrive(context: Awaited<ReturnType<typeof linked>>) {
  const res = await request(context.app)
    .post('/api/drive/connect')
    .set('Cookie', context.cookie)
    .set('Origin', ORIGIN)
    .type('form')
    .send({ accountId: alice.accountId, timeZone: 'America/New_York' })
    .expect(303);
  const state = new URL(res.headers.location!).searchParams.get('state')!;
  context.google.addCode('google-code');
  await request(context.app)
    .get('/api/drive/callback')
    .set('Cookie', context.cookie)
    .query({ state, code: 'google-code' })
    .expect(303)
    .expect('Location', '/clips');
}

describe('Pine v4 Aurora static assets and strict CSP', () => {
  it('serves allowlisted CSS, motion.css, JS and fonts, and blocks traversal', async () => {
    const context = setup();
    const css = await request(context.app).get('/assets/pine-v4.css').expect(200);
    expect(css.headers['content-type']).toContain('text/css');
    expect(css.text).toContain('--pine-950');

    // Status words and camera names wrap on a small phone instead of leaving their card.
    for (const rule of ['.pill', '.btn', '.btn > span', '.btn.sm > span']) {
      const body = css.text.split(`\n${rule} {`)[1]!.split('}')[0]!;
      expect(body, rule).not.toMatch(/white-space: nowrap|[^-]height:/);
    }

    const motion = await request(context.app).get('/assets/motion.css').expect(200);
    expect(motion.text).toContain('prefers-reduced-motion: reduce');
    expect(motion.text).toContain('.is-live');

    expect(css.text.split('\n.notice {')[1]!.split('}')[0]).toContain('overflow-wrap: anywhere');

    const js = await request(context.app).get('/assets/app.js').expect(200);
    expect(js.headers['content-type']).toContain('text/javascript');

    const font = await request(context.app)
      .get('/assets/fonts/BricolageGrotesque_700Bold.ttf')
      .expect(200);
    expect(font.headers['content-type']).toContain('font/ttf');

    await request(context.app).get('/assets/../package.json').expect(404);
    await request(context.app).get('/assets/unknown.css').expect(404);
  });

  it('enforces strict CSP without unsafe-inline and renders zero inline styles', async () => {
    const context = await linked(false);
    await connectDrive(context);

    for (const path of [
      '/clips',
      '/incidents',
      '/activity',
      '/settings',
      '/settings/emails',
      '/help',
      '/how-it-works',
      '/onboarding',
      '/ring/linked',
      '/account/delete',
    ]) {
      const res = await request(context.app).get(path).set('Cookie', context.cookie).expect(200);
      const csp = res.headers['content-security-policy'] ?? '';
      expect(csp, path).toContain("style-src 'self'");
      expect(csp, path).toContain("script-src 'self'");
      expect(csp, path).not.toContain('unsafe-inline');
      expect(res.text, path).not.toMatch(/\sstyle="/i);
      expect(res.text, path).toContain('/assets/pine-v4.css');
      expect(res.text, path).toContain('/assets/motion.css');
    }
  });
});

describe('Pine v4 Aurora live state, billing wording and Drive-only compliance', () => {
  it('turns aurora .is-live on only when saving actually works, and shows coverage nudge for non-encrypted cameras only', async () => {
    const context = await linked(false);

    // Before Drive is connected: aurora is OFF, status says paused, no nudge shown above problem.
    const pausedStatus = await request(context.app)
      .get('/api/status')
      .set('Cookie', context.cookie)
      .expect(200);
    expect(pausedStatus.body.live).toBe(false);
    const pausedClips = await request(context.app)
      .get('/clips')
      .set('Cookie', context.cookie)
      .expect(200);
    expect(pausedClips.text).toContain('Not saving yet');
    expect(pausedClips.text).toMatch(/<a class="btn gold" href="\/ring\/linked"><span>Connect Google Drive/);
    expect(pausedClips.text).not.toContain('class="vault m-live is-live"');
    expect(pausedClips.text).not.toContain('data-coverage-nudge');

    // Connect Google Drive: aurora turns ON, live status says "Saving new clips", nudge names Garage only (not Encrypted Shed).
    await connectDrive(context);
    const liveStatus = await request(context.app)
      .get('/api/status')
      .set('Cookie', context.cookie)
      .expect(200);
    expect(liveStatus.body.live).toBe(true);
    expect(liveStatus.body.planActive).toBe(true);
    expect(liveStatus.body.driveStatus).toBe('active');

    const liveClips = await request(context.app)
      .get('/clips')
      .set('Cookie', context.cookie)
      .expect(200);
    expect(liveClips.text).toContain('class="vault m-live is-live"');
    expect(liveClips.text).toContain('Saving new clips');
    expect(liveClips.text).toContain('data-coverage-nudge');
    const nudge = /<aside class="nudge"[\s\S]*?<\/aside>/.exec(liveClips.text)![0];
    expect(nudge).toContain('Garage is not being saved');
    expect(nudge).toContain(
      'Garage is not in your plan. To add it, open Ring My Apps in the Ring app and change your Everkeep plan. $2.99 per camera, per month. Billed by Ring.',
    );
    // Only Ring can change the plan, so there is no button that looks like it could.
    expect(nudge).not.toContain('btn gold');
    expect(nudge).not.toContain('Encrypted Shed');
  });

  it('shows "Paid through" (never "Renews") in Settings, and stays strictly Drive-only when PC/NAS is off', async () => {
    const context = await linked(false);
    await connectDrive(context);

    const settings = await request(context.app)
      .get('/settings')
      .set('Cookie', context.cookie)
      .expect(200);
    expect(settings.text).toContain('Automatic backup');
    expect(settings.text).toContain('Paid through');
    expect(settings.text).not.toMatch(/\bRenews\b/i);
    expect(settings.text).toContain('Clips are saved without sound.');
    expect(settings.text).toContain('open Ring My Apps in the Ring app');

    // Drive-only guard (DEC-005 & Board 003 §9): zero PC or NAS mentions across all pages when companion=false.
    for (const path of [
      '/clips',
      '/activity',
      '/settings',
      '/settings/emails',
      '/help',
      '/how-it-works',
      '/onboarding',
      '/account/delete',
    ]) {
      const res = await request(context.app).get(path).set('Cookie', context.cookie).expect(200);
      expect(res.text, `${path} should not mention PC/NAS in Drive-only mode`).not.toMatch(
        /\bPC\b|\bNAS\b/i,
      );
      // Zero gamification or prohibited legal wording.
      expect(res.text.toLowerCase(), path).not.toMatch(
        /streak|wood ring|tree growth|court-ready|tamper-proof|evidence-grade/,
      );
    }
  });

  it('requires authentication on all everyday screens and /api/status', async () => {
    const context = setup();
    for (const path of ['/settings', '/activity', '/settings/emails', '/help', '/onboarding', '/api/status']) {
      await request(context.app).get(path).expect(401);
    }
    // Public landing page and /how-it-works work without sign-in.
    const home = await request(context.app).get('/').expect(200);
    expect(home.text).toContain('Own your Ring footage');
    await request(context.app).get('/how-it-works').expect(200);
  });
});

describe('Pine v4 Aurora review fixes: honest glow, marks, contrast and artwork', () => {
  it('never glows on pages that do not check whether saving works', async () => {
    const context = await linked(false);
    await connectDrive(context);
    const glows = /class="[^"]*\bis-live\b/;
    const read = (path: string) => request(context.app).get(path);

    const signedOut = await read('/clips').expect(401);
    const refused = await request(context.app)
      .post('/api/incidents')
      .set('Cookie', context.cookie)
      .set('Origin', 'https://evil.test')
      .type('form')
      .send({ title: 'x' })
      .expect(403);
    const missing = await read('/incidents/nope').set('Cookie', context.cookie).expect(404);
    const about = await read('/how-it-works').expect(200);
    for (const res of [signedOut, refused, missing, about]) {
      expect(res.text).toContain('class="land"');
      expect(res.text).not.toMatch(glows);
    }
    // Same account, and saving really works: Clips still glows.
    expect((await read('/clips').set('Cookie', context.cookie)).text).toMatch(glows);

    await request(context.app)
      .post('/api/account/delete')
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ confirm: 'yes' })
      .expect(303);
    const deleted = await read('/account/deleted').expect(200);
    expect(deleted.text).toContain('class="land"');
    expect(deleted.text).not.toMatch(glows);
  });

  it('marks a waiting clip with a gold …, and only a lost clip with a red !', async () => {
    const context = await linked(false);
    await connectDrive(context);
    const clip = (id: string, status: 'waiting' | 'not_saved') =>
      context.stores.clips.add({
        id,
        accountId: alice.accountId,
        deviceId: 'd1',
        kind: 'motion',
        eventTime: NOW + 1000,
        createdAt: NOW,
        status,
        attempts: 0,
      });
    const created = await request(context.app)
      .post('/api/incidents')
      .set('Cookie', context.cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send({ title: 'Porch' })
      .expect(303);
    const incident = created.headers.location!;
    const attach = (clipId: string) =>
      request(context.app)
        .post(`/api${incident}/clips`)
        .set('Cookie', context.cookie)
        .set('Origin', ORIGIN)
        .type('form')
        .send({ clipId })
        .expect(303);
    const waiting = '<span class="tick busy" aria-hidden="true">…</span>';
    const lost = '<span class="tick gap" aria-hidden="true">!</span>';
    const pages = async () =>
      Promise.all(
        [incident, '/activity'].map(
          async (path) =>
            (await request(context.app).get(path).set('Cookie', context.cookie).expect(200)).text,
        ),
      );

    await clip('w1', 'waiting');
    await attach('w1');
    for (const text of await pages()) {
      expect(text).toContain(waiting);
      expect(text).not.toContain(lost);
    }
    await clip('n1', 'not_saved');
    await attach('n1');
    for (const text of await pages()) expect(text).toContain(lost);
  });

  it('keeps the timeline legend readable on dark green (WCAG AA)', async () => {
    const css = (await request(setup().app).get('/assets/pine-v4.css').expect(200)).text;
    const light = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((at) => {
        const c = parseInt(hex.slice(at, at + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const legend = /\.time-card \.muted \{ color: (#[0-9a-f]{6})/.exec(css)![1]!;
    for (const name of ['--pine-800', '--pine-900']) {
      const ground = new RegExp(`${name}: (#[0-9a-f]{6})`).exec(css)![1]!;
      expect((light(legend) + 0.05) / (light(ground) + 0.05)).toBeGreaterThan(4.5);
    }
  });

  it('rests buttons where reduced motion holds them, so hover does not move them', async () => {
    const { app } = setup();
    const css = (await request(app).get('/assets/pine-v4.css')).text;
    const motion = (await request(app).get('/assets/motion.css')).text;
    const rest = /\.btn > span \{[^}]*translateY\((-?\d+px)\)/.exec(css)![1];
    const reduced = motion.slice(motion.indexOf('prefers-reduced-motion'));
    expect(/\.btn:hover > span[^}]*translateY\((-?\d+px)\)/.exec(reduced)![1]).toBe(rest);
  });

  it('keeps the whole pine and moon in view at any width, and apart', () => {
    for (const [w, h] of [
      [960, 220],
      [560, 140],
      [240, 220],
    ] as const) {
      const svg = auroraBannerSvg(w, h, 't');
      const stages = svg.match(/<svg class="stage"[^>]*>/g)!;
      expect(stages).toHaveLength(2);
      for (const stage of stages) expect(stage).toContain('xMaxYMax meet');
      const size = Number(/class="stage" viewBox="0 0 (\d+)/.exec(svg)![1]);
      const [cx, cy, r] = /class="moon"><circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/
        .exec(svg)!
        .slice(1)
        .map(Number) as [number, number, number];
      const [left, top, scale] = /translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)/
        .exec(svg)!
        .slice(1)
        .map(Number) as [number, number, number];
      // The lowest bough is the widest: 97 units each side of the trunk at 100, with its fringe.
      const pine = { from: left + 3 * scale, to: left + 197 * scale };
      expect(pine.from).toBeGreaterThanOrEqual(0);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(top + 240 * scale).toBeLessThanOrEqual(size);
      expect(cx - r).toBeGreaterThan(pine.to);
      expect(cx + r).toBeLessThan(size);
      expect(cy - r).toBeGreaterThan(0);
    }
  });
});

describe('Pine v4 Aurora pass 2 fixes: an open page stays true', () => {
  type Context = Awaited<ReturnType<typeof linked>>;

  const read = async (context: Context, path: string) =>
    (await request(context.app).get(path).set('Cookie', context.cookie).expect(200)).text;

  const addClip = (context: Context, id: string, status: 'waiting' | 'saved' | 'not_saved') =>
    context.stores.clips.add({
      id,
      accountId: alice.accountId,
      deviceId: 'd1',
      kind: 'motion',
      eventTime: NOW + 1000,
      createdAt: NOW,
      status,
      attempts: 0,
    });

  /** The Clips page with its real script, in a browser stand-in that talks to the real app. */
  async function openClips(context: Context) {
    const window = new Window({ url: `${ORIGIN}/clips` });
    const { document } = window;
    document.write(await read(context, '/clips'));
    let cookie = context.cookie;
    let tick = async () => {};
    const reload = vi.fn();
    const answers: number[] = [];
    const page = {
      setInterval: (poll: () => Promise<void>) => (tick = poll),
      location: { href: `${ORIGIN}/clips`, reload },
      localStorage: window.localStorage,
      scrollY: 0,
      innerHeight: 300,
      scrollBy: (_x: number, y: number) => void (page.scrollY += y),
    };
    const fetch = async (url: string, { headers = {} }: { headers?: Record<string, string> }) => {
      const { pathname, search } = new URL(url, ORIGIN);
      const res = await request(context.app)
        .get(pathname + search)
        .set({ ...headers, Cookie: cookie });
      answers.push(res.status);
      return new Response(res.status === 204 ? null : res.text, { status: res.status });
    };
    const script = readFileSync(new URL('../assets/ui/app.js', import.meta.url), 'utf8');
    new Function('window', 'document', 'fetch', 'DOMParser', 'HTMLElement', 'HTMLAnchorElement', script)(
      page,
      document,
      fetch,
      window.DOMParser,
      window.HTMLElement,
      window.HTMLAnchorElement,
    );
    const hero = () => document.querySelector('[data-live-poll]')!;
    return {
      window,
      page,
      document,
      answers,
      reload,
      check: () => tick(),
      signOut: () => (cookie = ''),
      glows: () => hero().classList.contains('is-live'),
      state: () => hero().getAttribute('data-state'),
      words: () => hero().querySelector('.pills')!.textContent,
      list: () => document.querySelector('[data-live-list]')!.textContent,
      offer: () => {
        const offer = document.querySelector('[data-live-offer]')!;
        return offer.hasAttribute('hidden') ? '' : offer.textContent;
      },
      /** What a page opened just now says in the same places. */
      async matchesReload() {
        const now = new Window({ url: `${ORIGIN}/clips` });
        now.document.write(await read(context, '/clips'));
        for (const part of ['[data-live-poll]', '[data-live-notice]', '[data-live-offer]', '[data-live-list]']) {
          expect(document.querySelector(part)!.outerHTML).toBe(
            now.document.querySelector(part)!.outerHTML,
          );
        }
      },
    };
  }

  async function signDriveOut(context: Context) {
    const drive = (await context.stores.drive.get(alice.accountId))!;
    await context.stores.drive.put({ ...drive, status: 'needs_reconnect' });
  }

  it('changes the words with the glow when Google Drive signs out', async () => {
    for (const [waiting, before] of [
      [true, 'Copying new clip'],
      [false, 'Saving new clips'],
    ] as const) {
      const context = await linked(false);
      await connectDrive(context);
      if (waiting) await addClip(context, 'w1', 'waiting');
      const tab = await openClips(context);
      expect(tab.words()).toContain(before);
      expect(tab.glows()).toBe(true);

      await signDriveOut(context);
      await tab.check();
      expect(tab.glows()).toBe(false);
      expect(tab.state()).toBe('idle');
      expect(tab.words()).toContain('Google Drive signed out');
      expect(tab.words()).not.toContain(before);
      expect(tab.words()).not.toContain('✓');
    }
  });

  it('shows a copy that starts and ends, and keeps what is typed in the search', async () => {
    const context = await linked(false);
    await connectDrive(context);
    await addClip(context, 's1', 'saved');
    const tab = await openClips(context);
    const from = tab.document.querySelector('input[name="from"]') as unknown as { value: string };
    from.value = '2026-12-24';

    await addClip(context, 'w1', 'waiting');
    await tab.check();
    expect(tab.words()).toContain('Copying new clip');
    expect(tab.state()).toBe('copying');
    expect(tab.document.querySelector('[data-live-list]')!.textContent).toContain('Copying');

    const clip = (await context.stores.clips.get('w1'))!;
    await context.stores.clips.update({ ...clip, status: 'saved' });
    await tab.check();
    expect(tab.words()).toContain('Saving new clips');
    expect(tab.state()).toBe('idle');
    expect(tab.document.querySelector('[data-live-list]')!.textContent).toContain('Saved');
    expect(from.value).toBe('2026-12-24');
    expect(tab.document.contains(from as never)).toBe(true);
  });

  it('keeps the open incident menu and the keyboard on the same clip when the list changes', async () => {
    const context = await linked(false);
    await connectDrive(context);
    await addClip(context, 's1', 'saved');
    await addClip(context, 's2', 'saved');
    for (const title of ['Missing package', 'Broken gate']) {
      await request(context.app)
        .post('/api/incidents')
        .set({ Cookie: context.cookie, Origin: ORIGIN })
        .type('form')
        .send({ title })
        .expect(303);
    }
    const tab = await openClips(context);
    const list = () => tab.document.querySelector('[data-live-list]')!;
    const menu = (id: string) => tab.document.querySelector(`[data-clip="${id}"] .clip-add`)!;
    const focused = () => tab.document.activeElement!;
    // This test page has no layout, so it checks how the focus was asked for.
    // The scroll position itself is checked in Chrome: docs/design-boards/clips-archive/capture.mjs.
    const focus = vi.spyOn(tab.window.HTMLElement.prototype, 'focus');
    menu('s1').setAttribute('open', '');
    let before = list();

    // On one incident in the menu.
    const choice = menu('s1').querySelectorAll('button')[1]!;
    const target = choice.getAttribute('formaction')!;
    choice.focus();
    await addClip(context, 'w1', 'waiting');
    await tab.check();
    expect(list()).not.toBe(before);
    expect(menu('s1').hasAttribute('open')).toBe(true);
    expect(menu('s2').hasAttribute('open')).toBe(false);
    expect(focused().getAttribute('formaction')).toBe(target);
    expect(menu('s1').contains(focused())).toBe(true);
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });

    // On the menu's own label.
    before = list();
    menu('s1').querySelector('summary')!.focus();
    await addClip(context, 'w2', 'waiting');
    await tab.check();
    expect(list()).not.toBe(before);
    expect(focused()).toBe(menu('s1').querySelector('summary'));

    // That incident got the clip somewhere else, so its button is gone: back to the menu's label.
    before = list();
    menu('s1').querySelectorAll('button')[1]!.focus();
    await request(context.app)
      .post(target)
      .set({ Cookie: context.cookie, Origin: ORIGIN })
      .type('form')
      .send({ clipId: 's1' })
      .expect(303);
    await tab.check();
    expect(list()).not.toBe(before);
    expect(menu('s1').querySelectorAll('button')).toHaveLength(1);
    expect(focused()).toBe(menu('s1').querySelector('summary'));
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
  });

  it('asks for the page again only when something changed, and reloads once signed out', async () => {
    const context = await linked(false);
    await connectDrive(context);
    const tab = await openClips(context);
    await tab.check();
    await tab.check();
    expect(tab.answers).toEqual([204, 204]);
    expect(tab.reload).not.toHaveBeenCalled();
    tab.signOut();
    await tab.check();
    expect(tab.reload).toHaveBeenCalledOnce();
  });

  it('celebrates only a clip that it showed as waiting and the server then saved', async () => {
    const context = await linked(false);
    await connectDrive(context);
    await addClip(context, 'w1', 'waiting');
    await addClip(context, 's1', 'saved');
    const tab = await openClips(context);
    const lit = () =>
      [...tab.document.querySelectorAll('.just-saved')].map((row) => row.getAttribute('data-clip'));
    await addClip(context, 's2', 'saved'); // never seen waiting
    await tab.check();
    expect(lit()).toEqual([]);

    const clip = (await context.stores.clips.get('w1'))!;
    await context.stores.clips.update({ ...clip, reason: 'storage_full' });
    await tab.check();
    expect(lit()).toEqual([]);
    await context.stores.clips.update({ ...clip, status: 'saved' });
    await tab.check();
    expect(lit()).toEqual(['w1']);
    await tab.check();
    expect(lit()).toEqual([]);
  });

  it('celebrates the first save once, only when the open page sees it happen', async () => {
    const context = await linked(false);
    await connectDrive(context);
    const tab = await openClips(context);
    const hero = () => tab.document.querySelector('[data-live-poll]')!;
    const said = () => tab.document.querySelector('[data-live-said]')!.textContent;
    expect(hero().textContent).toContain('Ready for your first clip');
    expect(said()).toBe('');

    await addClip(context, 'w1', 'waiting');
    await tab.check();
    expect(hero().textContent).toContain('Your first clip is on its way');
    expect(hero().matches('.go')).toBe(false);

    const clip = (await context.stores.clips.get('w1'))!;
    await context.stores.clips.update({ ...clip, status: 'saved' });
    await tab.check();
    expect(hero().textContent).toContain('Your first clip is saved');
    expect(hero().matches('.m-first.go')).toBe(true);
    expect(said()).toBe('Your first clip is saved');

    // Opened later, the page says the same and does not play it again.
    const later = await openClips(context);
    await later.check();
    expect(later.document.querySelector('.m-first')).not.toBeNull();
    expect(later.document.querySelector('.go')).toBeNull();

    // The second save is an everyday one.
    await addClip(context, 's2', 'saved');
    await tab.check();
    expect(tab.document.querySelector('.m-first')).toBeNull();
    expect(hero().textContent).toContain('clips kept.');
  });

  it('keeps the clips in place under a new one, but shows it at the top of the page', async () => {
    const context = await linked(false);
    await connectDrive(context);
    for (const id of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']) await addClip(context, id, 'saved');
    const tab = await openClips(context);
    const ids = () =>
      [...tab.document.querySelectorAll('[data-clip]')].map((row) => row.getAttribute('data-clip')!);
    // Every clip is 100 px high, and the first one starts at 50 px.
    const topOf = (id: string) => 50 + ids().indexOf(id) * 100 - tab.page.scrollY;
    tab.window.HTMLElement.prototype.getBoundingClientRect = function (this: { dataset: { clip?: string } }) {
      const top = this.dataset.clip ? topOf(this.dataset.clip) : -tab.page.scrollY;
      return { top, bottom: top + 100 } as never;
    };
    const arrives = async (id: string) => {
      await addClip(context, id, 'saved');
      const clip = (await context.stores.clips.get(id))!;
      await context.stores.clips.update({ ...clip, eventTime: NOW + 5000 });
      await tab.check();
      expect(ids()).toContain(id);
    };

    await arrives('n1');
    expect(tab.page.scrollY).toBe(0);

    tab.page.scrollY = 280;
    const reading = ids()[3]!;
    const before = topOf(reading);
    await arrives('n2');
    expect(ids().indexOf(reading)).toBe(4);
    expect(topOf(reading)).toBe(before);
    expect(tab.page.scrollY).toBe(380);
  });

  it('stops saying that saving works when Ring signs Everkeep out', async () => {
    const context = await linked(false);
    await connectDrive(context);
    await addClip(context, 'w1', 'waiting');
    const tab = await openClips(context);
    expect(tab.glows()).toBe(true);
    const connection = (await context.stores.connections.get(alice.accountId))!;
    await context.stores.connections.replace(
      { ...connection, status: 'needs_relink', version: connection.version + 1 },
      connection.version,
    );
    await tab.check();
    expect(tab.glows()).toBe(false);
    expect(tab.state()).toBe('idle');
    expect(tab.words()).toContain('Ring is signed out');
    expect(tab.words()).not.toContain('Copying new clip');
    for (const path of ['/settings', '/ring/linked']) {
      expect(await read(context, path), path).toContain('Ring is signed out');
    }
  });

  it('tells about an offline camera above the clips, only if it is paid for', async () => {
    const context = await linked(false);
    await connectDrive(context);
    const tab = await openClips(context);
    const notice = () => tab.document.querySelector('[data-live-notice]')!;
    expect(notice().hasAttribute('hidden')).toBe(true);
    const offline = (deviceId: string, at: number) =>
      context.stores.cameras.observe({ accountId: alice.accountId, deviceId, at, state: 'offline', source: 'event' });

    vi.setSystemTime(NOW + DAY);
    await offline('d2', NOW + 1000); // not in the plan
    await tab.check();
    expect(notice().textContent).toBe('');

    await offline('d1', NOW + 1000);
    await tab.check();
    expect(notice().hasAttribute('hidden')).toBe(false);
    expect(notice().textContent).toContain('Front Door is offline since 3:00 PM, Dec 25, 2026');
    expect(notice().textContent).not.toContain('Garage');
    expect(tab.glows()).toBe(false); // it was the only camera that is saved
    expect(tab.words()).toContain('Cameras are offline');
    await tab.matchesReload();
  });

  it('tells an offline camera as the past while Ring does not answer or is signed out', async () => {
    const context = await linked(false);
    await connectDrive(context);
    const devices = [{ id: 'd1', name: 'Front <Door>', offline: true }, { id: 'd2', name: 'Garage' }];
    context.fake.setDevices(alice.accountId, devices);
    await context.maintain();
    const tab = await openClips(context);
    const notice = () => tab.document.querySelector('[data-live-notice]')!;
    const activity = () => read(context, '/activity');
    expect(notice().textContent).toContain('Front <Door> is offline');
    expect(tab.words()).toContain('Cameras are offline');
    expect(tab.list()).toMatch(/Offline since/);
    expect(await activity()).toMatch(/>since \d/);

    // The scheduled check fails. The open page follows by itself.
    context.fake.failNext('GET /v1/devices', 400);
    await context.maintain();
    await tab.check();
    expect(notice().textContent).toContain('Front <Door> was offline when Ring last told us');
    expect(notice().textContent).toContain('this may have changed');
    expect(notice().textContent).not.toMatch(/is offline|records nothing/);
    expect(tab.words()).toContain('Cameras may be offline');
    expect(tab.words()).not.toContain('Cameras are offline');
    expect(tab.glows()).toBe(false);
    expect(tab.list()).toMatch(/Offline from .+, end not known/);
    expect(tab.list()).not.toContain('since');
    expect(await activity()).toMatch(/>from \d.+, end not known/);
    expect(await activity()).not.toMatch(/>since \d/);
    await tab.matchesReload();

    // Ring answers again, and the camera is still off.
    await context.maintain();
    await tab.check();
    expect(notice().textContent).toContain('Front <Door> is offline');
    expect(tab.words()).toContain('Cameras are offline');
    expect(tab.list()).toMatch(/Offline since/);
    expect(await activity()).toMatch(/>since \d/);

    const connection = (await context.stores.connections.get(alice.accountId))!;
    await context.stores.connections.replace(
      { ...connection, status: 'needs_relink', version: connection.version + 1 },
      connection.version,
    );
    await tab.check();
    expect(notice().hasAttribute('hidden')).toBe(true);
    expect(tab.words()).toContain('Ring is signed out');
    expect(tab.list()).toMatch(/Offline from .+, end not known/);
    expect(await activity()).toMatch(/>from \d.+, end not known/);
  });

  /** The chart of the past week, as assistive tech reads it (day first), plus visual checks. */
  async function week(context: Context) {
    const window = new Window();
    window.document.write(await read(context, '/activity'));
    return [...window.document.querySelectorAll('.bar-col')].map((bar) => {
      const sr = bar.querySelector('.sr-only')!;
      const visuals = [...bar.children].filter((part) => part !== sr);
      expect(visuals.every((part) => part.getAttribute('aria-hidden') === 'true')).toBe(true);
      expect(visuals[1]!.classList.contains('bar-fill')).toBe(true);
      return sr.textContent!;
    });
  }

  /** Linked 11 days before `now`: older clips are never kept. */
  async function linkedBefore(now: number) {
    vi.setSystemTime(now - 11 * DAY);
    const context = await linked(false);
    await connectDrive(context);
    vi.setSystemTime(now);
    return context;
  }

  it('draws no chart for a week without clips', async () => {
    const context = await linkedBefore(NOW);
    expect(await week(context)).toEqual([]);
    const page = await read(context, '/activity');
    expect(page).toContain('No clips saved.');
    expect(page).toContain('Nothing yet.');
  });

  it('counts every clip of the past week, on a busy week too', async () => {
    const context = await linkedBefore(NOW);
    const busy = (id: string, time: number, more: Partial<ClipRecord> = {}) =>
      context.stores.clips.add({
        id,
        accountId: alice.accountId,
        deviceId: 'd1',
        kind: 'motion',
        eventTime: time,
        createdAt: time,
        status: 'saved',
        attempts: 0,
        ...more,
      });
    // Dec 25, 3 PM in New York. 40 clips on each of ten days.
    for (let day = 0; day < 10; day++) {
      for (let n = 0; n < 40; n++) await busy(`c${day}-${n}`, NOW - day * DAY - n * 60_000);
    }
    await busy('late', NOW - 6 * DAY, { status: 'not_saved', reason: 'no_recording' });
    await busy('unpaid', NOW, { deviceId: 'd2', status: 'not_saved', reason: 'not_subscribed' });
    await busy('coming', NOW, { status: 'waiting' });
    // Just before and just after midnight between Dec 23 and 24 in New York.
    await busy('before', Date.parse('2026-12-24T04:59:59Z'));
    await busy('after', Date.parse('2026-12-24T05:00:00Z'));

    expect(await week(context)).toEqual([
      'Sat: 40 saved, 1 not saved',
      'Sun: 40 saved',
      'Mon: 40 saved',
      'Tue: 40 saved',
      'Wed: 41 saved',
      'Thu: 41 saved',
      'Fri: 40 saved',
    ]);
    const window = new Window();
    window.document.write(await read(context, '/activity'));
    expect(window.document.querySelectorAll('.rows > li')).toHaveLength(30);
    // The numbers are on the page, not in a hover text that phones and keyboards never show.
    expect(window.document.querySelector('.bar-key')!.textContent).toBe('282 saved 1 not saved');
    expect(window.document.querySelectorAll('.bars [title]')).toHaveLength(0);
  });

  it.each([
    // Clocks go back on Nov 1, 2026, a day of 25 hours, and forward on Mar 14, 2027.
    ['back', '2026-11-02T04:30:00Z', '2026-11-01T04:10:00Z', 'Sun: 1 saved', 'Mon,Tue,Wed,Thu,Fri,Sat,Sun'],
    ['forward', '2027-03-15T04:30:00Z', '2027-03-14T05:10:00Z', 'Sun: 1 saved', 'Tue,Wed,Thu,Fri,Sat,Sun,Mon'],
  ])('shows seven different days when clocks go %s', async (_, now, clip, bar, names) => {
    const context = await linkedBefore(Date.parse(now));
    await context.stores.clips.add({
      id: 'c1',
      accountId: alice.accountId,
      deviceId: 'd1',
      kind: 'motion',
      eventTime: Date.parse(clip),
      createdAt: Date.parse(clip),
      status: 'saved',
      attempts: 0,
    });
    const days = await week(context);
    expect(days.map((day) => day.split(':')[0]).join()).toBe(names);
    expect(days.filter((day) => !day.endsWith(': 0 saved'))).toEqual([bar]);
  });

  it('speaks of two offline cameras in the plural', async () => {
    const context = await linked(false);
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['d1', 'd2'], expiresAt: NOW + 30 * DAY }]);
    await context.maintain();
    await connectDrive(context);
    vi.setSystemTime(NOW + DAY);
    const offline = (deviceId: string) =>
      context.stores.cameras.observe({ accountId: alice.accountId, deviceId, at: NOW + 1000, state: 'offline', source: 'event' });
    await offline('d1');
    expect(await read(context, '/clips')).toContain('It records nothing until it is back. Check its power');
    await offline('d2');
    const both = await read(context, '/clips');
    expect(both).toContain('They record nothing until they are back. Check their power and Wi-Fi.');
    expect(both).not.toContain('It records nothing');
  });

  it('never says saving works while Ring shares no camera', async () => {
    const stopped = async (context: Context, name: string) => {
      const tab = await openClips(context);
      expect(tab.glows(), name).toBe(false);
      expect(tab.words(), name).toContain('No camera to save');
      const hero = tab.document.querySelector('[data-live-poll]')!;
      expect(hero.textContent, name).toContain('Everkeep has no camera from Ring right now.');
      expect(hero.textContent, name).not.toMatch(/Saving new clips|Ready for your first clip/);
      expect(hero.querySelector('a[href="/ring/linked"]')?.textContent, name).toContain('Review cameras');
      return tab;
    };
    const plan = [{ devices: ['d1'], expiresAt: NOW + 30 * DAY }];
    const fresh = async () => {
      const context = setup();
      const cookie = cookieOf(await link(context, alice));
      context.fake.setSubscriptions(alice.accountId, plan);
      return { ...context, cookie };
    };

    // Ring answered: it shares none, for example because all are end-to-end encrypted.
    const none = await fresh();
    none.fake.setDevices(alice.accountId, []);
    await none.maintain();
    await connectDrive(none);
    await stopped(none, 'never shared');
    expect(await read(none, '/ring/linked')).not.toContain('Front Door');

    // The list was never read; only the plan is known.
    const unread = await fresh();
    await unread.billing.reconcile(alice.accountId);
    await connectDrive(unread);
    expect(await unread.stores.cameras.list([alice.accountId])).toEqual([]);
    const tab = await stopped(unread, 'never read');
    // Once Ring shares a camera, the open page says so by itself.
    unread.fake.setDevices(alice.accountId, [{ id: 'd1', name: 'Front Door' }]);
    await unread.maintain();
    await tab.check();
    expect(tab.document.querySelector('[data-live-poll]')!.textContent).toContain('Ready for your first clip');

    // Shared once, all removed later.
    unread.fake.setDevices(alice.accountId, []);
    await unread.maintain();
    await stopped(unread, 'removed later');
  });

  it('leads from an ended plan to its end date and how to restart, and sees the restart', async () => {
    const context = await linked(false);
    await connectDrive(context);
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['d1'], expiresAt: NOW + 2 * DAY }]);
    await context.maintain();
    vi.setSystemTime(NOW + 3 * DAY);
    context.fake.setSubscriptions(alice.accountId, []); // Ring no longer lists it
    await context.maintain();
    const tab = await openClips(context);
    expect(tab.words()).toContain('Your plan ended Dec 27, 2026');
    const check = tab.document.querySelector('[data-live-poll] a[href="/ring/linked"]');
    expect(check?.textContent).toContain('How to restart');

    const ended = await read(context, '/settings');
    expect(ended).toContain('Your plan ended Dec 27, 2026.');
    expect(ended).toContain('Restart your plan in Ring My Apps');
    expect(ended).not.toContain('Change or cancel');

    // Paid again: the page asks Ring, without waiting for a webhook.
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['d1'], expiresAt: NOW + 33 * DAY }]);
    const active = await read(context, '/settings');
    expect(active).toContain('Paid through Jan 27, 2027');
    expect(active).toContain('Change or cancel');
    expect(active).not.toContain('Restart your plan');
  });

  it('shows Settings, and how to start, when there is no plan or Ring does not answer', async () => {
    const context = await linked(false);
    context.fake.setSubscriptions(alice.accountId, []);
    await context.stores.billing.put({ accountId: alice.accountId, coverage: [], updatedAt: NOW });
    context.fake.failNext('GET /v1/accounts/me/subscriptions', 403);
    const page = await read(context, '/settings');
    expect(page).toContain('Plan not confirmed');
    expect(page).toContain('Ring did not answer. Try again in a few minutes.');
    expect(page).toContain('<summary>If you have no plan yet</summary>');
    expect(page).not.toContain('Start your plan');
    expect(page).not.toContain('Ring shows no active plan');
    expect(page).toContain('Change or cancel');
    // Ring answers again.
    expect(await read(context, '/settings')).toContain('Start your plan in the Ring Appstore');
    expect(page).not.toContain('Your plan ended');
  });

  it('puts Google Drive first until it is connected, then lands on Clips', async () => {
    const context = await linked(false);
    const before = await read(context, '/ring/linked');
    expect(before).toContain('<h1>One step left</h1>');
    expect(before.indexOf('Connect Google Drive')).toBeLessThan(before.indexOf('No camera is being saved right now.'));
    expect(before).toContain('<select name="timeZone" data-guess-zone>');
    await connectDrive(context);
    const after = await read(context, '/ring/linked');
    expect(after).toContain('<h1>Your cameras</h1>');
    expect(after).not.toContain('panel todo');
    // The customer's own choice is never replaced by a guess.
    await signDriveOut(context);
    const again = await read(context, '/ring/linked');
    expect(again).toContain('Reconnect Google Drive');
    expect(again).not.toContain('data-guess-zone');
  });

  it('keeps the plain tile when Ring does not give the picture', async () => {
    const context = await linked(false);
    await connectDrive(context);
    await addClip(context, 's1', 'saved');
    const tab = await openClips(context);
    const thumb = tab.document.querySelector('.thumb')!;
    thumb.querySelector('img')!.dispatchEvent(new tab.window.Event('error'));
    expect(thumb.querySelector('img')).toBeNull();
    expect(thumb.querySelector('.tick')).not.toBeNull();
  });

  it('says that Google Drive is full when only the reason for waiting changes', async () => {
    const context = await linked(false);
    await connectDrive(context);
    await addClip(context, 'w1', 'waiting');
    const tab = await openClips(context);
    expect(tab.list()).toContain('Copying');
    expect(tab.glows()).toBe(true);

    const clip = (await context.stores.clips.get('w1'))!;
    await context.stores.clips.update({ ...clip, reason: 'storage_full' });
    await tab.check();
    expect(tab.list()).toContain('Waiting: Google Drive is full');
    expect(tab.list()).not.toContain('Copying');
    expect(tab.words()).toContain('Google Drive is full');
    expect(tab.words()).not.toContain('Copying new clip');
    expect(tab.glows()).toBe(false);
    expect(await read(context, '/settings')).toContain('Full · Free up space today');
    await tab.matchesReload();

    // Space again: it copies again.
    await context.stores.clips.update({ ...clip, reason: undefined });
    await tab.check();
    expect(tab.list()).toContain('Copying');
    expect(tab.glows()).toBe(true);
    await tab.matchesReload();
  });

  it('notices every change that a reload would show, and nothing else', async () => {
    const context = await linked(true);
    await connectDrive(context);
    await addClip(context, 'w1', 'waiting');
    await addClip(context, 'n1', 'not_saved');
    const tab = await openClips(context);
    const change = async (id: string, change: object) =>
      context.stores.clips.update({ ...(await context.stores.clips.get(id))!, ...change });
    const cameras = async (change: object) => {
      const list = await context.stores.cameras.list([alice.accountId]);
      context.fake.setDevices(
        alice.accountId,
        list.map((camera) => ({
          id: camera.deviceId,
          name: camera.name,
          encrypted: camera.encrypted,
          ...(camera.deviceId === 'd1' ? change : {}),
        })),
      );
      await context.maintain();
    };
    const visible: Record<string, () => Promise<unknown>> = {
      'waits for the PC': () => change('w1', { reason: 'waiting_for_pc' }),
      'waits for Ring': () => change('w1', { reason: 'relink_needed' }),
      'another reason for a clip that was not saved': () => change('n1', { reason: 'no_recording' }),
      'a kind of event': () => change('n1', { subType: 'human' }),
      'only part of the clip': () => change('n1', { partial: true }),
      'a camera name': () => cameras({ name: 'Porch' }),
      'the plan covers every camera': async () => {
        context.fake.setSubscriptions(alice.accountId, [
          { devices: ['d1', 'd2'], expiresAt: NOW + 30 * DAY },
        ]);
        await context.maintain();
      },
    };
    for (const [name, happen] of Object.entries(visible)) {
      tab.answers.length = 0;
      await happen();
      await tab.check();
      await tab.check();
      expect(tab.answers, name).toEqual([200, 204]);
      await tab.matchesReload();
    }

    tab.answers.length = 0;
    await change('w1', { attempts: 3 });
    await tab.check();
    expect(tab.answers).toEqual([204]);
  });

  it('shows the offer only while a reload would, and never again once dismissed', async () => {
    const context = await linked(false);
    await connectDrive(context);
    const tab = await openClips(context);
    expect(tab.offer()).toContain('$2.99');

    await signDriveOut(context);
    await tab.check();
    expect(tab.offer()).toBe('');
    await tab.matchesReload();

    const reconnect = async () => {
      const drive = (await context.stores.drive.get(alice.accountId))!;
      await context.stores.drive.put({ ...drive, status: 'active' });
    };
    await reconnect();
    await tab.check();
    expect(tab.offer()).toContain('Garage');

    // The button works on a card that arrived later, and the choice survives every refresh.
    const button = tab.document.querySelector('[data-dismiss-nudge] span') as unknown as {
      click(): void;
    };
    button.click();
    expect(tab.offer()).toBe('');
    await addClip(context, 'w1', 'waiting');
    await tab.check();
    expect(tab.list()).toContain('Copying');
    expect(tab.offer()).toBe('');
    await signDriveOut(context);
    await tab.check();
    await reconnect();
    await tab.check();
    expect(tab.glows()).toBe(true);
    expect(tab.offer()).toBe('');
  });

  it('gives a waiting clip its own look and word in the incident timeline', async () => {
    const context = await linked(false);
    await connectDrive(context);
    const post = (path: string, body: object) =>
      request(context.app)
        .post(path)
        .set('Cookie', context.cookie)
        .set('Origin', ORIGIN)
        .type('form')
        .send(body)
        .expect(303);
    const incident = (await post('/api/incidents', { title: 'Porch' })).headers.location!;
    const attach = async (id: string, status: 'waiting' | 'saved' | 'not_saved') => {
      await addClip(context, id, status);
      const form = await read(context, incident);
      expect(form).toMatch(/<label>Ring clip <select name="clipId">/); // named for screen readers
      await post(`/api${incident}/clips`, { clipId: id });
      return read(context, incident);
    };

    const waiting = await attach('w1', 'waiting');
    expect(waiting).toMatch(/class="lane-seg waiting [^>]*title="Motion. Copying"/);
    expect(waiting).not.toContain('lane-seg unsaved');
    expect(waiting).toContain('Dashed = copying or waiting');
    expect(await attach('n1', 'not_saved')).toContain('lane-seg unsaved');
    expect(waiting).not.toMatch(/1-page|one-page/i);
    const css = (await request(context.app).get('/assets/pine-v4.css')).text;
    expect(css).toMatch(/\.lane-seg\.waiting \{[^}]*dashed/);
  });

  it('wraps a long email address on a phone', async () => {
    const css = (await request(setup().app).get('/assets/pine-v4.css')).text;
    expect(css).toMatch(/^p \{[^}]*overflow-wrap: anywhere;/m);
  });

  it('styles every button', async () => {
    const context = await linked(true);
    const paths = ['/clips', '/incidents', '/settings', '/ring/linked', '/account/delete'];
    for (const path of paths) {
      const buttons = (await read(context, path)).match(/<button[^>]*>/g) ?? [];
      for (const button of buttons) expect(button, path).toContain('class="btn');
    }
    expect(await read(context, '/ring/linked')).toContain('<span>Check Encrypted Shed again</span>');
  });

  it('has an icon for browser tabs', async () => {
    const { app } = setup();
    for (const path of ['/favicon.ico', '/assets/icon.svg']) {
      const icon = await request(app).get(path).expect(200);
      expect(icon.headers['content-type']).toContain('image/svg+xml');
    }
  });
});

describe('Board 006 follow-ups: links and words', () => {
  const read = async (context: Awaited<ReturnType<typeof linked>>, path: string) =>
    (await request(context.app).get(path).set('Cookie', context.cookie).expect(200)).text;

  it('offers email sign-in wherever someone is signed out', async () => {
    const context = setup();
    for (const path of [
      '/clips',
      '/incidents',
      '/activity',
      '/settings',
      '/settings/emails',
      '/help',
      '/onboarding',
      '/ring/linked',
      '/account/delete',
    ]) {
      const res = await request(context.app).get(path).expect(401);
      expect(res.text, path).toContain('href="/auth/sign-in"');
    }
    for (const path of ['/', '/how-it-works']) {
      const res = await request(context.app).get(path).expect(200);
      expect(res.text, path).toContain('href="/auth/sign-in"');
    }
    await request(context.app).get('/auth/sign-in').expect(200);
  });

  it('has one page for email settings, and links to it', async () => {
    const context = await linked(false);
    expect(await read(context, '/settings')).toContain('href="/settings/emails"');
    const old = await request(context.app).get('/alerts').expect(301);
    expect(old.headers.location).toBe('/settings/emails');
    expect(await read(context, '/settings/emails')).toContain('href="/settings"');
  });

  it('uses styled buttons on the sign-in and email settings pages', async () => {
    const context = await linked(false);
    const emailTransport = { send: async () => ({ messageId: 'm1' }) };
    const pages = [
      (await request(setup({ emailTransport }).app).get('/auth/sign-in').expect(200)).text,
      await read(context, '/settings/emails'),
    ];
    for (const text of pages) {
      const buttons = text.match(/<button[^>]*>/g) ?? [];
      expect(buttons.length).toBeGreaterThan(0);
      for (const button of buttons) expect(button).toContain('class="btn');
    }
  });

  it('says why Ring may leave a camera out', async () => {
    const context = await linked(false);
    expect(await read(context, '/help')).toContain(
      'Ring does not share cameras with end-to-end encryption.',
    );
    expect(await read(context, '/ring/linked')).toContain('Is a camera missing here?');
    context.fake.setDevices(alice.accountId, []);
    expect(await read(context, '/ring/linked')).toContain('Ring shared no cameras with Everkeep.');
  });
});

describe('from first opening the app to a paid camera', () => {
  type Context = Awaited<ReturnType<typeof linked>>;
  const read = async (context: Context, path: string) =>
    (await request(context.app).get(path).set('Cookie', context.cookie).expect(200)).text;
  const PRICE = '$2.99 per camera, per month';
  const START = 'find Everkeep in the Ring Appstore and choose your cameras.';
  const SUBSCRIPTIONS = 'GET /v1/accounts/me/subscriptions';

  /** Linked, but Ring knows no plan. */
  async function unpaid(): Promise<Context> {
    const context = setup();
    const cookie = cookieOf(await link(context, alice));
    context.fake.setDevices(alice.accountId, [{ id: 'd1', name: 'Front Door' }]);
    context.fake.setSubscriptions(alice.accountId, []);
    await context.maintain();
    return { ...context, cookie };
  }
  const pay = (context: Context) =>
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['d1'], expiresAt: NOW + 30 * DAY }]);
  async function endPlan(context: Context) {
    context.fake.setSubscriptions(alice.accountId, [{ devices: ['d1'], expiresAt: NOW + 2 * DAY }]);
    await context.maintain();
    vi.setSystemTime(NOW + 3 * DAY);
    context.fake.setSubscriptions(alice.accountId, []);
    await context.maintain();
  }

  it('says the price, who bills and where to start before anyone signs in', async () => {
    const { app } = setup();
    const landing = (await request(app).get('/').expect(200)).text;
    expect(landing).toContain(PRICE);
    expect(landing).toContain('Billed by Ring. Cancel anytime in Ring My Apps.');
    const about = (await request(app).get('/how-it-works').expect(200)).text;
    expect(about).toContain(PRICE);
    const signedOut = (await request(app).get('/ring/linked').expect(401)).text;
    expect(signedOut).toMatch(/class="btn" href="\/auth\/sign-in"/);
    for (const text of [landing, signedOut]) expect(text).toContain(START);
    for (const text of [landing, about, signedOut]) expect(text).not.toMatch(/trial/i);
  });

  it('gives an expired Ring link two ways on', async () => {
    const { app } = setup();
    const { text } = await request(app).get('/ring/link').expect(400);
    expect(text).toContain('Open Everkeep again from the Ring app');
    expect(text).toContain('href="/auth/sign-in"');
  });

  it('leads from linked to paid to Drive, one marked step at a time', async () => {
    const context = await unpaid();
    const start = await read(context, '/ring/linked');
    expect(start).toContain('<h1>Two steps left</h1>');
    expect(start).toContain('✓ Ring linked');
    expect(start).toContain(PRICE);
    for (const step of ['Open the Ring app.', 'Find Everkeep in the Ring Appstore.', 'Choose your cameras.']) {
      expect(start).toContain(`<li>${step}</li>`);
    }
    expect(start).toContain('to your own Google Drive.');
    expect(start).toContain('Not saved.');
    expect(start.indexOf('Start your plan')).toBeLessThan(start.indexOf('Connect Google Drive'));
    expect(start.match(/panel todo/g)).toHaveLength(1);
    expect(start.match(/btn gold/g)).toHaveLength(1);
    expect(start).not.toContain('Checked just now');
    // Nothing was checked yet, so not "again".
    expect(start).toContain('<span>Check my plan</span>');
    expect(start).not.toContain('Check again');
    expect(start).toContain('<h2>Then connect Google Drive</h2>');

    const still = await read(context, '/ring/linked?checked=1');
    expect(still).toContain('Checked just now. Ring shows no active plan yet.');
    expect(still).toContain('<span>Check again</span>');

    // Paid in the Ring app. No webhook came yet: the page asks Ring.
    pay(context);
    const paid = await read(context, '/ring/linked?checked=1');
    expect(paid).toContain('Your plan is active.');
    expect(paid).not.toContain('New clips from cameras in your plan are saved from now on.'); // nowhere to save them yet
    expect(paid).toContain('<h1>One step left</h1>');
    expect(paid).toContain('✓ Paid through Jan 24, 2027');
    expect(paid).not.toContain('Start your plan');
    expect(paid.match(/panel todo/g)).toHaveLength(1);
    expect(paid.match(/btn gold/g)).toHaveLength(1);

    await connectDrive(context);
    const ready = await read(context, '/ring/linked');
    expect(ready).toContain('<h1>Your cameras</h1>');
    expect(ready).toContain('<span>Go to Clips</span>');
    expect(ready).not.toContain('btn gold');
  });

  it('tells a returning customer when the plan ended and how to restart', async () => {
    const context = await linked(false);
    await connectDrive(context);
    await endPlan(context);
    const ended = await read(context, '/ring/linked');
    expect(ended).toContain('Restart your plan');
    expect(ended).toContain('Your plan ended Dec 27, 2026.');
    expect(ended).toContain('<li>Open Ring My Apps in the Ring app.</li><li>Restart your Everkeep plan.</li>');
    // Ring does not say why a plan ended.
    expect(ended).toContain('If a payment failed or your Ring subscription ended, fix that in the Ring app first.');
    expect(ended).not.toContain('Start your plan');
    expect(ended).not.toContain('Go to Clips');
    expect(ended).not.toContain('saved clip'); // there is none

    // What they already have comes before what to do.
    const saveClip = (id: string, eventTime: number) =>
      context.stores.clips.add({
        id, accountId: alice.accountId, deviceId: 'd1', deviceName: 'Front Door', kind: 'motion',
        eventTime, createdAt: eventTime, status: 'saved', attempts: 1,
        saved: { start: eventTime, end: eventTime + 30_000, prerollOffset: null, fileIds: [`drive-${id}`] },
      });
    await saveClip('one', NOW + 60_000);
    for (const path of ['/ring/linked', '/settings']) {
      expect(await read(context, path), path).toContain('Your saved clip stays where it is.');
    }
    await saveClip('two', NOW + DAY);
    for (const path of ['/ring/linked', '/settings']) {
      const text = await read(context, path);
      expect(text.match(/Your 2 saved clips stay where they are\./g), path).toHaveLength(1);
      expect(text.indexOf('Your 2 saved clips'), path).toBeLessThan(text.indexOf('Open Ring My Apps'));
    }

    // Restarted: the check says that it worked, and that nothing else is left to do.
    pay(context);
    const back = await read(context, '/ring/linked?checked=1');
    expect(back).toContain('Your plan is active. New clips from cameras in your plan are saved from now on.');
    expect(back.match(/<span>Go to Clips<\/span>/g)).toHaveLength(1);
    expect(back.indexOf('Go to Clips')).toBeLessThan(back.indexOf('Everkeep is saving '));
    expect(back).not.toContain('Restart your plan');
  });

  it('never says there is no plan when Ring did not answer', async () => {
    for (const path of ['/ring/linked?checked=1', '/settings?checked=1', '/onboarding']) {
      const context = await unpaid();
      context.fake.failNext(SUBSCRIPTIONS, 403);
      const text = await read(context, path);
      expect(text, path).toContain('Ring did not answer');
      expect(text, path).not.toContain('Ring shows no active plan');
    }
  });

  it('answers "Check again" in Settings', async () => {
    const context = await unpaid();
    expect(await read(context, '/settings')).toContain('href="/settings?checked=1"');
    const still = await read(context, '/settings?checked=1');
    expect(still).toContain('Checked just now. Ring shows no active plan yet.');
    expect(still.match(/Ring shows no active plan/g)).toHaveLength(1);
    pay(context);
    const paid = await read(context, '/settings?checked=1');
    expect(paid).toContain('Your plan is active.');
    expect(paid).toContain('Paid through Jan 24, 2027');
    expect(paid).not.toContain('Check again');
  });

  it('keeps an unknown plan unknown on every page after Ring did not answer "Check my plan"', async () => {
    const lapsed = await linked(false);
    await connectDrive(lapsed);
    await endPlan(lapsed);
    for (const [context, ended] of [[await unpaid(), false], [lapsed, true]] as const) {
      // Paid just now, but the webhook did not come and Ring does not answer the check.
      context.fake.setSubscriptions(alice.accountId, [{ devices: ['d1'], expiresAt: NOW + 40 * DAY }]);
      const silent = () => context.fake.failNext(SUBSCRIPTIONS, 403);
      silent();
      const cameras = await read(context, '/ring/linked?checked=1');
      expect(cameras).toContain('<h1>Your cameras</h1>'); // no count of steps that may be done
      expect(cameras).toContain('<h2>Your plan is not confirmed</h2>');
      expect(cameras).toContain('We could not check your plan.');
      const clips = await read(context, '/clips');
      expect(clips).toContain('Plan not confirmed');
      expect(clips).toContain('Ring did not answer.');
      expect(clips).toMatch(/btn gold" href="\/ring\/linked\?checked=1"><span>Check again/);
      silent();
      const settings = await read(context, '/settings');
      expect(settings).toContain('Plan not confirmed');
      for (const [text, page] of [[cameras, '/ring/linked'], [settings, '/settings']] as const) {
        expect(text.match(/Ring did not answer\. Try again in a few minutes\./g), page).toHaveLength(1);
        expect(text, page).toContain('If you already paid, do not pay again.');
        expect(text, page).toMatch(new RegExp(`btn gold" href="${page}\\?checked=1"><span>Check again`));
        // Paying stays closed, and comes after checking again.
        expect(text.indexOf('Check again'), page).toBeLessThan(text.indexOf('<details><summary>If you have'));
        expect(text.indexOf('<details><summary>If you have'), page).toBeLessThan(text.indexOf(PRICE));
        expect(text.includes('Ring last showed a plan that ended Dec 27, 2026.'), page).toBe(ended);
      }
      silent();
      const setupPage = await read(context, '/onboarding');
      expect(setupPage).toContain('Ring did not answer, so your plan is not confirmed.');
      expect(setupPage).toContain('href="/settings?checked=1"><span>Check again');
      for (const text of [cameras, clips, settings, setupPage]) {
        expect(text).not.toMatch(/No active plan|Start your plan|Restart your plan|Your plan ended|Not in your|How to (re)?start/);
      }

      // A later check of only the cameras works. That says nothing about the plan.
      await context.coverage.sync(alice.accountId);
      expect(await read(context, '/clips')).toContain('Plan not confirmed');

      // The recheck finds the plan, and Clips follows.
      expect(await read(context, '/ring/linked?checked=1')).toContain('Your plan is active.');
      expect(await read(context, '/clips')).not.toContain('Plan not confirmed');
    }
  });

  it('says that no camera can be saved before anything about paying', async () => {
    const lapsed = await linked(false);
    await connectDrive(lapsed);
    await endPlan(lapsed);
    for (const [context, ended] of [[await unpaid(), false], [lapsed, true]] as const) {
      const encrypted = [{ id: 'd1', name: 'Front Door', encrypted: true }, { id: 'd2', name: 'Garage', encrypted: true }];
      context.fake.setDevices(alice.accountId, encrypted);
      await context.maintain();
      const WHY = 'Everkeep cannot save any of your cameras while video encryption is on.';
      for (const path of ['/clips', '/settings', '/ring/linked', '/onboarding']) {
        const text = await read(context, path);
        expect(text, path).toContain(WHY);
        // No price, no steps to pay and no button that leads there.
        expect(text, path).not.toMatch(/\$2\.99|Start your plan|Restart your plan|Check my plan|How to (re)?start|Ring Appstore/);
        expect(text.match(/btn gold/g)?.length ?? 0, path).toBeLessThanOrEqual(1);
      }
      const cameras = await read(context, '/ring/linked');
      expect(cameras).toContain('<h1>Your cameras</h1>');
      expect(cameras).toContain('<div class="panel todo"><h2>No camera to save</h2>');
      expect(cameras).toContain('You can keep it on, or change it in the Ring app.');
      expect(cameras.indexOf(WHY)).toBeLessThan(cameras.indexOf('A plan would not save anything now.'));
      expect(cameras.includes('Your plan ended Dec 27, 2026.')).toBe(ended);

      // One camera can be saved: now a plan is worth it.
      context.fake.setDevices(alice.accountId, [{ id: 'd1', name: 'Front Door' }, encrypted[1]!]);
      const check = async () =>
        (await request(context.app).post('/api/cameras/check').set('Cookie', context.cookie)
          .set('Origin', ORIGIN).type('form').send({ accountId: alice.accountId, deviceId: 'd1' }).expect(200)).text;
      if (!ended) {
        // A plan alone would not save it.
        expect(await check()).toContain('First connect Google Drive. Until then, no camera can be saved.');
        await connectDrive(context);
      }
      expect(await check()).toContain('Everkeep can save it with an active plan.');
      const next = await read(context, '/ring/linked');
      expect(next).toContain(ended ? '<h2>Restart your plan</h2>' : '<h2>Start your plan</h2>');
      expect(next).toContain(PRICE);
    }
  });

  it('shows the steps once for two Ring accounts, and says which accounts they are for', async () => {
    const context = await unpaid();
    const second = { accountId: 'account-alice-2', email: alice.email };
    await link(context, second, 'code-2');
    context.fake.setDevices(second.accountId, [{ id: 'e1', name: 'Barn' }, { id: 'e2', name: 'Gate <1>' }]);
    context.fake.setSubscriptions(second.accountId, []);
    await context.maintain();
    const both = await read(context, '/ring/linked');
    expect(both.match(/Find Everkeep in the Ring Appstore/g)).toHaveLength(1);
    expect(both).toContain('<h2>Start your plans</h2>');
    expect(both).toContain('<li>Ring account with Front Door</li><li>Ring account with Barn and Gate &#60;1&#62;</li>');
    expect(both.match(/btn gold/g)).toHaveLength(1);
    // Each Google Drive panel says which account it is for.
    expect(both).toContain('<h2>Then connect Google Drive</h2><p class="sub">For the Ring account with Front Door.</p>');

    // One is paid: only the other one is asked for a plan.
    pay(context);
    const one = await read(context, '/ring/linked?checked=1');
    expect(one).toContain('<h2>Start your plan</h2>\n<p class="sub">For the Ring account with Barn and Gate &#60;1&#62;.</p>');
    expect(one.match(/btn gold/g)).toHaveLength(1);
    expect(one.match(/panel todo/g)).toHaveLength(1);
  });

  it('hides plan actions and unpaid camera lines while Ring is signed out', async () => {
    const signOut = async (context: Context) => {
      context.fake.revokeAccessTokens();
      context.fake.revokeRefreshTokens();
      const connection = (await context.stores.connections.get(alice.accountId))!;
      await context.stores.connections.replace(
        { ...connection, status: 'needs_relink', version: connection.version + 1 },
        connection.version,
      );
    };

    // Unpaid and signed out.
    const fresh = await unpaid();
    await signOut(fresh);
    for (const path of ['/settings', '/settings?checked=1', '/ring/linked', '/ring/linked?checked=1']) {
      const text = await read(fresh, path);
      expect(text, path).toContain('Ring is signed out');
      expect(text, path).toContain('Your plan can be checked after Ring is linked again.');
      expect(text, path).not.toContain('Start your plan');
      expect(text, path).not.toContain('Restart your plan');
      expect(text, path).not.toContain('Check again');
      expect(text, path).not.toContain('Ring did not answer');
      expect(text, path).not.toContain('Not in your plan');
      expect(text, path).not.toContain('Everkeep is saving');
    }

    // Ended plan and signed out: never claim the plan ended when it may have renewed.
    const lapsed = await linked(false);
    await connectDrive(lapsed);
    await endPlan(lapsed);
    await signOut(lapsed);
    for (const path of ['/settings', '/settings?checked=1', '/ring/linked']) {
      const text = await read(lapsed, path);
      expect(text, path).toContain('Ring is signed out');
      expect(text, path).toContain('Your plan can be checked after Ring is linked again.');
      expect(text, path).not.toContain('Your plan ended');
      expect(text, path).not.toContain('Restart your plan');
      expect(text, path).not.toContain('Check again');
      expect(text, path).not.toContain('Not in your plan');
    }
  });

  it('ticks a setup step only when it is really done, and offers one button', async () => {
    const context = await unpaid();
    const setupPage = async () => {
      const text = await read(context, '/onboarding');
      return { text, done: /aria-label="(\d) of 4 steps done"/.exec(text)?.[1], gold: text.match(/btn gold/g)?.length ?? 0 };
    };
    let now = await setupPage();
    expect([now.done, now.gold]).toEqual(['1', 1]);
    expect(now.text).toContain('Three steps left');
    expect(now.text).toContain('How to start');

    pay(context);
    now = await setupPage();
    expect([now.done, now.gold]).toEqual(['2', 1]);
    expect(now.text).toContain('Paid through Jan 24, 2027.');
    expect(now.text).toContain('<span>Connect</span>');

    await connectDrive(context);
    now = await setupPage();
    expect([now.done, now.gold]).toEqual(['3', 1]);
    expect(now.text).toContain('One step left');

    await context.stores.clips.add({
      id: 's1', accountId: alice.accountId, deviceId: 'd1', kind: 'motion', eventTime: NOW, createdAt: NOW,
      status: 'saved', attempts: 0,
    });
    now = await setupPage();
    expect([now.done, now.gold]).toEqual(['4', 0]);
    expect(now.text).toContain('Everkeep is set up');

    const drive = (await context.stores.drive.get(alice.accountId))!;
    await context.stores.drive.put({ ...drive, status: 'needs_reconnect' });
    now = await setupPage();
    expect(now.done).toBe('3');
    expect(now.text).toContain('Google signed Everkeep out.');
    expect(now.text).toContain('<span>Reconnect</span>');

    const connection = (await context.stores.connections.get(alice.accountId))!;
    await context.stores.connections.replace(
      { ...connection, status: 'needs_relink', version: connection.version + 1 },
      connection.version,
    );
    now = await setupPage();
    expect([now.done, now.gold]).toEqual(['2', 0]);
    expect(now.text).toContain('Open Everkeep from the Ring app.');
  });

  it('counts no steps when Ring shares no camera to save, and puts the reason first', async () => {
    const context = await linked(false);
    context.fake.setDevices(alice.accountId, []);
    await context.maintain();
    const cameras = await read(context, '/ring/linked');
    expect(cameras).toContain('<h1>Your cameras</h1>');
    expect(cameras).toContain('Ring shared no cameras with Everkeep.');
    expect(cameras.indexOf('Ring shared no cameras with Everkeep.')).toBeLessThan(
      cameras.indexOf('Connect Google Drive'),
    );
    expect(cameras).not.toContain('btn gold');
    const clips = await read(context, '/clips');
    expect(clips).toContain('No camera to save');
    expect(clips).not.toContain('One step left');
    const setupText = await read(context, '/onboarding');
    expect(setupText).toContain('Everkeep has no camera from Ring right now.');
    expect(setupText).not.toContain('Press your doorbell or walk past a camera');

    // Connected Drive + active plan, still no savable camera: Setup points to Review cameras.
    await connectDrive(context);
    const setupConnected = await read(context, '/onboarding');
    expect(setupConnected).toContain('Review cameras');
    expect(setupConnected).not.toContain('Press your doorbell or walk past a camera');
  });
});
