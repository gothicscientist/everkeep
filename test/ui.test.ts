import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    .expect(303);
}

describe('Pine v4 Aurora static assets and strict CSP', () => {
  it('serves allowlisted CSS, motion.css, JS and fonts, and blocks traversal', async () => {
    const context = setup();
    const css = await request(context.app).get('/assets/pine-v4.css').expect(200);
    expect(css.headers['content-type']).toContain('text/css');
    expect(css.text).toContain('--pine-950');

    const motion = await request(context.app).get('/assets/motion.css').expect(200);
    expect(motion.text).toContain('prefers-reduced-motion: reduce');
    expect(motion.text).toContain('.is-live');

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
      '/alerts',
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
    expect(pausedClips.text).toContain('Saving is paused');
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
    expect(liveClips.text).toContain('Garage · $2.99 each per month');
    expect(liveClips.text).not.toContain('Encrypted Shed · $2.99');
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
    expect(settings.text).toContain('Cancel in Ring My Apps');

    // Drive-only guard (DEC-005 & Board 003 §9): zero PC or NAS mentions across all pages when companion=false.
    for (const path of [
      '/clips',
      '/activity',
      '/settings',
      '/alerts',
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
    for (const path of ['/settings', '/activity', '/alerts', '/help', '/onboarding', '/api/status']) {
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
