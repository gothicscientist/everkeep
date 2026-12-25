// Captures the real Everkeep Incidents flow (index, detail, timeline, offline gaps,
// manual MP4 drop-in, Drive disconnected, safe delete, real ZIP export state, and real
// rendered Case Summary PDF) at 320 px, 390 px, and 1280 px.
// Run: node capture.mjs <app checkout> <output folder> [--check] [--scene <pattern, such as '^0[1-4]'>]

import { execFileSync, spawn } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { log } from 'node:console';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { argv, env, exit, platform } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL, URL } from 'node:url';
import { scene as drawScene } from '../pine-v4/parts.mjs';

const args = argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const positional = [];
let sceneFilter = '';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--scene' && args[i + 1]) {
    sceneFilter = args[++i];
  } else if (!args[i].startsWith('--')) {
    positional.push(args[i]);
  }
}
if (!positional[1]) {
  throw new Error('Usage: node capture.mjs <app checkout> <output folder> [--check] [--scene <name>]');
}
const app = resolve(positional[0]);
const out = resolve(positional[1]);
const strictCheck = flags.has('--check');
mkdirSync(out, { recursive: true });

// ---- Freeze clock so every capture is reproducible ----
const RealDate = Date;
let now = RealDate.parse('2026-12-18T19:00:00Z');
globalThis.Date = class extends RealDate {
  constructor(...a) {
    super(...(a.length ? a : [now]));
  }
  static now() {
    return now;
  }
};

const require = createRequire(join(app, 'package.json'));
const { createServer: createVite } = await import(
  pathToFileURL(join(app, 'node_modules/vite/dist/node/index.js'))
);
const request = require('supertest');
const vite = await createVite({
  root: app,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  cacheDir: mkdtempSync(join(tmpdir(), 'everkeep-vite-')),
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true },
});
const { setup, link, ORIGIN } = await vite.ssrLoadModule('/test/helpers/setup.ts');
const { deliver, ringPayload } = await vite.ssrLoadModule('/test/helpers/webhooks.ts');

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
const customer = { accountId: 'ava1.ring.account.sample', email: 'sample@example.com' };
const LONG_CAM = 'BackyardGateCameraNextToTheOldGardenShed1234';
const CAMERAS = [
  { id: 'front', name: 'Front Door' },
  { id: 'drive', name: 'Driveway' },
  { id: 'garage', name: 'Garage' },
  { id: 'side', name: 'Side Gate', encrypted: true },
  { id: 'longcam', name: LONG_CAM },
];
const at = (day, time) => RealDate.parse(`2026-12-${day}T${time}-05:00`);

/** Builds a minimal valid ISO BMFF MP4 buffer for manual upload testing. */
function makeMp4(payload, durationSec = 28, createdMs = at('18', '14:04:00')) {
  const ftyp = Buffer.alloc(20);
  ftyp.writeUInt32BE(20, 0);
  ftyp.write('ftypisom', 4, 'latin1');
  ftyp.writeUInt32BE(512, 12);
  ftyp.write('mp41', 16, 'latin1');

  const mvhd = Buffer.alloc(32);
  mvhd.writeUInt32BE(32, 0);
  mvhd.write('mvhd', 4, 'latin1');
  mvhd[8] = 0;
  const mp4EpochSec = Math.floor(createdMs / 1000) + 2_082_844_800;
  mvhd.writeUInt32BE(mp4EpochSec, 12);
  mvhd.writeUInt32BE(mp4EpochSec, 16);
  mvhd.writeUInt32BE(1000, 20);
  mvhd.writeUInt32BE(durationSec * 1000, 24);

  const moov = Buffer.alloc(8 + mvhd.length);
  moov.writeUInt32BE(moov.length, 0);
  moov.write('moov', 4, 'latin1');
  mvhd.copy(moov, 8);

  const body = Buffer.from(payload, 'utf8');
  const mdat = Buffer.alloc(8 + body.length);
  mdat.writeUInt32BE(mdat.length, 0);
  mdat.write('mdat', 4, 'latin1');
  body.copy(mdat, 8);

  return Buffer.concat([ftyp, moov, mdat]);
}

// ---- Headless Chrome via CDP ----
const profile = mkdtempSync(join(tmpdir(), 'everkeep-inc-cap-'));
const chrome = spawn(
  env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--hide-scrollbars',
    'about:blank',
  ],
  { stdio: 'ignore' },
);
const portFile = join(profile, 'DevToolsActivePort');
for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
await sleep(200);
const [port] = readFileSync(portFile, 'utf8').split('\n');
const target = (await (await globalThis.fetch(`http://127.0.0.1:${port}/json`)).json()).find(
  ({ type }) => type === 'page',
);
const socket = new globalThis.WebSocket(target.webSocketDebuggerUrl);
await new Promise((done) => socket.addEventListener('open', done));
let serial = 0;
const waiting = new Map();
const cspErrors = [];
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  if (message.method === 'Log.entryAdded') {
    const text = message.params?.entry?.text ?? '';
    if (/content security policy|csp/i.test(text)) cspErrors.push(text);
  }
  waiting.get(message.id)?.(message.result);
});
const call = (method, params = {}) =>
  new Promise((done) => {
    waiting.set((serial += 1), done);
    socket.send(JSON.stringify({ id: serial, method, params }));
  });
await call('Log.enable');
const evaluate = async (expression) =>
  (await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result
    ?.value;

/** Generates realistic sample JPEGs using Pine v4 scene art (stamped SAMPLE). */
async function drawSample(name, opts = {}) {
  const photo = drawScene(name, opts).replace(/\.\.\/assets\/([\w-]+\.jpg)/, (_, file) => {
    const jpeg = readFileSync(new URL(`../pine-v4/assets/${file}`, import.meta.url));
    return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  });
  const html = `<!doctype html><style>body{margin:0;width:320px;height:180px;overflow:hidden;position:relative}.scene{display:block;width:320px;height:180px}
    .night{filter:grayscale(1) brightness(.62) contrast(1.15)}b{position:absolute;left:0;right:0;top:0;background:rgb(255 255 255 / .86);color:#052a1c;font:800 32px/42px Arial;text-align:center}</style>${photo}<b>SAMPLE</b>`;
  await call('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 180,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const { frameTree } = await call('Page.getFrameTree');
  await call('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
  await sleep(350);
  const { data } = await call('Page.captureScreenshot', { format: 'jpeg', quality: 86 });
  return Buffer.from(data, 'base64');
}

const samplePics = {
  front: await drawSample('porch', { parcel: true }),
  drive: await drawSample('driveCar'),
};

function attachSamplePictures(fake) {
  const orig = fake.fetch;
  fake.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.hostname !== 'media.ring.test' || url.pathname !== '/image') return orig(input, init);
    const [camera] = (url.searchParams.get('label') ?? '').split('|');
    if (camera === 'garage') {
      // Simulate Ring missing a thumbnail so we verify the plain evergreen fallback tile.
      return new globalThis.Response('not found', { status: 404 });
    }
    const buf = samplePics[camera] ?? samplePics.front;
    return new globalThis.Response(new Uint8Array(buf), {
      status: 200,
      headers: { 'content-type': 'image/jpeg' },
    });
  };
}

/** Renders a real PDF file to PNG(s) using Windows.Data.Pdf (Windows) or pdftoppm (Unix). */
function renderPdfToPngs(pdfPath, prefix) {
  if (platform === 'win32') {
    const script = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($WinRtTask, $ResultType) { $m = $asTaskGeneric.MakeGenericMethod($ResultType); $t = $m.Invoke($null, @($WinRtTask)); $t.Wait(-1) | Out-Null; $t.Result }
$asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
function AwaitAction($WinRtTask) { $t = $asTaskAction.Invoke($null, @($WinRtTask)); $t.Wait(-1) | Out-Null }
[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null
[Windows.Data.Pdf.PdfDocument,Windows.Data.Pdf,ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime] | Out-Null
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync('${pdfPath.replace(/'/g, "''")}')) ([Windows.Storage.StorageFile])
$doc = Await ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
Write-Output $doc.PageCount
for ($i = 0; $i -lt $doc.PageCount; $i++) {
  $page = $doc.GetPage($i)
  $stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  $opts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
  $opts.DestinationWidth = 1224
  AwaitAction ($page.RenderToStreamAsync($stream, $opts))
  $reader = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
  $outPath = '${prefix.replace(/'/g, "''")}-p' + ($i + 1) + '.png'
  $fs = [System.IO.File]::Create($outPath)
  $reader.CopyTo($fs)
  $fs.Close(); $reader.Close(); $stream.Dispose(); $page.Dispose()
}`;
    const pages = Number(
      execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim(),
    );
    return pages;
  }
  execFileSync('pdftoppm', ['-png', '-r', '144', pdfPath, `${prefix}-p`]);
  return 1;
}

/** Creates a signed-in customer with Drive connected (optional) and helper actions. */
async function buildHouse({ driveConnected = true, companion = false } = {}) {
  now = at('18', '13:00:00');
  const ctx = setup({ companion });
  attachSamplePictures(ctx.fake);
  ctx.fake.setDevices(customer.accountId, CAMERAS);
  ctx.fake.setSubscriptions(customer.accountId, [
    { devices: ['front', 'drive', 'garage', 'longcam'], expiresAt: now + 30 * DAY },
  ]);
  const cookie = (await link(ctx, customer)).headers['set-cookie'][0].split(';')[0];
  await ctx.maintain();
  const post = (path, body = {}) =>
    request(ctx.app).post(path).set('Cookie', cookie).set('Origin', ORIGIN).type('form').send(body);

  if (driveConnected) {
    const connect = await post('/api/drive/connect', {
      accountId: customer.accountId,
      timeZone: 'America/New_York',
    }).expect(303);
    ctx.google.addCode('google-code');
    await request(ctx.app)
      .get('/api/drive/callback')
      .set('Cookie', cookie)
      .query({
        state: new URL(connect.headers.location).searchParams.get('state'),
        code: 'google-code',
      })
      .expect(303);
  }

  const send = async (type, attributes) => {
    await deliver(ctx.app, ringPayload({ accountId: customer.accountId, type, attributes })).expect(
      200,
    );
    await ctx.queue.idle();
  };

  let eventSerial = 0;
  const saveClip = async (camera, start, seconds, kind = 'motion', subType) => {
    const end = start + seconds * SECOND;
    now = end + 15 * SECOND;
    ctx.fake.setEvents(camera, [
      { id: `ev-${(eventSerial += 1)}`, type: kind, start, end, preroll: 0 },
    ]);
    await send(kind === 'ding' ? 'button_press' : 'motion_detected', {
      source: camera,
      timestamp: start + 2 * SECOND,
      ...(subType && { sub_type: subType }),
    });
    now += MINUTE;
    await ctx.backup.runDue();
    const clips = await ctx.stores.clips.listByAccount(customer.accountId);
    return clips[0];
  };

  const createIncident = async (title, note = '') => {
    const res = await post('/api/incidents', { title, note }).expect(303);
    return res.headers.location.split('/').pop();
  };

  return { ctx, cookie, post, send, saveClip, createIncident };
}

/** Owner-added manual MP4 clip (Neighbor driveway). */
const uploadOwnerClip = (house, id, fileName) =>
  request(house.ctx.app)
    .post(`/api/incidents/${id}/upload`)
    .set('Cookie', house.cookie)
    .set('Origin', ORIGIN)
    .field('cameraName', 'Neighbor driveway')
    .field('date', '2026-12-18')
    .field('time', '14:04')
    .attach('file', makeMp4('neighbor-driveway-video-bytes', 28), fileName)
    .expect(303);

/** Builds a rich realistic multi-camera incident covering all edge cases. */
async function buildPopulatedIncident(house, { disconnectDriveAfter = false } = {}) {
  const c1 = await house.saveClip('front', at('18', '13:48:10'), 32, 'ding');
  const c2 = await house.saveClip('drive', at('18', '13:51:40'), 44, 'motion', 'vehicle');
  const c3 = await house.saveClip('garage', at('18', '13:58:15'), 26, 'motion', 'human');

  // One unsaved encrypted clip on Side Gate.
  const unsavedId = 'clip-encrypted-side';
  await house.ctx.stores.clips.add({
    id: unsavedId,
    accountId: customer.accountId,
    deviceId: 'side',
    deviceName: 'Side Gate',
    kind: 'motion',
    eventTime: at('18', '13:53:20'),
    createdAt: now,
    status: 'not_saved',
    reason: 'encrypted',
    attempts: 1,
  });

  // One copying / waiting clip on Front Door (shows dashed segment + copying status).
  const waitingId = 'clip-waiting-front';
  await house.ctx.stores.clips.add({
    id: waitingId,
    accountId: customer.accountId,
    deviceId: 'front',
    deviceName: 'Front Door',
    kind: 'motion',
    subType: 'package_delivery',
    eventTime: at('18', '14:06:10'),
    createdAt: now,
    status: 'waiting',
    attempts: 0,
  });

  // One offline gap on the 44-character no-space camera overlapping the window.
  await house.send('device_offline', {
    source: 'longcam',
    source_type: 'devices',
    timestamp: at('18', '13:54:00'),
  });
  await house.send('device_online', {
    source: 'longcam',
    source_type: 'devices',
    timestamp: at('18', '14:02:00'),
  });

  // Extra unattached clips so the "Add a Ring clip" dropdown is realistic too.
  await house.saveClip('front', at('18', '14:15:00'), 20, 'motion', 'human');

  const id = await house.createIncident(
    'Porch parcel taken',
    'Package was delivered at 1:48 PM. White van pulled up on the driveway at 1:51 PM.\nNeighbor shared their driveway angle from 2:04 PM.',
  );
  for (const clipId of [c1.id, c2.id, c3.id, unsavedId, waitingId]) {
    await house.post(`/api/incidents/${id}/clips`, { clipId }).expect(303);
  }

  await uploadOwnerClip(house, id, 'white-van.mp4');

  if (disconnectDriveAfter) {
    await house.ctx.stores.drive.remove(customer.accountId);
  }

  return id;
}

/** A saved file record; Google Drive itself does not hold this file. */
function savedFile(name, start) {
  return {
    start,
    end: start + 30 * SECOND,
    prerollOffset: 0,
    fileIds: [`file-${name}`],
    files: [
      { id: `file-${name}`, name: `${name}.mp4`, bytes: 3_450_000, sha256: 'a7f3c91d'.repeat(8), savedAt: now },
    ],
  };
}

/** Attaches one saved clip that only a PC or NAS holds. */
async function addPcClip(house, id) {
  now += 30 * MINUTE; // after the sign-in
  const clipId = 'pc-only';
  await house.ctx.stores.clips.add({
    id: clipId,
    accountId: customer.accountId,
    deviceId: 'garage',
    deviceName: 'Garage',
    kind: 'motion',
    subType: 'human',
    eventTime: now - 20 * MINUTE,
    createdAt: now,
    status: 'saved',
    attempts: 1,
  });
  await house.ctx.stores.companions.putCopy({
    clipId,
    companionId: 'pc-1',
    accountId: customer.accountId,
    version: 'v1',
    status: 'saved',
    files: [{ bytes: 4_100_000, sha256: 'b'.repeat(64) }],
    at: now,
  });
  await house.post(`/api/incidents/${id}/clips`, { clipId }).expect(303);
}

/** Clicks the real ZIP button and waits for the page to say how it ended. */
const runExport = (state) => ({
  expectState: state,
  afterLoad: `async () => {
    document.querySelector('[data-export-trigger]').click();
    for (let i = 0; i < 80; i++) {
      if (['done', 'partial', 'error'].includes(document.querySelector('.m-case').dataset.state)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
  }`,
});

const scenes = {
  '01-index-empty': async () => {
    const house = await buildHouse();
    return { ...house, path: '/incidents' };
  },
  '02-index-populated': async () => {
    const house = await buildHouse();
    await buildPopulatedIncident(house);
    await house.createIncident('Garage door bumped', 'Left mark near latch.');
    await house.createIncident('BackyardGateIncidentWithAVeryLongUnbrokenTitleToVerifyWrapping');
    return { ...house, path: '/incidents' };
  },
  '03-detail-empty': async () => {
    const house = await buildHouse();
    await house.saveClip('front', at('18', '13:48:10'), 32, 'ding');
    const id = await house.createIncident('Side fence check', '');
    return { ...house, path: `/incidents/${id}` };
  },
  '04-detail-populated': async () => {
    const house = await buildHouse();
    const id = await buildPopulatedIncident(house);
    return { ...house, path: `/incidents/${id}`, pdfId: id };
  },
  '05-detail-drive-disconnected': async () => {
    const house = await buildHouse();
    const id = await buildPopulatedIncident(house, { disconnectDriveAfter: true });
    return { ...house, path: `/incidents/${id}` };
  },
  '06-detail-delete-open': async () => {
    const house = await buildHouse();
    const id = await buildPopulatedIncident(house);
    return {
      ...house,
      path: `/incidents/${id}`,
      afterLoad: `() => {
        const d = document.querySelector('details[data-delete-incident]');
        if (d) { d.open = true; d.scrollIntoView({ block: 'center' }); }
      }`,
    };
  },
  '07-detail-export-done': async () => {
    const house = await buildHouse();
    const id = await buildPopulatedIncident(house);
    return { ...house, path: `/incidents/${id}`, ...runExport('done') };
  },
  '08-detail-long-title-62': async () => {
    const house = await buildHouse();
    const id = await house.createIncident('W'.repeat(62));
    return { ...house, path: `/incidents/${id}` };
  },
  '09-detail-long-title-120': async () => {
    const house = await buildHouse();
    const id = await house.createIncident('BackyardGateIncident'.repeat(6), 'x'.repeat(200));
    return { ...house, path: `/incidents/${id}` };
  },
  '10-detail-close-clips': async () => {
    // Five Front Door clips three minutes apart in a five-hour incident; the middle one is lost.
    const house = await buildHouse();
    const id = await house.createIncident('Van came back');
    const add = async (clip, status, when) => {
      await house.ctx.stores.clips.add({
        id: clip,
        accountId: customer.accountId,
        deviceId: 'front',
        deviceName: 'Front Door',
        kind: 'motion',
        eventTime: when,
        createdAt: now,
        status,
        ...(status === 'not_saved' && { reason: 'encrypted' }),
        attempts: 1,
        ...(status === 'saved' && { saved: savedFile(clip, when) }),
      });
      await house.post(`/api/incidents/${id}/clips`, { clipId: clip }).expect(303);
    };
    now = at('18', '19:00:00');
    await add('first', 'saved', at('18', '13:30:00'));
    for (let i = 0; i < 5; i++) {
      await add(`close-${i}`, i === 2 ? 'not_saved' : 'saved', at('18', '16:00:00') + i * 3 * MINUTE);
    }
    await add('last', 'saved', at('18', '18:30:00'));
    return { ...house, path: `/incidents/${id}`, pdfId: id, expectSegments: ['saved', 'unsaved'] };
  },
  '11-detail-export-partial': async () => {
    // The owner deleted the saved videos in Google Drive; only the owner's MP4 is left.
    const house = await buildHouse();
    const id = await buildPopulatedIncident(house);
    for (const clip of await house.ctx.stores.clips.listByAccount(customer.accountId)) {
      for (const fileId of clip.saved?.fileIds ?? []) house.ctx.google.setFileData(fileId, undefined);
    }
    return { ...house, path: `/incidents/${id}`, ...runExport('partial') };
  },
  '12-detail-only-pc': async () => {
    const house = await buildHouse({ companion: true });
    const id = await house.createIncident('Garage door bumped');
    await addPcClip(house, id);
    return { ...house, path: `/incidents/${id}`, noGoldZip: true };
  },
  '13-index-drive-disconnected': async () => {
    const house = await buildHouse();
    await buildPopulatedIncident(house, { disconnectDriveAfter: true });
    await house.createIncident('Garage door bumped', 'Left mark near latch.');
    return { ...house, path: '/incidents' };
  },
  '14-detail-upload-too-large': async () => {
    const house = await buildHouse();
    const id = await house.createIncident('Side fence check');
    return {
      ...house,
      path: `/incidents/${id}`,
      afterLoad: `() => {
        const picker = document.querySelector('input[data-max-bytes]');
        for (let d = picker.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
        const list = new DataTransfer();
        list.items.add(new File([new Uint8Array(251 * 1024 * 1024)], 'van.mp4', { type: 'video/mp4' }));
        picker.files = list.files;
        picker.dispatchEvent(new Event('change', { bubbles: true }));
        picker.scrollIntoView({ block: 'center' });
      }`,
      expectText: 'This file is 251.00 MB. Choose an MP4 up to 250 MB.',
    };
  },
  '16-detail-upload-damaged': async () => {
    const house = await buildHouse();
    const id = await house.createIncident('Side fence check');
    return {
      ...house,
      path: `/incidents/${id}`,
      afterLoad: `() => {
        const form = document.querySelector('form[data-upload]');
        for (let d = form.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
        form.cameraName.value = 'Neighbor driveway';
        form.date.value = '2026-12-18';
        form.time.value = '13:53';
        const list = new DataTransfer();
        list.items.add(new File(['damaged'], 'van.mp4', { type: 'video/mp4' }));
        form.file.files = list.files;
        form.querySelector('button').click();
      }`,
      expectText: 'We could not read this file as a video. It may be damaged. Use an MP4 file.',
      expectTrue: `(() => {
        const { cameraName, date, time, file } = document.querySelector('form[data-upload]');
        return cameraName.value === 'Neighbor driveway' && date.value === '2026-12-18' &&
          time.value === '13:53' && file.files[0]?.name === 'van.mp4';
      })()`,
    };
  },
  '17-detail-upload-added': async () => {
    const house = await buildHouse();
    const id = await house.createIncident('Side fence check');
    const video = makeMp4('neighbor').toString('base64');
    return {
      ...house,
      path: `/incidents/${id}`,
      afterLoad: `() => {
        const form = document.querySelector('form[data-upload]');
        for (let d = form.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
        form.cameraName.value = 'Neighbor driveway';
        form.date.value = '2026-12-18';
        form.time.value = '13:53';
        const list = new DataTransfer();
        list.items.add(new File([Uint8Array.from(atob('${video}'), (c) => c.charCodeAt(0))], 'van.mp4', { type: 'video/mp4' }));
        form.file.files = list.files;
        form.querySelector('button').click();
      }`,
      expectTrue: `document.querySelector('.thumb.owner') !== null && document.body.innerText.includes('Neighbor driveway')`,
    };
  },
  '15-detail-other-scripts': async () => {
    const house = await buildHouse();
    const id = await house.createIncident('駐車場 van 🚐', 'Van 🚐 at 駐車場 at 1:51 PM.\nNeighbor Zoë saw it too.');
    await house.saveClip('front', at('18', '13:48:10'), 32, 'ding');
    const [clip] = await house.ctx.stores.clips.listByAccount(customer.accountId);
    await house.post(`/api/incidents/${id}/clips`, { clipId: clip.id }).expect(303);
    await uploadOwnerClip(house, id, '駐車場 🚐.mp4');
    return { ...house, path: `/incidents/${id}`, pdfId: id };
  },
};

const SIZES = {
  phone: { width: 390, height: 844 },
  desktop: { width: 1280, height: 860 },
};

const problems = [];

try {
  for (const [name, prepare] of Object.entries(scenes)) {
    if (sceneFilter && !new RegExp(sceneFilter).test(name)) continue;
    const { ctx, cookie, path, afterLoad, pdfId, expectState, expectText, expectTrue, expectSegments, noGoldZip } =
      await prepare();
    const server = createServer((req, res) => {
      req.headers.cookie = cookie;
      // The app accepts forms only from its own address, and here that is a local test port.
      if (req.headers.origin) req.headers.origin = ORIGIN;
      ctx.app(req, res);
    });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    for (const [size, { width, height }] of Object.entries(SIZES)) {
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1.5,
        mobile: width < 700,
      });
      await call('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
      await call('Page.navigate', { url: `${baseUrl}${path}` });
      await sleep(550);
      if (afterLoad) {
        await evaluate(`(${afterLoad})()`);
        await sleep(expectTrue ? 900 : 300);
      }
      if (expectTrue && !(await evaluate(expectTrue))) {
        problems.push(`${name}-${size}: the form did not do its job`);
      }

      const audit = await evaluate(`(() => {
        const scrollW = document.documentElement.scrollWidth;
        const inlineStyles = document.querySelectorAll('[style]').length;
        const inlineHandlers = [...document.querySelectorAll('*')].filter((el) =>
          [...el.attributes].some((a) => a.name.toLowerCase().startsWith('on'))
        ).length;
        const text = document.body.innerText;
        const hasNeighbour = /\\bneighbour/i.test(text);
        const hasCourtReady = /court[-\\s]ready/i.test(text);
        const smallButtons = [...document.querySelectorAll('a.btn, button.btn, summary')]
          .map((el) => {
            const r = el.getBoundingClientRect();
            return { label: el.textContent.trim().slice(0, 40), h: Math.round(r.height), w: Math.round(r.width) };
          })
          .filter((b) => b.w > 0 && b.h > 0 && b.h < 44);
        const brokenImgs = [...document.querySelectorAll('img')].filter((img) => img.complete && img.naturalWidth === 0).length;
        // A timeline block must never lie on a block of another status.
        const segments = [...document.querySelectorAll('.lane-seg')].map((el) => ({
          el, kind: ['unsaved', 'waiting', 'gap', 'owner'].find((k) => el.classList.contains(k)) ?? 'saved',
          box: el.getBoundingClientRect(),
        }));
        const covered = [];
        for (const [i, a] of segments.entries()) for (const b of segments.slice(i + 1)) {
          const across = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
          const down = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
          if (across > 1 && down > 1) covered.push(a.kind + ' and ' + b.kind);
        }
        const smallSegments = innerWidth < 700
          ? segments.filter(({ box }) => box.height < 44 || box.width < 24)
              .map(({ kind, box }) => kind + ' ' + Math.round(box.width) + 'x' + Math.round(box.height))
          : [];
        const british = /\\bgrey\\b/i.test(text);
        const state = document.querySelector('.m-case')?.dataset.state ?? '';
        const goldZip = Boolean(document.querySelector('.btn.gold[data-export-trigger]'));
        const kinds = segments.map(({ kind }) => kind);
        return { scrollW, inlineStyles, inlineHandlers, hasNeighbour, hasCourtReady, smallButtons, brokenImgs, covered, smallSegments, british, state, goldZip, kinds, text };
      })()`);

      if (audit.scrollW > width) {
        problems.push(`${name}-${size}: horizontal overflow (${audit.scrollW}px > ${width}px)`);
      }
      for (const pair of audit.covered) problems.push(`${name}-${size}: timeline blocks overlap (${pair})`);
      for (const small of audit.smallSegments) {
        problems.push(`${name}-${size}: timeline block too small (${small})`);
      }
      if (audit.british) problems.push(`${name}-${size}: British spelling "grey" found`);
      if (expectState && audit.state !== expectState) {
        problems.push(`${name}-${size}: download ended as "${audit.state}", expected "${expectState}"`);
      }
      if (expectText && !audit.text.includes(expectText)) {
        problems.push(`${name}-${size}: text missing: "${expectText}"`);
      }
      for (const kind of expectSegments ?? []) {
        if (!audit.kinds.includes(kind)) problems.push(`${name}-${size}: no ${kind} block on the timeline`);
      }
      if (noGoldZip && audit.goldZip) problems.push(`${name}-${size}: gold ZIP button without videos`);
      // The download sets its progress from app.js, which the page's rules allow.
      if (audit.inlineStyles > 0 && !expectState) {
        problems.push(`${name}-${size}: ${audit.inlineStyles} inline [style] attribute(s)`);
      }
      if (audit.inlineHandlers > 0) {
        problems.push(`${name}-${size}: ${audit.inlineHandlers} inline event handler(s)`);
      }
      if (audit.hasNeighbour) {
        problems.push(`${name}-${size}: British spelling "neighbour" found`);
      }
      if (audit.hasCourtReady) {
        problems.push(`${name}-${size}: banned phrase "court-ready" found`);
      }
      if (audit.brokenImgs > 0) {
        problems.push(`${name}-${size}: ${audit.brokenImgs} broken image(s) left in DOM`);
      }
      if (audit.smallButtons.length > 0) {
        for (const b of audit.smallButtons) {
          problems.push(`${name}-${size}: touch target < 44px ("${b.label}" is ${b.h}px tall)`);
        }
      }

      const fullH = Math.max(height, Math.min(3600, await evaluate('document.documentElement.scrollHeight')));
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height: fullH,
        deviceScaleFactor: 1.5,
        mobile: width < 700,
      });
      await sleep(120);
      const { data } = await call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(out, `${name}-${size}.png`), data, 'base64');
    }

    // Also verify 320 px narrow phone viewport (zero overflow + screenshot for key screen).
    await call('Emulation.setDeviceMetricsOverride', {
      width: 320,
      height: 640,
      deviceScaleFactor: 1.5,
      mobile: true,
    });
    await sleep(150);
    const w320 = await evaluate('document.documentElement.scrollWidth');
    if (w320 > 320) {
      problems.push(`${name}-320: horizontal overflow (${w320}px > 320px)`);
    }
    const small320 = await evaluate(`[...document.querySelectorAll('.lane-seg')]
      .map((el) => el.getBoundingClientRect())
      .filter((box) => box.height < 44 || box.width < 24)
      .map((box) => box.width.toFixed(1) + 'x' + box.height.toFixed(1))`);
    for (const small of small320) problems.push(`${name}-320: timeline block too small (${small})`);
    if (/^(02|04|09|10)-/.test(name)) {
      const fullH320 = Math.max(640, Math.min(3800, await evaluate('document.documentElement.scrollHeight')));
      await call('Emulation.setDeviceMetricsOverride', {
        width: 320,
        height: fullH320,
        deviceScaleFactor: 1.5,
        mobile: true,
      });
      await sleep(120);
      const { data } = await call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(out, `${name}-320.png`), data, 'base64');
    }

    // Export real summary.pdf for the populated incident and render it to PNG!
    if (pdfId) {
      const pdfRes = await request(ctx.app)
        .get(`/incidents/${pdfId}/summary.pdf`)
        .set('Cookie', cookie)
        .buffer(true)
        .parse((res, cb) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      const pdfName = name === '04-detail-populated' ? 'summary' : `summary-${name}`;
      const pdfPath = join(out, `${pdfName}.pdf`);
      writeFileSync(pdfPath, pdfRes.body);
      const pages = renderPdfToPngs(pdfPath, join(out, `${pdfName}-pdf`));
      log(`rendered ${pdfName}.pdf (${pages} page(s))`);
    }

    server.close();
    log(`captured ${name}`);
  }

  // Also capture a realistic multi-page PDF (16 clips) to verify clean pagination.
  if (!sceneFilter || new RegExp(sceneFilter).test('multipage-pdf')) {
    const house = await buildHouse();
    const multiId = await house.createIncident(
      'Overnight multi-camera check',
      '16 motion events across Front Door, Driveway, and backyard gate camera.',
    );
    for (let i = 0; i < 16; i++) {
      const clipId = `multi-clip-${String(i).padStart(2, '0')}`;
      const deviceId = i % 3 === 0 ? 'front' : i % 3 === 1 ? 'drive' : 'longcam';
      const deviceName = i % 3 === 0 ? 'Front Door' : i % 3 === 1 ? 'Driveway' : LONG_CAM;
      await house.ctx.stores.clips.add({
        id: clipId,
        accountId: customer.accountId,
        deviceId,
        deviceName,
        kind: i % 4 === 0 ? 'ding' : 'motion',
        subType: i % 3 === 1 ? 'vehicle' : 'human',
        eventTime: at('18', '13:00:00') + i * 2 * MINUTE,
        createdAt: now,
        status: 'saved',
        attempts: 0,
        saved: {
          start: at('18', '13:00:00') + i * 2 * MINUTE,
          end: at('18', '13:00:00') + i * 2 * MINUTE + 30 * SECOND,
          prerollOffset: 0,
          fileIds: [`file-${i}`],
          files: [
            {
              id: `file-${i}`,
              name: `${deviceName}-clip-${i + 1}.mp4`,
              bytes: 3_450_000 + i * 120_000,
              sha256: `${String(i).padStart(2, '0')}${'a7f3c91d'.repeat(7)}abcdef`,
              savedAt: now,
            },
          ],
        },
      });
      await house.ctx.stores.incidents.addClip(multiId, clipId, customer.accountId, now);
    }
    const pdfRes = await request(house.ctx.app)
      .get(`/incidents/${multiId}/summary.pdf`)
      .set('Cookie', house.cookie)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const multiPdfPath = join(out, 'summary-multipage.pdf');
    writeFileSync(multiPdfPath, pdfRes.body);
    const pages = renderPdfToPngs(multiPdfPath, join(out, 'summary-multipage-pdf'));
    log(`rendered summary-multipage.pdf (${pages} page(s))`);
  }

  for (const err of cspErrors) problems.push(`CSP error: ${err}`);
  for (const problem of problems) log(`PROBLEM: ${problem}`);
  if (problems.length === 0) log('No problems found.');
} finally {
  chrome.kill();
  await vite.close();
}

exit(strictCheck && problems.length ? 1 : 0);
