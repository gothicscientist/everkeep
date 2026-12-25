/**
 * Incident folders, multi-camera timeline, manual MP4 drop-in (labeled
 * "Added by you"), and one-tap Case Bundle export (ZIP + Case Summary PDF).
 *
 * Zero server-side video retention: owner-supplied MP4s upload directly to the
 * customer's Google Drive, and ZIP exports stream MP4s on demand from Drive.
 */
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { crc32 } from 'node:zlib';
import Busboy from 'busboy';
import express, { type Request, Router } from 'express';
import type { Coverage } from '../backup/coverage.js';
import { NoDestinationError } from '../backup/destination.js';
import { createMemoryBudget } from '../backup/memoryBudget.js';
import { safeName } from '../backup/naming.js';
import { DriveError } from '../drive/api.js';
import type { DriveDestination } from '../drive/destination.js';
import { escapeHtml } from '../html.js';
import { bundleVideos } from '../incidents/bundle.js';
import { layoutLane, type LaneItem, type LaneStatus } from '../incidents/lanes.js';
import { inspectMp4 } from '../incidents/mp4.js';
import { renderCaseSummaryPdf } from '../incidents/pdf.js';
import {
  buildIncidentTimeline,
  endNotKnown,
  exportState,
  notInDrive,
} from '../incidents/timeline.js';
import { streamZip, ZipContentError } from '../incidents/zip.js';
import type { Logger } from '../log.js';
import type { Sessions } from '../session.js';
import type {
  CameraRecord,
  ClipRecord,
  IncidentRecord,
  RingConnection,
  Stores,
} from '../store/types.js';
import { dateAndTime, timeRanges } from '../time.js';
import { DEFAULT_TIME_ZONE, send, SIGN_IN } from './account.js';
import { clipTick, clipType, gapTimes, RING_KEEPS_MS } from './archive.js';

const DEFAULT_MAX_UPLOAD_BYTES = 250 * 1024 * 1024;
/** For uploads alone, so that they can never hold up the saving of Ring clips. */
const UPLOAD_MEMORY_BUDGET = 512 * 1024 * 1024;
const MAX_TITLE_LEN = 120;
const MAX_NOTE_LEN = 8_000;
const MAX_CAMERA_NAME_LEN = 80;

const CLIP_OPTION_STATUS: Record<ClipRecord['status'], string> = {
  saved: 'Saved',
  waiting: 'Copying',
  not_saved: 'Not saved',
};

/** CSS class and plain word for each kind of block on the timeline. */
const LANE_LOOK: Record<LaneStatus, { cls: string; word: string }> = {
  saved: { cls: '', word: 'Saved' },
  waiting: { cls: ' waiting', word: 'Copying' },
  not_saved: { cls: ' unsaved', word: 'Not saved' },
  owner: { cls: ' owner', word: 'Added by you' },
  gap: { cls: ' gap', word: 'Offline' },
};

export interface IncidentsRouterDeps {
  sessions: Sessions;
  stores: Stores;
  logger: Logger;
  publicBaseUrl: string;
  drive?: DriveDestination;
  /** The PC and NAS program is switched on. */
  pc?: boolean;
  coverage: Pick<Coverage, 'isCurrent' | 'checkFirst'>;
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

/** The most video that a request can hold. The form around it makes this a little high. */
function uploadSize(req: Request, maxFileBytes: number): number {
  const declared = Number(req.get('content-length'));
  return Number.isInteger(declared) && declared > 0 ? Math.min(declared, maxFileBytes) : maxFileBytes;
}

function parseMultipart(req: Request, maxFileBytes: number): Promise<ParsedUpload> {
  const contentType = req.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
    return Promise.reject(new UploadError(400, 'Upload failed', 'Use an MP4 file.'));
  }
  // It may have waited for its turn, and a request that is gone sends no more events.
  if (req.destroyed) {
    return Promise.reject(new UploadError(400, 'Upload failed', 'Upload interrupted.'));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let busboy: ReturnType<typeof Busboy> | undefined;
    const cleanup = () => {
      req.off('aborted', onAbort);
      req.off('error', onAbort);
    };
    const fail = (err: UploadError) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const onAbort = () => {
      if (busboy) {
        req.unpipe(busboy);
        busboy.destroy();
      }
      fail(new UploadError(400, 'Upload failed', 'Upload interrupted.'));
    };

    const fields: Record<string, string> = {};
    let file: { name: string; data: Buffer } | undefined;
    let fileTooLarge = false;

    try {
      busboy = Busboy({
        headers: req.headers,
        defParamCharset: 'utf8', // browsers send file names as UTF-8; the default garbles them
        limits: { files: 1, fields: 10, fieldSize: 8192, fileSize: maxFileBytes },
      });
    } catch {
      fail(new UploadError(400, 'Upload failed', 'Use an MP4 file.'));
      return;
    }

    req.on('aborted', onAbort);
    req.on('error', onAbort);

    busboy.on('field', (name, value) => {
      fields[name] = value;
    });

    busboy.on('file', (_fieldName, stream, info) => {
      const filename = info.filename || 'clip.mp4';
      // Straight to its final place: joining pieces would need the memory of the video twice.
      const data = Buffer.allocUnsafeSlow(uploadSize(req, maxFileBytes));
      let received = 0;
      stream.on('data', (chunk: Buffer) => {
        received += chunk.copy(data, received);
      });
      stream.on('limit', () => {
        fileTooLarge = true;
        stream.resume();
      });
      stream.on('end', () => {
        // Never past what arrived: the rest of the memory was not cleared.
        if (!fileTooLarge) file = { name: filename, data: data.subarray(0, received) };
      });
      stream.on('error', () => fail(new UploadError(400, 'Upload failed', 'Upload interrupted.')));
    });

    busboy.on('error', () => fail(new UploadError(400, 'Upload failed', 'Use an MP4 file.')));
    busboy.on('close', () => {
      if (settled) return;
      cleanup();
      if (fileTooLarge) {
        fail(
          new UploadError(
            413,
            'File is too large',
            `Choose an MP4 under ${megabytes(maxFileBytes)}.`,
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

function formatDuration(sec?: number): string {
  if (sec === undefined) return '';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function formatBytes(bytes?: number): string {
  if (bytes === undefined) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function megabytes(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Matches archive.ts: Ring serves thumbnails only for readable clips within 180 days. */
function hasClipPicture(clip: ClipRecord, camera: CameraRecord | undefined, at: number): boolean {
  return (
    clip.status !== 'not_saved' &&
    clip.eventTime > at - RING_KEEPS_MS &&
    camera !== undefined &&
    !camera.removedAt &&
    camera.encrypted !== true
  );
}

function newIncidentForm(buttonLabel: string): string {
  return `<form class="stack-sm" method="post" action="/api/incidents">
<label>Incident title <input name="title" maxlength="${MAX_TITLE_LEN}" placeholder="e.g. Porch parcel taken" required></label>
<label>Notes (optional) <textarea name="note" rows="3" maxlength="${MAX_NOTE_LEN}" placeholder="What happened and when"></textarea></label>
<button class="btn" type="submit"><span>${buttonLabel}</span></button>
</form>`;
}

export function incidentsRouter(deps: IncidentsRouterDeps): Router {
  const { sessions, stores, logger, publicBaseUrl, drive } = deps;
  const pcEnabled = deps.pc ?? false;
  const maxUploadBytes = deps.maxUploadBytes ?? DEFAULT_MAX_UPLOAD_BYTES;
  const inUploadBudget = createMemoryBudget(UPLOAD_MEMORY_BUDGET);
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
      send(res, 401, 'Not signed in', SIGN_IN);
      return;
    }
    const at = now();
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const connections = await ownAccounts(user.id);
    const incidents = await stores.incidents.list(connections.map((c) => c.accountId));

    let body: string;
    if (incidents.length === 0) {
      body = `<div class="inc-page stack">
<section class="panel inc-empty">
  <div class="stack-sm">
    <h2>No incidents yet</h2>
    <p class="sub">Group clips from multiple cameras, add your own notes or MP4s, and download a clear record in one tap.</p>
  </div>
  ${newIncidentForm('Create incident')}
</section>
<p class="clip-links"><a href="/clips">Clips</a><a href="/ring/linked">Your cameras</a></p>
</div>`;
    } else {
      const summaries = await Promise.all(
        incidents.map(async (item) => ({
          item,
          timeline: await buildIncidentTimeline(stores, item, timeZone, at, deps.coverage),
        })),
      );
      const driveReady = new Map(
        await Promise.all(
          [...new Set(incidents.map((item) => item.accountId))].map(
            async (id) => [id, drive ? await drive.ready(id) : false] as const,
          ),
        ),
      );
      const cards = summaries
        .map(({ item, timeline }) => {
          const totalClips = timeline.ringClips.length + timeline.manualClips.length;
          const cameraCount = timeline.cameras.length;
          const gapCount = timeline.gaps.length;
          const updated = dateAndTime(item.updatedAt, timeZone);

          const statusChip = {
            ready: '<span class="chip">Export ready</span>',
            drive_off:
              '<span class="chip warn"><span aria-hidden="true">!</span>&nbsp;Google Drive disconnected</span>',
            elsewhere: '<span class="chip off">Not in Google Drive</span>',
            none_saved: '<span class="chip off">No saved clips yet</span>',
            empty: '<span class="chip off">Empty</span>',
          }[exportState(timeline, driveReady.get(item.accountId) ?? false)];

          const metaParts: string[] = [];
          if (totalClips > 0) {
            metaParts.push(`<span>${plural(totalClips, 'clip', 'clips')}</span>`);
            metaParts.push(`<span>${plural(cameraCount, 'camera', 'cameras')}</span>`);
          } else {
            metaParts.push('<span>No clips yet</span>');
          }
          if (gapCount > 0) {
            metaParts.push(
              `<span class="inc-gap-inline"><span aria-hidden="true">!</span> ${plural(gapCount, 'offline gap', 'offline gaps')}</span>`,
            );
          }
          metaParts.push(`<span>Updated ${updated.date}</span>`);

          const noteLine = item.note.trim().split('\n')[0] ?? '';
          const noteHtml = noteLine
            ? `<p class="inc-note-preview">${escapeHtml(noteLine)}</p>`
            : '';

          return `<li class="inc-card">
  <div class="inc-card-head">
    <a class="inc-card-title" href="/incidents/${encodeURIComponent(item.id)}">${escapeHtml(item.title)}</a>
    ${statusChip}
  </div>
  <div class="inc-card-meta">${metaParts.join('<span class="inc-sep" aria-hidden="true">·</span>')}</div>
  ${noteHtml}
</li>`;
        })
        .join('');

      body = `<div class="inc-page stack">
<details class="panel inc-disclosure">
  <summary><span>New incident</span><span class="inc-summary-hint">Create a folder</span></summary>
  <div class="inc-disclosure-body">
    <p class="sub">Group clips from multiple cameras, add your own notes or MP4s, and download a clear record.</p>
    ${newIncidentForm('Create incident')}
  </div>
</details>
<ul class="inc-list">${cards}</ul>
<p class="clip-links"><a href="/clips">Clips</a><a href="/ring/linked">Your cameras</a></p>
</div>`;
    }

    res.set('Referrer-Policy', 'same-origin');
    send(res, 200, 'Incidents', body, { nav: 'incidents' });
  });

  router.post('/api/incidents', form, async (req, res) => {
    const user = await signedIn(req);
    if (!user || !validOrigin(req)) {
      send(res, 403, 'Request refused', SIGN_IN);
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
      send(res, 404, 'Account not found', SIGN_IN);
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
      send(res, 401, 'Not signed in', SIGN_IN);
      return;
    }
    const found = await ownIncident(user.id, req.params.id);
    if (!found) {
      send(res, 404, 'Incident not found', '<p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    const { incident } = found;
    const at = now();
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const timeline = await buildIncidentTimeline(stores, incident, timeZone, at, deps.coverage);
    const allCameras = await stores.cameras.list([incident.accountId]);
    const cameras = allCameras.filter((c) => !c.removedAt);
    const cameraById = new Map<string, CameraRecord>(allCameras.map((c) => [c.deviceId, c]));
    const recentClips = await stores.clips.listByAccount(incident.accountId, { limit: 50 });
    const attachedIds = new Set(timeline.ringClips.map((c) => c.clip.id));
    const availableClips = recentClips.filter((c) => !attachedIds.has(c.id));
    const driveReady = drive ? await drive.ready(incident.accountId) : false;

    const totalClips = timeline.ringClips.length + timeline.manualClips.length;
    const savedRingCount = timeline.ringClips.filter((c) => c.clip.status === 'saved').length;
    const waitingCount = timeline.ringClips.filter((c) => c.clip.status === 'waiting').length;
    const notSavedCount = timeline.ringClips.filter((c) => c.clip.status === 'not_saved').length;
    const manualCount = timeline.manualClips.length;
    const state = exportState(timeline, driveReady);
    const outsideDrive = notInDrive(timeline);
    // Name the PC or NAS only to a customer whose clips are really there.
    const outsideDriveOnPc = outsideDrive.length > 0 && outsideDrive.every((c) => c.onPc);

    const encodedId = encodeURIComponent(incident.id);

    // ---- 1. Top hero: honest empty guidance vs tactile Case Export card ----
    let heroHtml: string;
    if (totalClips === 0) {
      const nextStepCopy =
        availableClips.length > 0
          ? 'Add a saved Ring clip below or drop in your own MP4. Once clips are attached, you can download the full case bundle here.'
          : driveReady
            ? 'Drop in your own MP4 below, or come back after your cameras save a clip. Once clips are attached, you can download the full case bundle here.'
            : 'Connect Google Drive to start saving clips and adding your own MP4s. Once clips are attached, you can download the full case bundle here.';
      const notesPdfBtn = incident.note.trim()
        ? `<div class="row"><a class="btn soft" href="/incidents/${encodedId}/summary.pdf"><span>Download summary (PDF)</span></a></div>`
        : '';
      const driveLinkBtn = !driveReady
        ? `<div class="row"><a class="btn gold" href="/ring/linked"><span>Connect Google Drive</span></a></div>`
        : '';
      heroHtml = `<section class="panel inc-empty-guide">
  <div class="stack-sm">
    <h2>Add clips to build this record</h2>
    <p class="sub">${nextStepCopy}</p>
  </div>
  ${driveLinkBtn}${notesPdfBtn}
</section>`;
    } else {
      const factChips: string[] = [];
      if (savedRingCount > 0) {
        factChips.push(`<span class="chip">${plural(savedRingCount, 'clip', 'clips')} saved</span>`);
      }
      if (manualCount > 0) {
        factChips.push(`<span class="tag">${manualCount} added by you</span>`);
      }
      if (waitingCount > 0) {
        factChips.push(`<span class="chip off">${waitingCount} copying</span>`);
      }
      if (notSavedCount > 0) {
        factChips.push(
          `<span class="chip warn"><span aria-hidden="true">!</span>&nbsp;${notSavedCount} not saved</span>`,
        );
      }
      if (timeline.gaps.length > 0) {
        factChips.push(
          `<span class="chip warn"><span aria-hidden="true">!</span>&nbsp;${plural(timeline.gaps.length, 'offline gap', 'offline gaps')}</span>`,
        );
      }

      let noticeHtml = '';
      if (state === 'drive_off') {
        noticeHtml = `<aside class="notice warn">
  <strong>Google Drive is not connected</strong>
  <p>Reconnect Google Drive to include your MP4 files in the ZIP bundle. Your clear summary PDF is still available now. <a href="/ring/linked">Connect Google Drive</a></p>
</aside>`;
      } else if (state === 'none_saved') {
        noticeHtml = `<aside class="notice warn">
  <strong>No saved MP4s in this incident yet</strong>
  <p>Clips that are still copying or were not saved are documented in the summary PDF.</p>
</aside>`;
      } else if (state === 'elsewhere') {
        noticeHtml = `<aside class="notice warn">
  <strong>${outsideDrive.length === 1 ? 'This video is' : 'These videos are'} ${outsideDriveOnPc ? 'only on your PC or NAS' : 'not in Google Drive'}</strong>
  <p>The ZIP can hold only videos from Google Drive, so it has just the summary PDF.${outsideDriveOnPc ? ' Copy the MP4 from your PC or NAS yourself.' : ''}</p>
</aside>`;
      }

      const statusNotes: string[] = [];
      if (state === 'drive_off') {
        statusNotes.push('Summary PDF only until Google Drive is reconnected.');
      } else if (state === 'none_saved') {
        statusNotes.push('Summary PDF ready. Add or wait for saved clips to bundle MP4s.');
      } else if (state === 'elsewhere') {
        statusNotes.push('Summary PDF only. The ZIP has no videos.');
      } else {
        statusNotes.push('Plain MP4s and a clear summary PDF.');
        const caveats: string[] = [];
        if (waitingCount > 0) caveats.push(`${waitingCount} copying`);
        if (notSavedCount > 0) caveats.push(`${notSavedCount} not saved`);
        if (caveats.length > 0) {
          statusNotes.push(`Also noted in the PDF: ${caveats.join(', ')}.`);
        }
      }
      if (outsideDrive.length > 0 && state !== 'elsewhere') {
        const one = outsideDrive.length === 1;
        statusNotes.push(
          `${plural(outsideDrive.length, 'saved clip is', 'saved clips are')} ${outsideDriveOnPc ? 'only on your PC or NAS' : 'not in Google Drive'}, so the ZIP leaves ${one ? 'it' : 'them'} out.`,
        );
      }

      const buttonsHtml = state !== 'ready'
        ? `<div class="row">
    <a class="btn" href="/incidents/${encodedId}/summary.pdf"><span>Download summary (PDF)</span></a>
    <a class="btn soft" data-export-trigger href="/incidents/${encodedId}/export.zip"><span>Download bundle (ZIP)</span></a>
  </div>`
        : `<div class="row">
    <a class="btn gold" data-export-trigger href="/incidents/${encodedId}/export.zip"><span>Download case bundle (ZIP)</span></a>
    <a class="btn soft" href="/incidents/${encodedId}/summary.pdf"><span>Download summary (PDF)</span></a>
  </div>`;

      heroHtml = `<section class="panel m-case" data-state="idle" data-export-url="/incidents/${encodedId}/export.zip">
  <div class="row inc-facts">${factChips.join('')}</div>
  ${noticeHtml}
  ${buttonsHtml}
  <div class="pack-bar" aria-hidden="true"><div class="bar"></div></div>
  <p class="pack-status" data-export-status role="status">${statusNotes.join(' ')}</p>
</section>`;
    }

    // ---- 2. Stable anchor IDs linking timeline segments to clip/gap rows ----
    const entryAnchor = (entry: (typeof timeline.entries)[number], index: number) =>
      `entry-${entry.kind}-${index + 1}`;
    const ringAnchor = new Map<string, string>();
    const manualAnchor = new Map<string, string>();
    const gapAnchor = new Map<string, string>();
    timeline.entries.forEach((entry, index) => {
      const anchor = entryAnchor(entry, index);
      if (entry.kind === 'ring') ringAnchor.set(entry.item.clip.id, anchor);
      else if (entry.kind === 'manual') manualAnchor.set(entry.item.manual.id, anchor);
      else gapAnchor.set(`${entry.item.gap.deviceId}:${entry.item.gap.startedAt}`, anchor);
    });

    // ---- 3. Visual multi-camera timeline bar (pure CSS classes, zero inline styles) ----
    let laneBarHtml = '';
    if (
      timeline.cameras.length > 0 &&
      timeline.windowStart !== undefined &&
      timeline.windowEnd !== undefined
    ) {
      const span = Math.max(timeline.windowEnd - timeline.windowStart, 60_000);
      const share = (at: number) => (at - timeline.windowStart!) / span;
      const startDt = dateAndTime(timeline.windowStart, timeZone);
      const endDt = dateAndTime(timeline.windowEnd, timeZone);
      const midDt = dateAndTime(
        Math.round((timeline.windowStart + timeline.windowEnd) / 2),
        timeZone,
      );
      const windowDateLabel =
        startDt.date === endDt.date ? startDt.date : `${startDt.date} – ${endDt.date}`;

      const lanes = timeline.cameras
        .map((lane) => {
          const items: LaneItem<{ at: number; href?: string; title: string; label: string }>[] = [];
          for (const timelineGap of timeline.gaps) {
            const { gap, cameraName, current } = timelineGap;
            if (cameraName !== lane) continue;
            const label = `${lane}: offline ${gapTimes(gap, timeZone, current)}`;
            items.push({
              status: 'gap',
              from: share(gap.startedAt),
              to: share(gap.endedAt ?? timeline.windowEnd!),
              open: endNotKnown(timelineGap),
              item: {
                at: gap.startedAt,
                href: gapAnchor.get(`${gap.deviceId}:${gap.startedAt}`),
                title: label,
                label,
              },
            });
          }
          for (const c of timeline.ringClips) {
            if (c.cameraName !== lane) continue;
            const when = dateAndTime(c.eventTime, timeZone).time;
            items.push({
              status: c.clip.status,
              from: share(c.eventTime),
              to: share(c.eventTime + (c.durationSec ?? 30) * 1000),
              item: {
                at: c.eventTime,
                href: ringAnchor.get(c.clip.id),
                title: `${c.eventLabel}. ${c.statusLabel}`,
                label: `${lane} at ${when}: ${c.eventLabel}, ${c.statusLabel}`,
              },
            });
          }
          for (const m of timeline.manualClips) {
            if (m.cameraName !== lane) continue;
            const when = dateAndTime(m.eventTime, timeZone).time;
            const label = `${lane} at ${when}: Added by you (${m.manual.fileName})`;
            items.push({
              status: 'owner',
              from: share(m.eventTime),
              to: share(m.eventTime + (m.durationSec ?? 30) * 1000),
              item: { at: m.eventTime, href: manualAnchor.get(m.manual.id), title: label, label },
            });
          }

          // 11% is at least 24 px on the smallest phones. The style sheet has a class for each 1%.
          const { blocks, rows } = layoutLane(items, { min: 11, step: 1 });
          const segs = blocks.map(({ status, left, width, row, open, items: held }) => {
            const look = LANE_LOOK[status];
            const cls = open ? `${look.cls} open` : look.cls;
            const word = open ? `${look.word}, end not known` : look.word;
            const first = held[0]!;
            let { title, label } = first;
            if (held.length > 1) {
              const what = `${held.length} ${status === 'gap' ? 'offline gaps' : 'clips'}`;
              const times = `${dateAndTime(first.at, timeZone).time} to ${dateAndTime(held.at(-1)!.at, timeZone).time}`;
              title = `${what}, ${times}. ${word}`;
              label = `${lane}: ${title}`;
            }
            return `<a class="lane-seg${cls} l-${left} w-${width}${row ? ` r-${row}` : ''}" href="#${first.href ?? ''}" title="${escapeHtml(title)}" aria-label="${escapeHtml(label)}">${held.length > 1 ? `<b>${held.length}</b>` : ''}</a>`;
          });
          return `<div class="lane-row"><span class="lane-name" title="${escapeHtml(lane)}">${escapeHtml(lane)}</span><div class="lane-track${rows > 1 ? ` rows-${rows}` : ''}">${segs.join('')}</div></div>`;
        })
        .join('');

      const axisRow = `<div class="lane-axis" aria-hidden="true">
  <span class="lane-axis-spacer">${escapeHtml(windowDateLabel)}</span>
  <div class="lane-axis-times">
    <span>${escapeHtml(startDt.time)}</span>
    ${span >= 120_000 ? `<span class="lane-axis-mid">${escapeHtml(midDt.time)}</span>` : ''}
    <span>${escapeHtml(endDt.time)}</span>
  </div>
</div>`;

      laneBarHtml = `<section class="time-card" aria-label="Multi-camera timeline">
  <div class="spread">
    <h2>Multi-camera timeline</h2>
    <span class="lane-window">${escapeHtml(windowDateLabel)} · ${escapeHtml(startDt.time)} – ${escapeHtml(endDt.time)}</span>
  </div>
  <ul class="lane-legend" aria-label="Timeline key">
    <li><span class="leg-swatch saved" aria-hidden="true">✓</span><span>Saved</span></li>
    <li><span class="leg-swatch waiting" aria-hidden="true">…</span><span>Dashed = copying or waiting</span></li>
    <li><span class="leg-swatch owner" aria-hidden="true">+</span><span>Added by you</span></li>
    <li><span class="leg-swatch unsaved" aria-hidden="true">—</span><span>Not saved</span></li>
    <li><span class="leg-swatch gap" aria-hidden="true">!</span><span>Offline</span></li>${
      timeline.gaps.some(endNotKnown)
        ? `
    <li><span class="leg-swatch gap open" aria-hidden="true">!</span><span>Fading = offline, end not known</span></li>`
        : ''
    }
  </ul>
  <div class="lane-grid">${axisRow}${lanes}</div>
</section>`;
    }

    // ---- 4. Timeline clip & gap rows with real thumbnails & clean human copy ----
    const verificationRows: { label: string; fileName: string; bytes?: number; sha256: string }[] =
      [];

    const entriesHtml =
      timeline.entries.length > 0
        ? `<ul class="rows inc-rows">${timeline.entries
            .map((entry, index) => {
              const idAttr = ` id="${entryAnchor(entry, index)}"`;
              if (entry.kind === 'gap') {
                return `<li${idAttr} class="inc-row inc-row-gap">
  <span class="thumb off"><span class="tick gap" aria-hidden="true">!</span></span>
  <div class="grow inc-row-body">
    <div class="inc-row-top"><strong class="bad">Offline gap</strong></div>
    <p class="inc-row-sub">${escapeHtml(entry.item.cameraName)} offline ${escapeHtml(gapTimes(entry.item.gap, timeZone, entry.item.current))}</p>
  </div>
</li>`;
              }
              if (entry.kind === 'manual') {
                const { item } = entry;
                const when = dateAndTime(item.eventTime, timeZone);
                const dur = formatDuration(item.durationSec);
                verificationRows.push({
                  label: `${item.cameraName} (Added by you)`,
                  fileName: item.manual.fileName,
                  bytes: item.manual.bytes,
                  sha256: item.manual.sha256,
                });
                return `<li${idAttr} class="inc-row">
  <span class="thumb owner"><span class="thumb-label" aria-hidden="true">MP4</span><span class="tick busy" aria-hidden="true">+</span></span>
  <div class="grow inc-row-body">
    <div class="inc-row-top"><strong>${escapeHtml(item.cameraName)}</strong> <span class="tag">Added by you</span></div>
    <p class="inc-row-sub">${when.date}, ${when.time}${dur ? ` · ${dur}` : ''} · ${escapeHtml(item.manual.fileName)}</p>
  </div>
  <form class="inline" method="post" action="/api/incidents/${encodedId}/manual/${encodeURIComponent(item.manual.id)}/remove"><button class="btn soft sm" type="submit"><span>Remove</span></button></form>
</li>`;
              }
              const { item } = entry;
              const when = dateAndTime(item.eventTime, timeZone);
              const dur = formatDuration(item.durationSec);
              const camera = cameraById.get(item.clip.deviceId);
              const picture = hasClipPicture(item.clip, camera, at)
                ? `<img src="/clips/${encodeURIComponent(item.clip.id)}/picture.jpg" alt="" width="96" height="54" loading="lazy" decoding="async">`
                : '';
              for (const file of item.files) {
                if (file.sha256) {
                  verificationRows.push({
                    label: `${item.cameraName} · ${when.time}`,
                    fileName: file.bundleName,
                    bytes: file.bytes,
                    sha256: file.sha256,
                  });
                }
              }
              const statusCls = item.clip.status === 'not_saved' ? 'bad' : 'sub';
              return `<li${idAttr} class="inc-row">
  <span class="thumb">${picture}${clipTick(item.clip.status)}</span>
  <div class="grow inc-row-body">
    <div class="inc-row-top"><strong>${escapeHtml(item.cameraName)}</strong> <span class="inc-row-meta">${escapeHtml(item.eventLabel)}${dur ? ` · ${dur}` : ''}</span></div>
    <p class="inc-row-sub">${when.date}, ${when.time} · <span class="${statusCls}">${escapeHtml(item.statusLabel)}</span>${item.clip.partial ? ' · Ring had only part of it.' : ''}</p>
  </div>
  <form class="inline" method="post" action="/api/incidents/${encodedId}/clips/${encodeURIComponent(item.clip.id)}/remove"><button class="btn soft sm" type="submit"><span>Remove</span></button></form>
</li>`;
            })
            .join('')}</ul>`
        : '<div class="panel"><p class="sub">No clips in this incident yet.</p></div>';

    const verifyHtml =
      verificationRows.length > 0
        ? `<details class="panel inc-disclosure inc-verify">
  <summary><span>File fingerprints</span><span class="inc-summary-hint">${plural(verificationRows.length, 'fingerprint', 'fingerprints')}</span></summary>
  <div class="inc-disclosure-body">
    <p class="sub">Calculated when Everkeep saved each file. This page does not check the files again. Full SHA-256 fingerprints are included in the summary PDF.</p>
    <ul class="inc-hash-list">${verificationRows
      .map(
        (r) =>
          `<li><strong>${escapeHtml(r.label)}</strong> · ${escapeHtml(r.fileName)}${r.bytes ? ` (${formatBytes(r.bytes)})` : ''}<br><code class="inc-hash">${escapeHtml(r.sha256)}</code></li>`,
      )
      .join('')}</ul>
  </div>
</details>`
        : '';

    // ---- 5. Owner notes preview (when present) ----
    const notesPreviewHtml = incident.note.trim()
      ? `<section class="panel inc-notes-card">
  <h2>Notes</h2>
  <p class="inc-note-body">${escapeHtml(incident.note.trim())}</p>
</section>`
      : '';

    // ---- 6. Secondary tools in clean progressive disclosures ----
    const attachForm =
      availableClips.length > 0
        ? `<details class="panel inc-disclosure"${totalClips === 0 ? ' open' : ''}>
  <summary><span>Add a Ring clip</span><span class="inc-summary-hint">${plural(availableClips.length, 'recent clip', 'recent clips')}</span></summary>
  <div class="inc-disclosure-body">
    <form class="filter-bar" method="post" action="/api/incidents/${encodedId}/clips">
      <label>Ring clip <select name="clipId">${availableClips
        .map((clip) => {
          const when = dateAndTime(clip.eventTime, timeZone);
          const cam = cameraById.get(clip.deviceId)?.name ?? clip.deviceName ?? 'Camera';
          const status = CLIP_OPTION_STATUS[clip.status];
          const label = `${when.date}, ${when.time} · ${cam} · ${clipType(clip)} (${status})`;
          return `<option value="${escapeHtml(clip.id)}">${escapeHtml(label)}</option>`;
        })
        .join('')}</select></label>
      <button class="btn sm" type="submit"><span>Add clip</span></button>
    </form>
  </div>
</details>`
        : '';

    const cameraOptions = cameras
      .map(
        (c) =>
          `<option value="${escapeHtml(c.deviceId)}">${escapeHtml(c.name)}${c.encrypted ? ' (encrypted)' : ''}</option>`,
      )
      .join('');

    const uploadSection = `<details class="panel inc-disclosure"${totalClips === 0 && availableClips.length === 0 ? ' open' : ''}>
  <summary><span>Add your own MP4 clip</span><span class="inc-summary-hint">Encrypted camera or neighbor</span></summary>
  <div class="inc-disclosure-body">
    <p class="sub">For an encrypted camera or a clip from a neighbor. Stored in your Google Drive and marked Added by you.</p>
    ${
      driveReady
        ? `<form class="stack-sm" method="post" action="/api/incidents/${encodedId}/upload" enctype="multipart/form-data" data-upload>
      <label>Camera <select name="deviceId"><option value="">Other camera (type name below)</option>${cameraOptions}</select></label>
      <label>Or camera name <input name="cameraName" maxlength="${MAX_CAMERA_NAME_LEN}" placeholder="e.g. Neighbor driveway"></label>
      <div class="row"><label>Date <input type="date" name="date" required></label> <label>Time <input type="time" name="time" required></label></div>
      <label>MP4 file <input type="file" name="file" accept="video/mp4,.mp4" required data-max-bytes="${maxUploadBytes}" data-max-label="${megabytes(maxUploadBytes)}" aria-describedby="upload-limit"></label>
      <p class="sub" id="upload-limit" role="status">One MP4 file, up to ${megabytes(maxUploadBytes)}.</p>
      <p class="sub" role="status" data-upload-status></p>
      <div><button class="btn sm" type="submit"><span>Add clip to incident</span></button></div>
    </form>`
        : `<p>Connect Google Drive first to add your own MP4 clips.</p><div><a class="btn soft" href="/ring/linked"><span>Connect Google Drive</span></a></div>`
    }
  </div>
</details>`;

    const editSection = `<details class="panel inc-disclosure">
  <summary><span>Edit title &amp; notes</span><span class="inc-summary-hint">${incident.note.trim() ? 'Update' : 'Add notes'}</span></summary>
  <div class="inc-disclosure-body">
    <form class="stack-sm" method="post" action="/api/incidents/${encodedId}">
      <label>Title <input name="title" value="${escapeHtml(incident.title)}" maxlength="${MAX_TITLE_LEN}" required></label>
      <label>Notes <textarea name="note" rows="4" maxlength="${MAX_NOTE_LEN}">${escapeHtml(incident.note)}</textarea></label>
      <div><button class="btn sm" type="submit"><span>Save notes</span></button></div>
    </form>
  </div>
</details>`;

    const keepCopy = pcEnabled
      ? 'This removes only this incident folder and its notes. Saved clips stay in your Google Drive and on your computer.'
      : 'This removes only this incident folder and its notes. Saved clips stay in your Google Drive.';

    const deleteSection = `<details class="panel inc-danger" data-delete-incident>
  <summary><span>Delete incident folder</span></summary>
  <div class="inc-disclosure-body">
    <p class="sub">${keepCopy}</p>
    <form method="post" action="/api/incidents/${encodedId}/delete">
      <button class="btn danger" type="submit"><span>Yes, delete incident folder</span></button>
    </form>
  </div>
</details>`;

    res.set('Referrer-Policy', 'same-origin');
    send(
      res,
      200,
      incident.title,
      `<div class="inc-page stack">
${heroHtml}
${laneBarHtml}
<section class="stack-sm">
  <h2>Timeline</h2>
  ${entriesHtml}
  ${timeline.untrackedCameras.length ? `<p class="sub">Not tracked for offline gaps: ${escapeHtml(timeline.untrackedCameras.join(', '))}.</p>` : ''}
</section>
${verifyHtml}
${notesPreviewHtml}
<div class="stack-sm">
  ${attachForm}
  ${uploadSection}
  ${editSection}
</div>
${deleteSection}
<p class="clip-links"><a href="/incidents">All incidents</a><a href="/clips">Clips</a></p>
</div>`,
      { nav: 'incidents' },
    );
  });

  router.post('/api/incidents/:id', form, async (req, res) => {
    const user = await signedIn(req);
    if (!user || !validOrigin(req)) {
      send(res, 403, 'Request refused', SIGN_IN);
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
      send(res, 403, 'Request refused', SIGN_IN);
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
      send(res, 403, 'Request refused', SIGN_IN);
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
      send(res, 403, 'Request refused', SIGN_IN);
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
      send(res, 403, 'Request refused', SIGN_IN);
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
      send(res, 403, 'Request refused', SIGN_IN);
      return;
    }
    const found = await ownIncident(user.id, req.params.id);
    if (!found) {
      send(res, 404, 'Incident not found', '<p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    const { incident } = found;
    // The page's script asks for JSON and shows the problem in the form, so nothing typed is lost.
    // Without the script, the browser gets a page.
    const refuse = (status: number, heading: string, message: string) => {
      if (req.accepts(['html', 'json']) === 'json') {
        res.status(status).json({ problem: message });
        return;
      }
      send(
        res,
        status,
        heading,
        `<p>${escapeHtml(message)}</p><p><a href="/incidents/${encodeURIComponent(incident.id)}">Back to incident</a></p>`,
      );
    };

    // The body waits in the network until there is memory for it.
    await inUploadBudget(uploadSize(req, maxUploadBytes), async () => {
      let parsed: ParsedUpload;
      try {
        parsed = await parseMultipart(req, maxUploadBytes);
      } catch (error) {
        if (error instanceof UploadError) {
          refuse(error.status, error.heading, error.message);
          return;
        }
        throw error;
      }

      if (!parsed.file || parsed.file.data.length === 0) {
        refuse(400, 'Upload failed', 'Use an MP4 file.');
        return;
      }
      const info = inspectMp4(parsed.file.data);
      if (!info) {
        refuse(
          400,
          'Upload failed',
          'We could not read this file as a video. It may be damaged. Use an MP4 file.',
        );
        return;
      }

      const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
      const date = (parsed.fields.date ?? '').trim();
      const time = (parsed.fields.time ?? '').trim();
      const ranges =
        date && time ? timeRanges({ from: date, fromTime: time, to: date, toTime: time }, timeZone) : undefined;
      if (!ranges || ranges.length === 0) {
        refuse(400, 'Check the date and time', 'Enter a valid date and time for this clip.');
        return;
      }
      const eventTime = ranges[0]!.from;

      const cameras = await stores.cameras.list([incident.accountId]);
      const pickedId = (parsed.fields.deviceId ?? '').trim();
      const picked = pickedId ? cameras.find((c) => c.deviceId === pickedId) : undefined;
      if (pickedId && !picked) {
        refuse(400, 'Camera not found', 'Pick one of your cameras or enter a camera name.');
        return;
      }
      const typedName = cleanCameraName(parsed.fields.cameraName);
      const cameraName = picked?.name ?? typedName;
      if (!cameraName) {
        refuse(400, 'Camera name needed', 'Pick a camera or enter a camera name.');
        return;
      }

      if (!drive || !(await drive.ready(incident.accountId))) {
        refuse(400, 'Google Drive not connected', 'Connect Google Drive before adding a clip.');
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
            crc32: crc32(parsed.file!.data),
            driveFileId,
            createdAt,
          });
          if (!saved) {
            await drive.remove(incident.accountId, driveFileId).catch(() => {});
          }
        });
      } catch (error) {
        if (error instanceof NoDestinationError) {
          refuse(400, 'Google Drive not connected', 'Connect Google Drive before adding a clip.');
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
          refuse(502, 'Upload failed', msg);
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
  });

  router.get('/incidents/:id/summary.pdf', async (req, res) => {
    const user = await signedIn(req);
    if (!user) {
      send(res, 401, 'Not signed in', SIGN_IN);
      return;
    }
    const found = await ownIncident(user.id, req.params.id);
    if (!found) {
      send(res, 404, 'Incident not found', '<p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const timeline = await buildIncidentTimeline(stores, found.incident, timeZone, now(), deps.coverage);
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
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    const user = await signedIn(req);
    if (!user) {
      send(res, 401, 'Not signed in', SIGN_IN);
      return;
    }
    const found = await ownIncident(user.id, req.params.id);
    if (!found) {
      send(res, 404, 'Incident not found', '<p><a href="/incidents">Back to incidents</a></p>');
      return;
    }
    const { incident } = found;
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const timeline = await buildIncidentTimeline(stores, incident, timeZone, now(), deps.coverage);
    const driveReady = drive ? await drive.ready(incident.accountId) : false;

    let savedVideos = timeline.manualClips.length;
    for (const { clip, files } of timeline.ringClips) {
      // A saved clip is at least one video, also when Everkeep has no file on record for it.
      savedVideos += clip.status === 'saved' ? Math.max(1, files.length) : files.length;
    }
    try {
      const videos = await bundleVideos(
        [
          ...timeline.ringClips.flatMap(({ files, eventTime }) =>
            files.map((file) => ({ file, mtime: eventTime })),
          ),
          ...timeline.manualClips.map(({ file, eventTime }) => ({ file, mtime: eventTime })),
        ],
        {
          drive: driveReady ? drive : undefined,
          accountId: incident.accountId,
          stop: gone.signal,
          logger,
        },
      );
      const included = videos.length;
      const leftOut = savedVideos - included;
      timeline.zipVideos = { included, leftOut };

      const pdf = await renderCaseSummaryPdf(timeline);
      const zip = streamZip([
        {
          name: 'case-summary.pdf',
          bytes: pdf.length,
          crc32: crc32(pdf),
          mtime: timeline.preparedAt,
          content: () => [pdf],
        },
        ...videos,
      ]);
      res.status(200).set({
        'Content-Type': 'application/zip',
        'Content-Length': String(zip.totalBytes),
        'Content-Disposition': `attachment; filename="${headerFilename(incident.title, '-bundle.zip')}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        // app.js tells the customer when the ZIP does not hold every saved video.
        'Everkeep-Videos-Included': String(included),
        'Everkeep-Videos-Left-Out': String(leftOut),
      });
      // A failure cuts the connection, so the browser reports it instead of keeping a broken ZIP.
      await pipeline(zip.pieces, res);
    } catch (error) {
      if (!gone.signal.aborted && !res.headersSent) throw error;
      if (error instanceof DriveError || error instanceof ZipContentError) {
        logger.error('case export failed', { accountId: incident.accountId, error: error.name });
      } else {
        logger.info('case export interrupted', { accountId: incident.accountId });
      }
    }
  });

  return router;
}
