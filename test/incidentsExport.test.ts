import { readFileSync } from 'node:fs';
import { type HTMLElement, type HTMLInputElement, Window } from 'happy-dom';
import PDFDocument from 'pdfkit';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { layoutLane, type LaneItem, type LaneStatus } from '../src/incidents/lanes.js';
import { markMissing, renderCaseSummaryPdf } from '../src/incidents/pdf.js';
import { buildIncidentTimeline } from '../src/incidents/timeline.js';
import type { ClipRecord } from '../src/store/types.js';
import { link, ORIGIN, setup } from './helpers/setup.js';

const alice = { accountId: 'ava1.ring.account.alice', email: 'alice@example.com' };
const NOW = Date.parse('2026-12-25T20:00:00Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const ZONE = 'America/New_York';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function customer({ drive = true, companion = false } = {}) {
  const context = setup({ companion });
  vi.setSystemTime(NOW - 6 * 60 * MINUTE); // linked before the first clip of any test
  const cookie = (await link(context, alice)).headers['set-cookie']![0]!.split(';')[0]!;
  vi.setSystemTime(NOW);
  context.fake.setDevices(alice.accountId, [{ id: 'd1', name: 'Front Door' }]);
  await context.maintain();
  const post = (path: string, body: object) =>
    request(context.app)
      .post(path)
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .type('form')
      .send(body)
      .expect(303);
  const get = (path: string) => request(context.app).get(path).set('Cookie', cookie);
  if (drive) {
    const res = await post('/api/drive/connect', { accountId: alice.accountId, timeZone: ZONE });
    context.google.addCode('google-code');
    await get('/api/drive/callback')
      .query({
        state: new URL(res.headers.location!).searchParams.get('state')!,
        code: 'google-code',
      })
      .expect(303);
  }
  const incident = (await post('/api/incidents', { title: 'Porch' })).headers.location!;
  const id = incident.split('/').pop()!;

  /** Attaches one clip. `drive` clips point at a file that Google Drive does not have. */
  const attach = async (
    clipId: string,
    where: 'drive' | 'pc' | 'nowhere' | 'waiting' | 'not_saved',
    eventTime = NOW - 5 * MINUTE,
  ) => {
    const status = where === 'waiting' || where === 'not_saved' ? where : 'saved';
    const clip: ClipRecord = {
      id: clipId,
      accountId: alice.accountId,
      deviceId: 'd1',
      deviceName: 'Front Door',
      kind: 'motion',
      eventTime,
      createdAt: NOW,
      status,
      attempts: 0,
      ...(status === 'not_saved' && { reason: 'encrypted' as const }),
      ...(where === 'drive' && {
        saved: {
          start: eventTime,
          end: eventTime + 30 * SECOND,
          prerollOffset: 0,
          fileIds: [`gone-${clipId}`],
          files: [
            {
              id: `gone-${clipId}`,
              name: `${clipId}.mp4`,
              bytes: 10,
              sha256: 'a'.repeat(64),
              savedAt: NOW,
            },
          ],
        },
      }),
    };
    await context.stores.clips.add(clip);
    if (where === 'pc') {
      await context.stores.companions.putCopy({
        clipId,
        companionId: 'pc-1',
        accountId: alice.accountId,
        version: 'v1',
        status: 'saved',
        files: [{ bytes: 4096, sha256: 'b'.repeat(64) }],
        at: NOW,
      });
    }
    expect(await context.stores.incidents.addClip(id, clipId, alice.accountId, NOW)).toBeTruthy();
  };
  const upload = (name: string) =>
    request(context.app)
      .post(`/api${incident}/upload`)
      .set('Cookie', cookie)
      .set('Origin', ORIGIN)
      .field('cameraName', 'Neighbor driveway')
      .field('date', '2026-12-25')
      .field('time', '14:56')
      .attach('file', MP4, name)
      .expect(303);
  return { ...context, cookie, get, incident, id, attach, upload };
}

/** The smallest file that counts as an MP4: `ftyp`, `moov` with `mvhd`, and `mdat`. */
const MP4 = (() => {
  const box = (type: string, body: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(8 + body.length, 0);
    head.write(type, 4, 'latin1');
    return Buffer.concat([head, body]);
  };
  const mvhd = Buffer.alloc(24);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(28_000, 16);
  return Buffer.concat([
    box('ftyp', Buffer.from('isom\0\0\u0002\0mp41', 'latin1')),
    box('moov', box('mvhd', mvhd)),
    box('mdat', Buffer.from('owner video')),
  ]);
})();

/** All words that the PDF draws, in order. */
async function pdfWords(render: () => PromiseLike<unknown>): Promise<string> {
  const text = vi.spyOn(PDFDocument.prototype, 'text').mockClear();
  await render();
  return text.mock.calls.map(([words]) => words).join('\n');
}

describe('incident timeline lanes', () => {
  const clip = (status: LaneStatus, from: number, to = from): LaneItem<string> => ({
    status,
    from,
    to,
    item: `${status} ${from}`,
  });

  it('never lets a block of one status cover another one', () => {
    const statuses: LaneStatus[] = ['gap', 'not_saved', 'waiting', 'saved', 'owner'];
    let seed = 7;
    const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    for (let round = 0; round < 300; round++) {
      const items = Array.from({ length: 1 + Math.floor(random() * 40) }, () => {
        const from = random();
        return clip(statuses[Math.floor(random() * 5)]!, from, from + random() * 0.2);
      });
      for (const size of [{ min: 6, step: 1, reserve: 19 }, { min: 1.5, step: 0.25 }]) {
        const { blocks, rows } = layoutLane(items, size);
        expect(blocks.flatMap((b) => b.items).sort()).toEqual(items.map((i) => i.item).sort());
        expect(rows).toBeLessThanOrEqual(5);
        for (const [i, a] of blocks.entries()) {
          expect(a.left).toBeGreaterThanOrEqual(0);
          expect(a.left + a.width).toBeLessThanOrEqual(100);
          expect(a.width).toBeGreaterThanOrEqual(size.min);
          // Where the narrowest phone draws it, with 44 px as 19% of the lane.
          const drawn = ({ left, width }: typeof a) => {
            const least = size.reserve ?? 0;
            const from = Math.min(left, 100 - least);
            return { from, to: from + Math.max(width, least) };
          };
          for (const b of blocks.slice(i + 1)) {
            const apart = drawn(a).to <= drawn(b).from || drawn(b).to <= drawn(a).from;
            expect(a.row !== b.row || apart).toBe(true);
          }
        }
      }
    }
  });

  it('keeps clips hours apart on a two-day incident as separate blocks', () => {
    const hours = [0, 4, 8, 30, 47];
    const { blocks, rows } = layoutLane(
      hours.map((hour) => clip('saved', hour / 48)),
      { min: 6, step: 1, reserve: 19 },
    );
    expect(blocks.map((b) => b.items.length)).toEqual([1, 1, 1, 1, 1]);
    expect(rows).toBeLessThanOrEqual(3);
  });

  it('keeps the end of a block open when the end of one of its gaps is not known', () => {
    const gap = (from: number, to: number, open: boolean) => ({ ...clip('gap', from, to), open });
    const size = { min: 1, step: 1 };
    const open = (items: LaneItem<string>[]) => layoutLane(items, size).blocks.map((b) => b.open);
    expect(open([gap(0.1, 0.2, false), gap(0.5, 1, true)])).toEqual([false, true]);
    expect(open([gap(0.1, 0.5, false), gap(0.5, 1, true)])).toEqual([true]);
    expect(open([gap(0.1, 0.5, false), clip('saved', 0.7)])).toEqual([false, false]);
  });

  it('has a style for each place that the page can use', () => {
    const css = readFileSync(new URL('../assets/ui/pine-v4.css', import.meta.url), 'utf8');
    for (let i = 0; i <= 94; i++) expect(css).toContain(`.l-${i} { --l: ${i}%; }`);
    expect(css).toContain('left: min(var(--l), 100% - 44px); min-width: 44px;');
    for (let i = 6; i <= 100; i++) expect(css).toContain(`.w-${i} { width: ${i}%; }`);
    for (let i = 2; i <= 5; i++) expect(css).toContain(`.rows-${i} { --rows: ${i}; }`);
    for (let i = 1; i <= 4; i++) expect(css).toContain(`.r-${i} { --r: ${i}; }`);
  });

  it('shows a clip that is not saved between many saved ones', async () => {
    const context = await customer();
    for (let i = 0; i < 28; i++) await context.attach(`s${i}`, 'drive', NOW - (300 - i * 10) * MINUTE);
    await context.attach('lost', 'not_saved', NOW - 157 * MINUTE);
    const page = (await context.get(context.incident).expect(200)).text;
    const track = page.split('class="lane-track')[1]!.split('</div>')[0]!;
    expect(track).toMatch(/^ rows-2"/);
    expect(track).toMatch(/lane-seg l-0 w-\d+" [^>]*title="28 clips, 10:00 AM to 2:30 PM. Saved"[^>]*><b>28<\/b>/);
    expect(track).toMatch(/lane-seg unsaved l-\d+ w-6 r-1"/);
  });
});

describe('what an incident download can hold', () => {
  it('counts the saved videos that the ZIP leaves out, and says it in the PDF', async () => {
    const context = await customer({ companion: true });
    await context.attach('gone', 'drive');
    await context.attach('pc', 'pc');
    await context.attach('lost', 'not_saved'); // never saved, so not left out
    await context.upload('van.mp4');
    let headers: Record<string, string> = {};
    const words = await pdfWords(async () => {
      headers = (await context.get(`${context.incident}/export.zip`).expect(200)).headers;
    });
    expect(headers['everkeep-videos-included']).toBe('1');
    expect(headers['everkeep-videos-left-out']).toBe('2');
    expect(words).toContain('The ZIP with this summary holds 1 of 3 saved videos.');
    expect(words).toContain('File missing from Google Drive at export time');
    expect(words).toContain('Saved on PC or NAS (not in Google Drive)');

    const page = (await context.get(context.incident).expect(200)).text;
    expect(page).toContain('btn gold" data-export-trigger');
    expect(page).toContain('1 clip only on PC/NAS left out of ZIP.');
  });

  it('reports nothing left out when every saved video is in the ZIP', async () => {
    const context = await customer();
    await context.attach('lost', 'not_saved');
    await context.upload('van.mp4');
    let headers: Record<string, string> = {};
    const words = await pdfWords(async () => {
      headers = (await context.get(`${context.incident}/export.zip`).expect(200)).headers;
    });
    expect(headers['everkeep-videos-included']).toBe('1');
    expect(headers['everkeep-videos-left-out']).toBe('0');
    expect(words).not.toContain('The ZIP with this summary');
  });

  it('does not offer a video bundle when the clips are only on a PC or NAS', async () => {
    const context = await customer({ companion: true });
    await context.attach('pc', 'pc');
    const page = (await context.get(context.incident).expect(200)).text;
    expect(page).toContain('Clips only on PC/NAS · PDF only');
    expect(page).not.toContain('btn gold" data-export-trigger');
    expect(page).not.toContain('Plain MP4s');
    expect((await context.get('/incidents')).text).toContain('Not in Drive');

    // Without the PC and NAS program there is no word about a PC.
    const other = await customer();
    await other.attach('nowhere', 'nowhere');
    const plain = (await other.get(other.incident).expect(200)).text;
    expect(plain).toContain('Clips not in Drive · PDF only');
    expect(plain).not.toMatch(/\bPC\b|\bNAS\b/);
    expect(plain).not.toContain('btn gold" data-export-trigger');
  });

  it('does not call an incident ready for export while Google Drive is disconnected', async () => {
    const context = await customer();
    await context.attach('kept', 'drive');
    expect((await context.get('/incidents')).text).toContain('>Ready<');
    await context.stores.drive.remove(alice.accountId);
    const index = (await context.get('/incidents')).text;
    expect(index).not.toContain('>Ready<');
    expect(index).toContain('Drive off');
    const page = (await context.get(context.incident)).text;
    expect(page).toContain('1 fingerprint<');
    expect(page).not.toContain('verified');
  });

  it('states the size limit next to the file field', async () => {
    const context = await customer();
    const page = (await context.get(context.incident)).text;
    expect(page).toContain('One MP4 file, up to 250 MB.');
    expect(page).toContain(`data-max-bytes="${250 * 1024 * 1024}"`);
  });
});

describe('case summary PDF words', () => {
  it('does not say that a gap goes on while Ring cannot tell', async () => {
    const context = await customer();
    await context.attach('c1', 'drive');
    const door = { id: 'd1', name: 'Front Door' };
    await context.stores.cameras.observe({
      accountId: alice.accountId,
      deviceId: 'd1',
      at: NOW - 6 * MINUTE,
      state: 'offline',
      source: 'event',
    });
    context.fake.setDevices(alice.accountId, [{ ...door, offline: true }]);
    await context.maintain();
    const goesOn = 'Front Door offline since 2:54 PM';
    const unknown = 'Front Door offline from 2:54 PM, end not known';
    const says = async (words: string, not: string) => {
      const texts = [
        (await context.get(context.incident).expect(200)).text,
        await pdfWords(() => context.get(`${context.incident}/summary.pdf`).expect(200)),
        await pdfWords(() => context.get(`${context.incident}/export.zip`).expect(200)),
      ];
      // A PDF says when an offline time without an end was true.
      for (const pdf of texts.slice(1)) {
        expect(/Times without an end are as of \w+ \d+, \d{4}, 3:00 PM, when this PDF was made\./.test(pdf)).toBe(
          !words.includes(' to '),
        );
      }
      for (const text of texts) {
        expect(text).toContain(words);
        expect(text).not.toContain(not);
      }
      // The bar on the timeline has its own label.
      expect(texts[0]).toContain(words.replace('Door', 'Door:'));
      expect(texts[0]).not.toContain(not.replace('Door', 'Door:'));
      // The bar fades out, and the key says why, only while the end is not known.
      const open = words === unknown;
      expect(/class="lane-seg gap open /.test(texts[0]!)).toBe(open);
      expect(texts[0]!.includes('End unknown')).toBe(open);
      for (const pdf of texts.slice(1)) {
        expect(pdf.includes('Fading orange = offline, end not known')).toBe(open);
      }
    };
    await says(goesOn, unknown);

    context.fake.failNext('GET /v1/devices', 400);
    await context.maintain();
    await says(unknown, goesOn);

    await context.maintain();
    await says(goesOn, unknown);

    const connection = (await context.stores.connections.get(alice.accountId))!;
    await context.stores.connections.replace(
      { ...connection, status: 'needs_relink', version: connection.version + 1 },
      connection.version,
    );
    await says(unknown, goesOn);

    // A gap that ended is not in doubt.
    await context.stores.cameras.observe({
      accountId: alice.accountId,
      deviceId: 'd1',
      at: NOW - 5 * MINUTE + 20 * SECOND,
      state: 'online',
      source: 'event',
    });
    await says('Front Door offline from 2:54 PM to 2:55 PM', 'end not known');
  });

  it('asks Ring once after a restart before it says that a gap goes on', async () => {
    const context = await customer();
    await context.attach('c1', 'drive');
    await context.stores.cameras.observe({
      accountId: alice.accountId,
      deviceId: 'd1',
      at: NOW - 6 * MINUTE,
      state: 'offline',
      source: 'event',
    });
    const goesOn = 'Front Door offline since 2:54 PM';
    // Back online while Everkeep was restarting, and Ring's message about it was missed.
    context.fake.setDevices(alice.accountId, [{ id: 'd1', name: 'Front Door' }]);
    const { app } = setup(context);
    const get = (path: string) => request(app).get(path).set('Cookie', context.cookie);
    const asked = () => context.fake.calls('GET', '/v1/devices').length;
    const before = asked();
    // Opened together, they share one question to Ring.
    const [page, pdf] = await Promise.all([
      get(context.incident).expect(200),
      pdfWords(() => get(`${context.incident}/summary.pdf`).expect(200)),
      get('/incidents').expect(200),
    ]);
    for (const text of [page.text, pdf]) {
      expect(text).toContain('Front Door offline from 2:54 PM to 3:00 PM');
      expect(text).not.toContain(goesOn);
    }
    expect(asked()).toBe(before + 1);
  });

  it('marks each run of unknown characters once', () => {
    const latin = (codePoint: number) => codePoint < 0x100;
    expect(markMissing('Café\n10:30', latin)).toBe('Café\n10:30');
    expect(markMissing('Van 🚐👨‍👩‍👧 at 駐車場!', latin)).toBe('Van [?] at [?]!');
    expect(markMissing('ok\u200b\ufe0f', latin)).toBe('ok\u200b\ufe0f');
  });

  it('says which characters it could not show, and only then', async () => {
    const context = await customer();
    const coverage = { isCurrent: () => true, checkFirst: async () => undefined };
    await context.upload('駐車場 🚐.mp4');
    const incident = (await context.stores.incidents.get(context.id))!;
    const words = async (note: string) =>
      pdfWords(async () =>
        renderCaseSummaryPdf(
          await buildIncidentTimeline(context.stores, { ...incident, note }, ZONE, NOW, coverage),
        ),
      );
    const marked = await words('Van 🚐 left at 10:30');
    expect(marked).toContain('This PDF cannot show some characters');
    expect(marked).toContain('Van [?] left at 10:30');
    expect(marked).toContain('Characters that this PDF cannot show appear as [?].');
    expect(marked).not.toContain('unedited');
    expect(marked).toContain('[?] [?].mp4');
    expect(marked).not.toMatch(/[🚐駐]/u);
  });

  it('keeps a plain note unedited and lists clips without a video apart', async () => {
    const context = await customer();
    await context.attach('kept', 'drive');
    await context.attach('lost', 'not_saved');
    await context.attach('wait', 'waiting');
    const words = await pdfWords(() => context.get(`${context.incident}/summary.pdf`).expect(200));
    expect(words).toContain('Written by the account owner, unedited.');
    expect(words).not.toContain('cannot show');
    expect(words).not.toMatch(/\bgrey\b/i);
    const [saved, rest] = words
      .split('Clips saved by Everkeep')[1]!
      .split('Clips without a saved video');
    expect(saved).toContain('kept.mp4');
    expect(saved).not.toMatch(/Copying|Not saved/);
    expect(rest).toContain('Copying');
    expect(rest).toContain('Not saved');
  });
});

describe('the download button and file field in the browser', () => {
  /** An incident page with its real script. `answer` stands for what the server sends. */
  async function open(answer?: (url: string) => Response) {
    const context = await customer();
    await context.attach('gone', 'drive');
    await context.upload('van.mp4');
    const window = new Window({ url: `${ORIGIN}${context.incident}` });
    const { document } = window;
    document.write((await context.get(context.incident).expect(200)).text);
    const box = document.querySelector('.m-case') as HTMLElement;
    const seen: string[] = [];
    const zip = document.querySelector('[data-export-trigger]') as HTMLElement;
    const setProperty = zip.style.setProperty.bind(zip.style);
    zip.style.setProperty = (name: string, value: string) => {
      if (name === '--progress') seen.push(value);
      setProperty(name, value);
    };
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:bundle');
    vi.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const fetch = async (url: string) => {
      if (answer) return answer(url);
      const res = await context.get(url).buffer(true).parse((stream, done) => {
        const chunks: Buffer[] = [];
        stream.on('data', (chunk: Buffer) => chunks.push(chunk));
        stream.on('end', () => done(null, Buffer.concat(chunks)));
      });
      return new Response(new Uint8Array(res.body as Buffer), {
        status: res.status,
        headers: res.headers as Record<string, string>,
      });
    };
    const script = readFileSync(new URL('../assets/ui/app.js', import.meta.url), 'utf8');
    const assign = vi.fn();
    const names = ['window', 'document', 'fetch', 'DOMParser', 'HTMLElement', 'HTMLAnchorElement', 'FormData'];
    new Function(...names, script)(
      { setInterval: vi.fn(), location: { href: window.location.href, assign }, localStorage: window.localStorage },
      document,
      fetch,
      window.DOMParser,
      window.HTMLElement,
      window.HTMLAnchorElement,
      window.FormData,
    );
    const status = document.querySelector('[data-export-status]')!;
    const download = async () => {
      document
        .querySelector('[data-export-trigger]')!
        .dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
      await vi.waitFor(() => expect(box.getAttribute('data-state')).not.toBe('packing'));
    };
    const press = (button: { dispatchEvent(event: never): boolean }, keys = {}) =>
      button.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, ...keys }) as never);
    return { window, document, box, zip, status, seen, download, press, assign, context };
  }

  const bundle = (parts: number[], headers: Record<string, string>) => () =>
    new Response(
      new ReadableStream({
        start(controller) {
          for (const size of parts) controller.enqueue(new Uint8Array(size));
          controller.close();
        },
      }),
      { headers: { 'content-length': String(parts.reduce((a, b) => a + b, 0)), ...headers } },
    );

  it('says how many videos the real download left out, and does not call it a clear record', async () => {
    const page = await open();
    await page.download();
    expect(page.box.getAttribute('data-state')).toBe('partial');
    expect(page.status.textContent).toMatch(
      /^Downloaded with 1 of 2 videos \(.+\)\. 1 video was left out\. The PDF says why\.$/,
    );
  });

  it('says so when only the PDF came', async () => {
    const page = await open(
      bundle([10], { 'everkeep-videos-included': '0', 'everkeep-videos-left-out': '3' }),
    );
    await page.download();
    expect(page.box.getAttribute('data-state')).toBe('partial');
    expect(page.status.textContent).toBe(
      'Only the summary PDF was downloaded (10 B). 3 videos were left out. The PDF says why.',
    );
    // No check on the button for a ZIP that misses a video.
    expect(page.zip.hasAttribute('data-get')).toBe(false);
    expect(page.zip.textContent).toBe('Download ZIP');
  });

  it('shows the true share of bytes and a clear record when nothing is missing', async () => {
    const page = await open(
      bundle([2, 48, 50], { 'everkeep-videos-included': '2', 'everkeep-videos-left-out': '0' }),
    );
    await page.download();
    expect(page.seen).toEqual(['0', '0.020', '0.500', '1.000', '1']);
    expect(page.box.getAttribute('data-state')).toBe('done');
    expect(page.status.textContent).toBe('Clear record downloaded (100 B).');
  });

  it('fills the ZIP button while the bytes come, then draws its check only after the last one', async () => {
    let more = (_: Uint8Array | undefined) => {};
    const page = await open(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              more = (bytes) => (bytes ? controller.enqueue(bytes) : controller.close());
            },
          }),
          { headers: { 'content-length': '100' } },
        ),
    );
    const words = () => page.zip.querySelector('.now')?.textContent;
    page.press(page.zip);
    expect(page.zip.getAttribute('data-get')).toBe('busy');
    expect(words()).toBe('Preparing…');
    page.press(page.zip); // a second press does not start again
    more(new Uint8Array(42));
    await vi.waitFor(() => expect(words()).toBe('42%'));
    expect(page.status.textContent).toBe('Downloading case bundle…');
    more(new Uint8Array(58));
    await vi.waitFor(() => expect(words()).toBe('100%'));
    // Every byte is here, but the server has not said that this was the last one.
    expect(page.zip.getAttribute('data-get')).toBe('busy');
    more(undefined);
    await vi.waitFor(() => expect(page.zip.getAttribute('data-get')).toBe('done'));
    expect(words()).toBe('✓Downloaded');
    expect(page.zip.hasAttribute('aria-busy')).toBe(false);
    expect(page.seen).toEqual(['0', '0.420', '1.000', '1']);
  });

  it('gives the summary PDF the same answer, without touching the ZIP', async () => {
    const page = await open();
    const pdf = page.document.querySelector('[data-pdf]')!;
    // A new tab stays the browser's own job.
    page.press(pdf, { ctrlKey: true });
    expect(pdf.hasAttribute('data-get')).toBe(false);
    page.press(pdf);
    await vi.waitFor(() => expect(pdf.getAttribute('data-get')).toBe('done'));
    expect(page.status.textContent).toMatch(/^Summary PDF downloaded \([\d.]+ KB\)\.$/);
    expect(page.status.getAttribute('data-tone')).toBe('ok');
    expect(page.box.getAttribute('data-state')).toBe('idle');
    expect(page.zip.hasAttribute('data-get')).toBe(false);
  });

  it('shows no check when the PDF did not come', async () => {
    const cut = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(5));
      },
      pull: (controller) => controller.error(new Error('cut off')),
    });
    for (const [answer, words] of [
      [() => new Response('', { status: 500 }), 'Download could not finish. Try again.'],
      [() => new Response(cut), 'Download could not finish. Try again.'],
      [() => new Response('', { status: 401 }), 'You are signed out. Sign in again, then download the PDF.'],
    ] as const) {
      const page = await open(answer);
      const pdf = page.document.querySelector('[data-pdf]')!;
      page.press(pdf);
      expect(pdf.getAttribute('data-get')).toBe('busy');
      await vi.waitFor(() => expect(pdf.hasAttribute('data-get')).toBe(false));
      expect(page.status.textContent).toBe(words);
      expect(page.status.getAttribute('data-tone')).toBe('bad');
      expect(pdf.textContent).toBe('Summary PDF');
      expect(URL.createObjectURL).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    }
  });

  it('takes the green ring of the ZIP away when a PDF starts, so a failed PDF never sits inside it', async () => {
    let answer = bundle([10], { 'everkeep-videos-included': '2', 'everkeep-videos-left-out': '0' });
    const page = await open(() => answer());
    await page.download();
    expect(page.box.getAttribute('data-state')).toBe('done');
    answer = () => new Response('', { status: 500 });
    const pdf = page.document.querySelector('[data-pdf]')!;
    page.press(pdf);
    expect(page.box.getAttribute('data-state')).toBe('idle');
    await vi.waitFor(() => expect(page.status.getAttribute('data-tone')).toBe('bad'));
    expect(page.box.getAttribute('data-state')).toBe('idle');
  });

  it('asks for a new sign-in when the session ended', async () => {
    const page = await open(() => new Response('', { status: 401 }));
    await page.download();
    expect(page.box.getAttribute('data-state')).toBe('error');
    expect(page.status.textContent).toBe(
      'You are signed out. Sign in again, then download the bundle.',
    );
    expect(page.status.querySelector('a')!.getAttribute('href')).toBe('/auth/sign-in');
  });

  it('holds back a file that is too large or not an MP4 before the upload', async () => {
    const { window, document } = await open();
    const picker = document.querySelector('input[type="file"]') as HTMLInputElement;
    const note = document.getElementById('upload-limit')!;
    const choose = (file: { name: string; type: string; size: number }) => {
      Object.defineProperty(picker, 'files', { value: [file], configurable: true });
      picker.dispatchEvent(new window.Event('change'));
      return note.textContent;
    };
    const megabyte = 1024 * 1024;
    expect(choose({ name: 'van.mp4', type: 'video/mp4', size: 300 * megabyte })).toBe(
      'This file is 300.00 MB. Choose an MP4 up to 250 MB.',
    );
    expect(picker.validity.customError).toBe(true);
    expect(choose({ name: 'van.mov', type: 'video/quicktime', size: 5 })).toBe(
      'This is not an MP4 file. Choose an MP4.',
    );
    expect(choose({ name: 'van.mp4', type: 'video/mp4', size: 250 * megabyte })).toBe(
      'One MP4 file, up to 250 MB.',
    );
    expect(picker.validity.customError).toBe(false);
    expect(note.classList.contains('bad')).toBe(false);
  });

  /** Fills in the form for an own MP4 and presses the button. */
  async function add(answer: () => Response | Promise<Response>) {
    const calls: string[] = [];
    const page = await open((url) => {
      calls.push(url);
      return answer() as Response;
    });
    const form = page.document.querySelector('form[data-upload]')!;
    const name = form.querySelector('[name="cameraName"]') as HTMLInputElement;
    const note = form.querySelector('[data-upload-status]')!;
    name.value = 'Neighbor driveway';
    const press = () =>
      form.dispatchEvent(new page.window.Event('submit', { bubbles: true, cancelable: true }));
    press();
    return { ...page, form, name, note, press, calls };
  }

  it('shows a refused MP4 in the form and keeps what was typed', async () => {
    const problem = 'We could not read this file as a video. It may be damaged. Use an MP4 file.';
    const page = await add(() => Response.json({ problem }, { status: 400 }));
    await vi.waitFor(() => expect(page.note.textContent).toBe(problem));
    expect(page.note.classList.contains('bad')).toBe(true);
    expect(page.name.value).toBe('Neighbor driveway');
    expect(page.assign).not.toHaveBeenCalled();
    // Changing something takes the old problem away, and the button works again.
    page.name.dispatchEvent(new page.window.Event('input', { bubbles: true }));
    expect(page.note.textContent).toBe('');
    page.press();
    await vi.waitFor(() => expect(page.calls).toHaveLength(2));
  });

  it('sends one MP4 once, then opens the incident', async () => {
    let finish = (_: Response) => {};
    const page = await add(() => new Promise<Response>((resolve) => (finish = resolve)));
    page.press();
    expect(page.calls).toHaveLength(1);
    expect(page.note.textContent).toBe('Adding your clip…');
    const done = new Response('');
    Object.defineProperty(done, 'url', { value: `${ORIGIN}${page.context.incident}` });
    finish(done);
    await vi.waitFor(() =>
      expect(page.assign).toHaveBeenCalledWith(`${ORIGIN}${page.context.incident}`),
    );
  });

  it('says so in the form when the session ended or the answer never came', async () => {
    const signedOut = await add(() => new Response('', { status: 403 }));
    await vi.waitFor(() =>
      expect(signedOut.note.textContent).toBe('You are signed out. Sign in again, then add the clip.'),
    );
    const lost = await add(() => Promise.reject(new TypeError('network')));
    await vi.waitFor(() => expect(lost.note.textContent).toContain('Reload this page to check'));
    expect(lost.name.value).toBe('Neighbor driveway');
  });
});
