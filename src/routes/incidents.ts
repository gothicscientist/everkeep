/**
 * Incident folders, multi-camera timeline, manual MP4 drop-in (labeled
 * "Added by you"), and one-tap Case Bundle export (ZIP + Case Summary PDF).
 *
 * Zero server-side video retention: owner-supplied MP4s upload directly to the
 * customer's Google Drive, and ZIP exports stream MP4s on demand from Drive.
 */
import { createHash, randomUUID } from 'node:crypto';
import Busboy from 'busboy';
import express, { type Request, Router } from 'express';
import { NoDestinationError } from '../backup/destination.js';
import { safeName } from '../backup/naming.js';
import { DriveError } from '../drive/api.js';
import type { DriveDestination } from '../drive/destination.js';
import { escapeHtml } from '../html.js';
import { inspectMp4 } from '../incidents/mp4.js';
import { renderCaseSummaryPdf } from '../incidents/pdf.js';
import { buildIncidentTimeline, type BundleClipFile } from '../incidents/timeline.js';
import { createZip, type ZipEntry } from '../incidents/zip.js';
import type { Logger } from '../log.js';
import type { Sessions } from '../session.js';
import type { IncidentRecord, RingConnection, Stores } from '../store/types.js';
import { dateAndTime, timeRanges } from '../time.js';
import { DEFAULT_TIME_ZONE, send } from './account.js';
import { clipTick, gapTimes } from './archive.js';

const DEFAULT_MAX_UPLOAD_BYTES = 250 * 1024 * 1024;
const MAX_TITLE_LEN = 120;
const MAX_NOTE_LEN = 8_000;
const MAX_CAMERA_NAME_LEN = 80;

export interface IncidentsRouterDeps {
  sessions: Sessions;
  stores: Stores;
  logger: Logger;
  publicBaseUrl: string;
  drive?: DriveDestination;
  maxUploadBytes?: number;
  now?: () => number;
}

class UploadError extends Error {
  constructor(
    readonly status: number,
    readonly heading: string,
    message: string,
  ) {
    super(message);
    this.name = 'UploadError';
  }
}

interface ParsedUpload {
  fields: Record<string, string>;
  file?: { name: string; data: Buffer };
}

function parseMultipart(req: Request, maxFileBytes: number): Promise<ParsedUpload> {
  const contentType = req.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
    return Promise.reject(new UploadError(400, 'Upload failed', 'Use an MP4 file.'));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err: UploadError) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const fields: Record<string, string> = {};
    let file: { name: string; data: Buffer } | undefined;
    const chunks: Buffer[] = [];
    let fileTooLarge = false;

    let busboy: ReturnType<typeof Busboy>;
    try {
      busboy = Busboy({
        headers: req.headers,
        limits: { files: 1, fields: 10, fieldSize: 8192, fileSize: maxFileBytes },
      });
    } catch {
      fail(new UploadError(400, 'Upload failed', 'Use an MP4 file.'));
      return;
    }

    busboy.on('field', (name, value) => {
      fields[name] = value;
    });

    busboy.on('file', (_fieldName, stream, info) => {
      const filename = info.filename || 'clip.mp4';
      stream.on('data', (chunk: Buffer) => {
        if (!fileTooLarge) chunks.push(chunk);
      });
      stream.on('limit', () => {
        fileTooLarge = true;
        chunks.length = 0;
        stream.resume();
      });
      stream.on('end', () => {
        if (!fileTooLarge) {
          file = { name: filename, data: Buffer.concat(chunks) };
        }
      });
      stream.on('error', () => fail(new UploadError(400, 'Upload failed', 'Upload interrupted.')));
    });

    busboy.on('error', () => fail(new UploadError(400, 'Upload failed', 'Use an MP4 file.')));
    busboy.on('close', () => {
      if (settled) return;
      if (fileTooLarge) {
        fail(
          new UploadError(
            413,
            'File is too large',
            `Choose an MP4 under ${Math.round(maxFileBytes / (1024 * 1024))} MB.`,
          ),
        );
        return;
      }
      settled = true;
      resolve({ fields, file });
    });

    req.pipe(busboy);
  });
}

function cleanTitle(value: unknown): string {
  const text =
    typeof value === 'string'
      ? // eslint-disable-next-line no-control-regex
        value.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, MAX_TITLE_LEN)
      : '';
  return text;
}

function cleanNote(value: unknown): string {
  if (typeof value !== 'string') return '';
  // Preserve owner's wording and line breaks; strip only disallowed control chars.
  // eslint-disable-next-line no-control-regex
  return value.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, MAX_NOTE_LEN);
}

function cleanCameraName(value: unknown): string {
  return typeof value === 'string'
    ? // eslint-disable-next-line no-control-regex
      value.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, MAX_CAMERA_NAME_LEN)
    : '';
}

/** Strictly ASCII filename safe for HTTP Content-Disposition headers. */
function headerFilename(title: string, suffix: string): string {
  const stem = title
    .replace(/[^A-Za-z0-9._ -]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${stem || 'everkeep-case'}${suffix}`;
}

export function incidentsRouter(deps: IncidentsRouterDeps): Router {
  const { sessions, stores, logger, publicBaseUrl, drive } = deps;
  const maxUploadBytes = deps.maxUploadBytes ?? DEFAULT_MAX_UPLOAD_BYTES;
  const now = deps.now ?? Date.now;
  const router = Router();
  const form = express.urlencoded({ extended: false, limit: '32kb' });

  async function signedIn(req: Request) {
    const userId = sessions.read(req);
    return userId ? await stores.users.findById(userId) : undefined;
  }

  function validOrigin(req: Request): boolean {
    return req.get('origin') === publicBaseUrl;
  }

  async function ownAccounts(userId: string): Promise<RingConnection[]> {
    return stores.connections.listByUser(userId);
  }

  async function ownIncident(
    userId: string,
    id: string,
  ): Promise<{ incident: IncidentRecord; connections: RingConnection[] } | undefined> {
    const connections = await ownAccounts(userId);
    const incident = await stores.incidents.get(id);
    if (!incident || !connections.some((c) => c.accountId === incident.accountId)) {
      return undefined;
    }
    return { incident, connections };
  }

  router.get('/incidents', async (req, res) => {
    const user = await signedIn(req);
    if (!user) {
      send(res, 401, 'Not signed in', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const connections = await ownAccounts(user.id);
    const incidents = await stores.incidents.list(connections.map((c) => c.accountId));
    const list =
      incidents.length > 0
        ? `<ul class="rows">${incidents
            .map((item) => {
              const updated = dateAndTime(item.updatedAt, timeZone);
              return `<li><span class="tick" aria-hidden="true">✓</span><div class="grow"><a href="/incidents/${encodeURIComponent(item.id)}">${escapeHtml(item.title)}</a></div><span class="muted">Updated ${updated.date}, ${updated.time}</span></li>`;
            })
            .join('')}</ul>`
        : '<div class="panel"><p>No incident folders yet. Create one to group clips, offline gaps and notes for sharing.</p></div>';

    res.set('Referrer-Policy', 'same-origin');
    send(
      res,
      200,
      'Incidents',
      `<section class="panel">
<p>Group clips from multiple cameras, add your own notes or MP4s, and download a clear record in one tap.</p>
<form class="stack-sm" method="post" action="/api/incidents">
<label>Incident title <input name="title" maxlength="${MAX_TITLE_LEN}" required></label>
<label>Notes <textarea name="note" rows="3" maxlength="${MAX_NOTE_LEN}"></textarea></label>
<div><button class="btn" type="submit"><span>Create incident</span></button></div>
</form>
</section>
${list}
<p class="sub"><a href="/clips">Clips</a> · <a href="/ring/linked">Your cameras</a></p>`,
      { nav: 'incidents' },
    );
  });

  router.post('/api/incidents', form, async (req, res) => {
    const user = await signedIn(req);
    if (!user || !validOrigin(req)) {
      send(res, 403, 'Request refused', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    const title = cleanTitle(req.body?.title);
    if (!title) {
      send(res, 400, 'Title needed', '<p>Enter a short title for this incident.</p><p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    const connections = await ownAccounts(user.id);
    const clipId = typeof req.body?.clipId === 'string' ? req.body.clipId : undefined;
    const clip = clipId ? await stores.clips.get(clipId) : undefined;
    const requestedAccount =
      typeof req.body?.accountId === 'string' ? req.body.accountId : clip?.accountId;
    const connection = requestedAccount
      ? connections.find((c) => c.accountId === requestedAccount)
      : connections[0];
    if (!connection) {
      send(res, 400, 'Account not found', '<p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    const at = now();
    const id = randomUUID();
    const created = await stores.incidents.create({
      id,
      accountId: connection.accountId,
      title,
      note: cleanNote(req.body?.note),
      createdAt: at,
      updatedAt: at,
    });
    if (!created) {
      send(res, 404, 'Account not found', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    if (clip && clip.accountId === connection.accountId) {
      await stores.incidents.addClip(id, clip.id, connection.accountId, at);
    }
    res.redirect(303, `/incidents/${encodeURIComponent(id)}`);
  });

  router.get('/incidents/:id', async (req, res) => {
    const user = await signedIn(req);
    if (!user) {
      send(res, 401, 'Not signed in', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    const found = await ownIncident(user.id, req.params.id);
    if (!found) {
      send(res, 404, 'Incident not found', '<p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    const { incident } = found;
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const timeline = await buildIncidentTimeline(stores, incident, timeZone, now());
    const cameras = (await stores.cameras.list([incident.accountId])).filter((c) => !c.removedAt);
    const recentClips = (await stores.clips.listByAccount(incident.accountId)).slice(0, 50);
    const attachedIds = new Set(timeline.ringClips.map((c) => c.clip.id));
    const availableClips = recentClips.filter((c) => !attachedIds.has(c.id));
    const driveReady = drive ? await drive.ready(incident.accountId) : false;

    const entriesHtml =
      timeline.entries.length > 0
        ? `<ul class="rows">${timeline.entries
            .map((entry) => {
              if (entry.kind === 'gap') {
                return `<li><span class="tick gap" aria-hidden="true">!</span><div class="grow"><strong>Offline gap:</strong> ${escapeHtml(entry.item.cameraName)} offline ${escapeHtml(gapTimes(entry.item.gap, timeZone))}</div></li>`;
              }
              if (entry.kind === 'manual') {
                const { item } = entry;
                const when = dateAndTime(item.eventTime, timeZone);
                return `<li><span class="tick busy" aria-hidden="true">+</span><div class="grow">${when.date}, ${when.time} · <strong>${escapeHtml(item.cameraName)}</strong> · <span class="tag">Added by you</span> · ${escapeHtml(item.manual.fileName)} · SHA-256 ${escapeHtml(item.manual.sha256.slice(0, 12))}…</div>
<form class="inline" method="post" action="/api/incidents/${encodeURIComponent(incident.id)}/manual/${encodeURIComponent(item.manual.id)}/remove"><button class="btn soft sm" type="submit"><span>Remove</span></button></form></li>`;
              }
              const { item } = entry;
              const when = dateAndTime(item.eventTime, timeZone);
              const hash = item.files[0]?.sha256;
              return `<li>${clipTick(item.clip.status)}<div class="grow">${when.date}, ${when.time} · <strong>${escapeHtml(item.cameraName)}</strong> · ${escapeHtml(item.eventLabel)} · ${escapeHtml(item.statusLabel)}${hash ? ` · SHA-256 ${escapeHtml(hash.slice(0, 12))}…` : ''}</div>
<form class="inline" method="post" action="/api/incidents/${encodeURIComponent(incident.id)}/clips/${encodeURIComponent(item.clip.id)}/remove"><button class="btn soft sm" type="submit"><span>Remove</span></button></form></li>`;
            })
            .join('')}</ul>`
        : '<div class="panel"><p>No clips in this incident yet.</p></div>';

    // Visual multi-camera timeline bar (pure CSS classes, zero inline styles).
    let laneBarHtml = '';
    if (
      timeline.cameras.length > 0 &&
      timeline.windowStart !== undefined &&
      timeline.windowEnd !== undefined
    ) {
      const span = Math.max(timeline.windowEnd - timeline.windowStart, 60_000);
      const bucket = (fraction: number, min: number, max: number) =>
        Math.max(min, Math.min(max, Math.round((fraction * 100) / 5) * 5));
      const lanes = timeline.cameras
        .map((lane) => {
          const segs: string[] = [];
          for (const g of timeline.gaps.filter((x) => x.cameraName === lane)) {
            const l = bucket((g.gap.startedAt - timeline.windowStart!) / span, 0, 95);
            const r = bucket(((g.gap.endedAt ?? timeline.windowEnd!) - timeline.windowStart!) / span, l + 5, 100);
            segs.push(`<span class="lane-seg gap l-${l} w-${Math.max(5, r - l)}" title="Offline gap"></span>`);
          }
          for (const c of timeline.ringClips.filter((x) => x.cameraName === lane)) {
            const l = bucket((c.eventTime - timeline.windowStart!) / span, 0, 95);
            const w = bucket(((c.durationSec ?? 30) * 1000) / span, 5, 100 - l);
            const cls = { saved: '', waiting: ' waiting', not_saved: ' unsaved' }[c.clip.status];
            segs.push(`<span class="lane-seg${cls} l-${l} w-${w}" title="${escapeHtml(`${c.eventLabel}. ${c.statusLabel}`)}"></span>`);
          }
          for (const m of timeline.manualClips.filter((x) => x.cameraName === lane)) {
            const l = bucket((m.eventTime - timeline.windowStart!) / span, 0, 95);
            const w = bucket(((m.durationSec ?? 30) * 1000) / span, 5, 100 - l);
            segs.push(`<span class="lane-seg owner l-${l} w-${w}" title="Added by you"></span>`);
          }
          return `<div class="lane-row"><span class="lane-name">${escapeHtml(lane)}</span><div class="lane-track">${segs.join('')}</div></div>`;
        })
        .join('');
      laneBarHtml = `<section class="time-card" aria-label="Multi-camera timeline">
<div class="spread"><h2>Multi-camera timeline</h2><span class="muted">Green = saved · Dashed = copying or waiting · Gold = Added by you · Grey = not saved · Red = offline</span></div>
<div>${lanes}</div>
</section>`;
    }

    const attachForm =
      availableClips.length > 0
        ? `<section class="panel">
<h2>Add a Ring clip</h2>
<form class="filter-bar" method="post" action="/api/incidents/${encodeURIComponent(incident.id)}/clips">
<label>Ring clip <select name="clipId">${availableClips
            .map((clip) => {
              const when = dateAndTime(clip.eventTime, timeZone);
              const label = `${when.date}, ${when.time} — ${clip.deviceName ?? clip.deviceId} (${clip.status})`;
              return `<option value="${escapeHtml(clip.id)}">${escapeHtml(label)}</option>`;
            })
            .join('')}</select></label>
<button class="btn sm" type="submit"><span>Add clip</span></button>
</form>
</section>`
        : '';

    const cameraOptions = cameras
      .map(
        (c) =>
          `<option value="${escapeHtml(c.deviceId)}">${escapeHtml(c.name)}${c.encrypted ? ' (encrypted)' : ''}</option>`,
      )
      .join('');

    const uploadSection = `<section class="panel">
<h2>Add your own MP4 clip</h2>
<p class="sub">For an encrypted camera or a clip from a neighbour. Stored in your Google Drive and marked Added by you.</p>
${
  driveReady
    ? `<form class="stack-sm" method="post" action="/api/incidents/${encodeURIComponent(incident.id)}/upload" enctype="multipart/form-data">
<label>Camera <select name="deviceId"><option value="">Other camera (type name below)</option>${cameraOptions}</select></label>
<label>Or camera name <input name="cameraName" maxlength="${MAX_CAMERA_NAME_LEN}"></label>
<div class="row"><label>Date <input type="date" name="date" required></label> <label>Time <input type="time" name="time" required></label></div>
<label>MP4 file <input type="file" name="file" accept="video/mp4,.mp4" required></label>
<div><button class="btn sm" type="submit"><span>Add clip to incident</span></button></div>
</form>`
    : '<p>Connect Google Drive first to add your own MP4 clips.</p>'
}
</section>`;

    res.set('Referrer-Policy', 'same-origin');
    send(
      res,
      200,
      incident.title,
      `<section class="panel m-case" data-state="idle" data-export-url="/incidents/${encodeURIComponent(incident.id)}/export.zip">
  <div class="row">
    <a class="btn gold" data-export-trigger href="/incidents/${encodeURIComponent(incident.id)}/export.zip"><span>Download case bundle (ZIP)</span></a>
    <a class="btn soft" href="/incidents/${encodeURIComponent(incident.id)}/summary.pdf"><span>Download case summary (PDF)</span></a>
  </div>
  <div class="pack-bar"><div class="bar"></div></div>
  <p class="pack-status" data-export-status>Plain MP4s and a clear SHA-256 summary PDF.</p>
</section>
${laneBarHtml}
<section class="stack-sm">
<h2>Timeline</h2>
${entriesHtml}
${timeline.untrackedCameras.length ? `<p class="sub">Not tracked for offline gaps: ${escapeHtml(timeline.untrackedCameras.join(', '))}.</p>` : ''}
</section>
<section class="panel">
<h2>Notes and title</h2>
<form class="stack-sm" method="post" action="/api/incidents/${encodeURIComponent(incident.id)}">
<label>Title <input name="title" value="${escapeHtml(incident.title)}" maxlength="${MAX_TITLE_LEN}" required></label>
<label>Notes <textarea name="note" rows="4" maxlength="${MAX_NOTE_LEN}">${escapeHtml(incident.note)}</textarea></label>
<div><button class="btn sm" type="submit"><span>Save notes</span></button></div>
</form>
</section>
${attachForm}
${uploadSection}
<form method="post" action="/api/incidents/${encodeURIComponent(incident.id)}/delete">
<button class="btn danger sm" type="submit"><span>Delete incident folder</span></button>
</form>
<p class="sub"><a href="/incidents">All incidents</a> · <a href="/clips">Clips</a></p>`,
      { nav: 'incidents' },
    );
  });

  router.post('/api/incidents/:id', form, async (req, res) => {
    const user = await signedIn(req);
    if (!user || !validOrigin(req)) {
      send(res, 403, 'Request refused', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    const found = await ownIncident(user.id, req.params.id);
    if (!found) {
      send(res, 404, 'Incident not found', '<p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    const title = cleanTitle(req.body?.title);
    if (!title) {
      send(res, 400, 'Title needed', '<p>Enter a short title for this incident.</p>');
      return;
    }
    await stores.incidents.update(found.incident.id, {
      title,
      note: cleanNote(req.body?.note),
      updatedAt: now(),
    });
    res.redirect(303, `/incidents/${encodeURIComponent(found.incident.id)}`);
  });

  router.post('/api/incidents/:id/delete', form, async (req, res) => {
    const user = await signedIn(req);
    if (!user || !validOrigin(req)) {
      send(res, 403, 'Request refused', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    const found = await ownIncident(user.id, req.params.id);
    if (!found) {
      send(res, 404, 'Incident not found', '<p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    await stores.incidents.delete(found.incident.id);
    res.redirect(303, '/incidents');
  });

  router.post('/api/incidents/:id/clips', form, async (req, res) => {
    const user = await signedIn(req);
    if (!user || !validOrigin(req)) {
      send(res, 403, 'Request refused', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    const found = await ownIncident(user.id, req.params.id);
    if (!found) {
      send(res, 404, 'Incident not found', '<p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    const clipId = typeof req.body?.clipId === 'string' ? req.body.clipId : '';
    const ok =
      clipId.length > 0 &&
      (await stores.incidents.addClip(found.incident.id, clipId, found.incident.accountId, now()));
    if (!ok) {
      send(res, 400, 'Clip not found', '<p>That clip does not belong to this account.</p>');
      return;
    }
    res.redirect(303, `/incidents/${encodeURIComponent(found.incident.id)}`);
  });

  router.post('/api/incidents/:id/clips/:clipId/remove', form, async (req, res) => {
    const user = await signedIn(req);
    if (!user || !validOrigin(req)) {
      send(res, 403, 'Request refused', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    const found = await ownIncident(user.id, req.params.id);
    if (!found) {
      send(res, 404, 'Incident not found', '<p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    await stores.incidents.removeClip(found.incident.id, req.params.clipId);
    res.redirect(303, `/incidents/${encodeURIComponent(found.incident.id)}`);
  });

  router.post('/api/incidents/:id/manual/:manualId/remove', form, async (req, res) => {
    const user = await signedIn(req);
    if (!user || !validOrigin(req)) {
      send(res, 403, 'Request refused', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    const found = await ownIncident(user.id, req.params.id);
    if (!found) {
      send(res, 404, 'Incident not found', '<p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    await stores.incidents.removeManualClip(found.incident.id, req.params.manualId);
    res.redirect(303, `/incidents/${encodeURIComponent(found.incident.id)}`);
  });

  router.post('/api/incidents/:id/upload', async (req, res) => {
    const user = await signedIn(req);
    if (!user || !validOrigin(req)) {
      send(res, 403, 'Request refused', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    const found = await ownIncident(user.id, req.params.id);
    if (!found) {
      send(res, 404, 'Incident not found', '<p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    const { incident } = found;
    const back = `<p><a href="/incidents/${encodeURIComponent(incident.id)}">Back to incident</a></p>`;

    let parsed: ParsedUpload;
    try {
      parsed = await parseMultipart(req, maxUploadBytes);
    } catch (error) {
      if (error instanceof UploadError) {
        send(res, error.status, error.heading, `<p>${escapeHtml(error.message)}</p>${back}`);
        return;
      }
      throw error;
    }

    if (!parsed.file || parsed.file.data.length === 0) {
      send(res, 400, 'Upload failed', `<p>Use an MP4 file.</p>${back}`);
      return;
    }
    const info = inspectMp4(parsed.file.data);
    if (!info) {
      send(res, 400, 'Not an MP4 file', `<p>Use an MP4 file.</p>${back}`);
      return;
    }

    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const date = (parsed.fields.date ?? '').trim();
    const time = (parsed.fields.time ?? '').trim();
    const ranges =
      date && time ? timeRanges({ from: date, fromTime: time, to: date, toTime: time }, timeZone) : undefined;
    if (!ranges || ranges.length === 0) {
      send(res, 400, 'Check the date and time', `<p>Enter a valid date and time for this clip.</p>${back}`);
      return;
    }
    const eventTime = ranges[0]!.from;

    const cameras = await stores.cameras.list([incident.accountId]);
    const pickedId = (parsed.fields.deviceId ?? '').trim();
    const picked = pickedId ? cameras.find((c) => c.deviceId === pickedId) : undefined;
    if (pickedId && !picked) {
      send(res, 400, 'Camera not found', `<p>Pick one of your cameras or enter a camera name.</p>${back}`);
      return;
    }
    const typedName = cleanCameraName(parsed.fields.cameraName);
    const cameraName = picked?.name ?? typedName;
    if (!cameraName) {
      send(res, 400, 'Camera name needed', `<p>Pick a camera or enter a camera name.</p>${back}`);
      return;
    }

    if (!drive || !(await drive.ready(incident.accountId))) {
      send(
        res,
        400,
        'Google Drive not connected',
        `<p>Connect Google Drive before adding a clip.</p>${back}`,
      );
      return;
    }

    const manualId = randomUUID();
    const base = safeName(parsed.file.name.replace(/\.mp4$/i, ''), 'clip');
    const fileName = `${base}.mp4`;
    const createdAt = now();

    let driveFileId: string;
    let saved = false;
    try {
      await stores.watchErasures(async (watch) => {
        driveFileId = await drive.save(incident.accountId, {
          folders: [
            { key: 'manual:root', name: 'Added clips' },
            { key: `manual:day:${date}`, name: date },
          ],
          name: `${safeName(cameraName, 'Camera')} ${time.replace(':', '-')} ${fileName}`,
          key: `manual:${manualId}:${info.sha256}`,
          data: parsed.file!.data,
        });
        if (watch.erased(incident.accountId)) {
          await drive.remove(incident.accountId, driveFileId).catch(() => {});
          return;
        }
        saved = await stores.incidents.addManualClip({
          id: manualId,
          incidentId: incident.id,
          accountId: incident.accountId,
          deviceId: picked?.deviceId,
          cameraName,
          eventTime,
          durationSec: info.durationSec,
          fileName,
          bytes: info.bytes,
          sha256: info.sha256,
          driveFileId,
          createdAt,
        });
        if (!saved) {
          await drive.remove(incident.accountId, driveFileId).catch(() => {});
        }
      });
    } catch (error) {
      if (error instanceof NoDestinationError) {
        send(
          res,
          400,
          'Google Drive not connected',
          `<p>Connect Google Drive before adding a clip.</p>${back}`,
        );
        return;
      }
      if (error instanceof DriveError) {
        logger.error('manual clip upload failed', {
          accountId: incident.accountId,
          status: error.httpStatus,
        });
        const msg = error.storageFull
          ? 'Google Drive is full. Free up space and try again.'
          : 'Google Drive could not save that file right now. Try again in a moment.';
        send(res, 502, 'Upload failed', `<p>${msg}</p>${back}`);
        return;
      }
      throw error;
    }

    if (!saved) {
      send(res, 404, 'Incident not found', '<p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    res.redirect(303, `/incidents/${encodeURIComponent(incident.id)}`);
  });

  router.get('/incidents/:id/summary.pdf', async (req, res) => {
    const user = await signedIn(req);
    if (!user) {
      send(res, 401, 'Not signed in', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    const found = await ownIncident(user.id, req.params.id);
    if (!found) {
      send(res, 404, 'Incident not found', '<p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const timeline = await buildIncidentTimeline(stores, found.incident, timeZone, now());
    const pdf = await renderCaseSummaryPdf(timeline);
    const filename = headerFilename(found.incident.title, '-summary.pdf');
    res
      .status(200)
      .set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      .send(pdf);
  });

  router.get('/incidents/:id/export.zip', async (req, res) => {
    const user = await signedIn(req);
    if (!user) {
      send(res, 401, 'Not signed in', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    const found = await ownIncident(user.id, req.params.id);
    if (!found) {
      send(res, 404, 'Incident not found', '<p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    const { incident } = found;
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const timeline = await buildIncidentTimeline(stores, incident, timeZone, now());
    const videoEntries: ZipEntry[] = [];
    const driveReady = drive ? await drive.ready(incident.accountId) : false;

    async function fetchForBundle(file: BundleClipFile, fallbackTime: number) {
      if (!file.driveFileId) return;
      if (!drive || !driveReady) {
        file.exportNote = 'Google Drive not connected at export time';
        return;
      }
      try {
        const data = await drive.download(incident.accountId, file.driveFileId);
        if (!data) {
          file.exportNote = 'File missing from Google Drive at export time';
          return;
        }
        const actualHash = createHash('sha256').update(data).digest('hex');
        if (file.sha256 && actualHash !== file.sha256) {
          file.exportNote = 'Warning: Google Drive copy no longer matches save-time SHA-256';
        }
        if (file.bytes === undefined) file.bytes = data.length;
        videoEntries.push({
          name: file.bundleName,
          data,
          mtime: file.savedAt ?? fallbackTime,
        });
      } catch (error) {
        if (error instanceof NoDestinationError || error instanceof DriveError) {
          file.exportNote = 'Google Drive unavailable at export time';
          logger.error('case export download failed', {
            accountId: incident.accountId,
            error: error.name,
          });
          return;
        }
        throw error;
      }
    }

    for (const item of timeline.ringClips) {
      for (const file of item.files) {
        await fetchForBundle(file, item.eventTime);
      }
    }
    for (const item of timeline.manualClips) {
      await fetchForBundle(item.file, item.eventTime);
    }

    const pdf = await renderCaseSummaryPdf(timeline);
    const zip = createZip([
      { name: 'case-summary.pdf', data: pdf, mtime: timeline.preparedAt },
      ...videoEntries,
    ]);
    const filename = headerFilename(incident.title, '-bundle.zip');
    res
      .status(200)
      .set({
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      .send(zip);
  });

  return router;
}
