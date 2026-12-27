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
import express, { type Request, type Response, Router } from 'express';
import type { Coverage } from '../backup/coverage.js';
import { NoDestinationError } from '../backup/destination.js';
import { safeName } from '../backup/naming.js';
import { DriveError } from '../drive/api.js';
import { type EverkeepCloud, MonthlySpaceError } from '../cloud/everkeepCloud.js';
import { BucketError } from '../cloud/bucket.js';
import type { DriveDestination } from '../drive/destination.js';
import { escapeHtml } from '../html.js';
import { bundleVideos } from '../incidents/bundle.js';
import { laneStatus, layoutLane, type LaneItem, type LaneStatus } from '../incidents/lanes.js';
import { renderCaseSummaryPdf } from '../incidents/pdf.js';
import {
  buildIncidentTimeline,
  endNotKnown,
  exportState,
  notInDrive,
} from '../incidents/timeline.js';
import {
  checkedParts,
  createUploadTurns,
  openUpload,
  type Upload,
  UploadError,
} from '../incidents/upload.js';
import { streamZip, ZipContentError } from '../incidents/zip.js';
import type { Logger } from '../log.js';
import { allowLongRequest } from '../requestTime.js';
import type { Sessions } from '../session.js';
import type {
  CameraRecord,
  ClipRecord,
  IncidentRecord,
  RingConnection,
  Stores,
} from '../store/types.js';
import { dateAndTime, DEFAULT_TIME_ZONE, timeRanges } from '../time.js';
import { send, SIGN_IN } from './account.js';
import { clipTick, clipType, gapTimes, KEEP_WORDS, RING_KEEPS_MS } from './archive.js';

const DEFAULT_MAX_UPLOAD_BYTES = 250 * 1024 * 1024;
/** Each holds a part of 8 MB, and for a moment the next one. The rest wait their turn. */
const UPLOADS_AT_ONCE = 32;
/** So that slow uploads of one customer cannot take every turn. */
const UPLOADS_PER_CUSTOMER = 4;
const MAX_TITLE_LEN = 120;
const MAX_NOTE_LEN = 8_000;
const MAX_CAMERA_NAME_LEN = 80;

const CLIP_OPTION_STATUS: Record<ClipRecord['status'], string> = {
  saved: 'Saved',
  waiting: 'Copying',
  not_saved: 'Not saved',
  removed: 'Removed',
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
  /** Everkeep cloud, with its switch on. */
  cloud?: Pick<
    EverkeepCloud,
    'destination' | 'saveParts' | 'info' | 'read' | 'summary' | 'deleteSoon'
  >;
  /** The PC and NAS program is switched on. */
  pc?: boolean;
  coverage: Pick<Coverage, 'isCurrent' | 'checkFirst'>;
  maxUploadBytes?: number;
  now?: () => number;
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

/** The clip is older than the customer keeps clips, and "Keep clips" got there first. */
const clipIsGoing = (res: Response, incidentId: string) =>
  send(
    res,
    409,
    'Clip not added',
    `<p>Keep clips is removing this clip.</p><p><a href="/incidents/${encodeURIComponent(incidentId)}">Back to incident</a></p>`,
  );

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Matches archive.ts: Ring serves thumbnails only for readable clips within 180 days. */
function hasClipPicture(clip: ClipRecord, camera: CameraRecord | undefined, at: number): boolean {
  return (
    clip.status !== 'not_saved' &&
    clip.status !== 'removed' &&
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
  const { sessions, stores, logger, publicBaseUrl, drive, cloud } = deps;
  const pcEnabled = deps.pc ?? false;
  const maxUploadBytes = deps.maxUploadBytes ?? DEFAULT_MAX_UPLOAD_BYTES;
  const inUploadTurn = createUploadTurns(UPLOADS_AT_ONCE, UPLOADS_PER_CUSTOMER);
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
    <p class="sub even">Put clips and notes together. Download one ZIP and PDF.</p>
  </div>
  ${newIncidentForm('Create incident')}
</section>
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
            ready: '<span class="chip">Ready</span>',
            drive_off: '<span class="chip warn">Drive off</span>',
            elsewhere: '<span class="chip off">Not in Drive</span>',
            none_saved: '<span class="chip off">No clips</span>',
            empty: '<span class="chip off">Empty</span>',
          }[exportState(timeline, driveReady.get(item.accountId) ?? false)];

          const metaParts: string[] = [];
          if (totalClips > 0) {
            metaParts.push(`<span>${plural(totalClips, 'clip', 'clips')}</span>`);
            metaParts.push(`<span>${plural(cameraCount, 'camera', 'cameras')}</span>`);
          } else {
            metaParts.push('<span>No clips</span>');
          }
          if (gapCount > 0) {
            metaParts.push(
              `<span class="inc-gap-inline">${plural(gapCount, 'offline gap', 'offline gaps')}</span>`,
            );
          }
          metaParts.push(`<span>${updated.date}</span>`);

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
  <summary><span>New incident</span></summary>
  <div class="inc-disclosure-body">
    ${newIncidentForm('Create incident')}
  </div>
</details>
<ul class="inc-list">${cards}</ul>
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
      const added = await stores.incidents.addClip(id, clip.id, connection.accountId, at);
      if (!added) {
        clipIsGoing(res, id);
        return;
      }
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
    const cloudReady = await cloud?.destination.ready(incident.accountId);
    const attachedIds = new Set(timeline.ringClips.map((c) => c.clip.id));
    const availableClips = recentClips.filter(
      (c) => !attachedIds.has(c.id) && c.status !== 'removed',
    );
    const driveReady = drive ? await drive.ready(incident.accountId) : false;

    const connectPlace = cloud ? 'Choose a place' : 'Connect Google Drive';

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
        availableClips.length > 0 || driveReady || cloudReady
          ? 'Then download them as one ZIP and PDF.'
          : cloud
            ? 'First choose where your clips go.'
            : 'Clips and your own MP4s are kept in your Google Drive.';
      const notesPdfBtn = incident.note.trim()
        ? `<div class="row"><a class="btn soft" data-pdf href="/incidents/${encodedId}/summary.pdf"><span>Download summary (PDF)</span></a></div>
  <p class="pack-status" data-export-status role="status"></p>`
        : '';
      const driveLinkBtn = !driveReady && !cloudReady
        ? `<div class="row"><a class="btn gold" href="/ring/linked"><span>${connectPlace}</span></a></div>`
        : '';
      heroHtml = `<section class="panel inc-empty-guide">
  <div class="stack-sm">
    <h2>Add clips to build this record</h2>
    <p class="sub even">${nextStepCopy}</p>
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
        noticeHtml = `<aside class="slim-bar warn"><span class="slim-bar-text"><span class="slim-bar-dot" aria-hidden="true"></span><span>Drive disconnected · PDF only</span></span><span class="slim-bar-actions"><a class="slim-bar-link" href="/ring/linked">Reconnect</a></span></aside>`;
      } else if (state === 'none_saved') {
        noticeHtml = `<aside class="slim-bar warn"><span class="slim-bar-text"><span class="slim-bar-dot" aria-hidden="true"></span><span>No saved MP4s yet · PDF ready</span></span></aside>`;
      } else if (state === 'elsewhere') {
        noticeHtml = `<aside class="slim-bar warn"><span class="slim-bar-text"><span class="slim-bar-dot" aria-hidden="true"></span><span>${outsideDriveOnPc ? 'Clips only on PC/NAS' : 'Clips not in Drive'} · PDF only</span></span></aside>`;
      }

      const statusNotes: string[] = [];
      if (state === 'ready') {
        const caveats: string[] = [];
        if (waitingCount > 0) caveats.push(`${waitingCount} copying`);
        if (notSavedCount > 0) caveats.push(`${notSavedCount} not saved`);
        if (caveats.length > 0) statusNotes.push(`Also in PDF: ${caveats.join(', ')}.`);
      }
      if (outsideDrive.length > 0 && state !== 'elsewhere') {
        statusNotes.push(
          `${plural(outsideDrive.length, 'clip', 'clips')} ${outsideDriveOnPc ? 'only on PC/NAS' : 'not in Drive'} left out of ZIP.`,
        );
      }

      const buttonsHtml = state !== 'ready'
        ? `<div class="row">
    <a class="btn" data-pdf href="/incidents/${encodedId}/summary.pdf"><span>Summary PDF</span></a>
    <a class="btn soft" data-export-trigger href="/incidents/${encodedId}/export.zip"><span>Bundle ZIP</span></a>
  </div>`
        : `<div class="row">
    <a class="btn gold" data-export-trigger href="/incidents/${encodedId}/export.zip"><span>Download ZIP</span></a>
    <a class="btn soft" data-pdf href="/incidents/${encodedId}/summary.pdf"><span>Summary PDF</span></a>
  </div>`;

      heroHtml = `<section class="panel m-case" data-state="idle" data-export-url="/incidents/${encodedId}/export.zip">
  <div class="row inc-facts">${factChips.join('')}</div>
  ${noticeHtml}
  ${buttonsHtml}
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
              status: laneStatus(c.clip),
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

          // The style sheet draws each block at least 44 px wide. That is 6% of a desktop lane
          // and up to 19% of the 244 px lane on a 320 px phone, so each block keeps 19% free.
          const { blocks, rows } = layoutLane(items, { min: 6, step: 1, reserve: 19 });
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
  <span class="lane-axis-spacer"></span>
  <div class="lane-axis-times">
    <span>${escapeHtml(startDt.time)}</span>
    ${span >= 120_000 ? `<span class="lane-axis-mid">${escapeHtml(midDt.time)}</span>` : ''}
    <span>${escapeHtml(endDt.time)}</span>
  </div>
</div>`;

      // Only what this timeline shows. When every clip is saved, the rows below say so.
      const key = [
        [savedRingCount > 0, 'saved', '✓', 'Saved'],
        [waitingCount > 0, 'waiting', '…', 'Copying'],
        [manualCount > 0, 'owner', '+', 'Added'],
        [notSavedCount > 0, 'unsaved', '—', 'Not saved'],
        [timeline.gaps.some((gap) => !endNotKnown(gap)), 'gap', '!', 'Offline'],
        [timeline.gaps.some(endNotKnown), 'gap open', '!', 'Offline · End unknown'],
      ].filter(([shown]) => shown);
      const legendHtml =
        key.length > 1 || savedRingCount === 0
          ? `<ul class="lane-legend" aria-label="Timeline key">${key
              .map(
                ([, look, mark, word]) =>
                  `<li><span class="leg-swatch ${look}" aria-hidden="true">${mark}</span><span>${word}</span></li>`,
              )
              .join('')}</ul>`
          : '';

      laneBarHtml = `<section class="time-card" aria-label="Multi-camera timeline">
  <div class="spread">
    <h2>Timeline</h2>
    <span class="lane-window">${escapeHtml(windowDateLabel)} · ${escapeHtml(startDt.time)} – ${escapeHtml(endDt.time)}</span>
  </div>
  ${legendHtml}
  <div class="lane-grid">${axisRow}${lanes}</div>
</section>`;
    }

    // ---- 4. Timeline clip & gap rows with real thumbnails & clean human copy ----
    const verificationRows: { label: string; fileName: string; bytes?: number; sha256: string }[] =
      [];

    // The timeline above names the day. Rows repeat it only when there is more than one.
    const dayOf = (time?: number) => time !== undefined && dateAndTime(time, timeZone).date;
    const oneDay = laneBarHtml !== '' && dayOf(timeline.windowStart) === dayOf(timeline.windowEnd);
    const onDay = (date: string) => (oneDay ? '' : ` <span>${date}</span>`);

    const videoLinks = (path: string, count: number) =>
      cloud ? Array.from({ length: count }, (_, index) => {
        const which = count > 1 ? ` part ${index + 1}` : '';
        const url = path + (index ? `?part=${index + 1}` : '');
        return `<div class="row"><a href="${url}">Play${which}</a><a href="${url}${index ? '&amp;' : '?'}download=1">Download${which}</a></div>`;
      }).join('') : '';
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
    <div class="inc-row-top"><strong>${escapeHtml(item.cameraName)}</strong> <span class="tag">Added</span></div>
    <p class="inc-row-sub dots"><span>${when.time}</span>${dur ? ` <span>${dur}</span>` : ''}${onDay(when.date)}</p>${item.manual.cloudFileId ? videoLinks(`/cloud/manual/${encodedId}/${encodeURIComponent(item.manual.id)}`, 1) : ''}
  </div>
  <form class="inline" method="post" action="/api/incidents/${encodedId}/manual/${encodeURIComponent(item.manual.id)}/remove"><button class="icon-btn" type="submit" title="Remove from incident" aria-label="${escapeHtml(`Remove from incident: ${item.cameraName}, ${when.time}`)}">×</button></form>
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
              const statusExtra =
                item.clip.status === 'saved'
                  ? item.clip.partial
                    ? ' <span class="clip-state waiting">Partial</span>'
                    : ''
                  : ` <span class="${item.clip.status === 'not_saved' ? 'bad' : 'sub'}">${escapeHtml(item.statusLabel)}</span>`;
              return `<li${idAttr} class="inc-row">
  <span class="thumb">${picture}${clipTick(item.clip.status)}</span>
  <div class="grow inc-row-body">
    <div class="inc-row-top dots"><strong>${escapeHtml(item.eventLabel)}</strong> <span class="inc-row-meta">${escapeHtml(item.cameraName)}</span></div>
    <p class="inc-row-sub dots"><span>${when.time}</span>${dur ? ` <span>${dur}</span>` : ''}${onDay(when.date)}${statusExtra}</p>${videoLinks(`/clips/${encodeURIComponent(item.clip.id)}/video`, item.clip.cloud?.fileIds.length ?? 0)}
  </div>
  <form class="inline" method="post" action="/api/incidents/${encodedId}/clips/${encodeURIComponent(item.clip.id)}/remove"><button class="icon-btn" type="submit" title="Remove from incident" aria-label="${escapeHtml(`Remove from incident: ${item.eventLabel}, ${item.cameraName}, ${when.time}`)}">×</button></form>
</li>`;
            })
            .join('')}</ul>`
        : '';

    const verifyHtml =
      verificationRows.length > 0
        ? `<details class="panel inc-disclosure inc-verify">
  <summary><span>File fingerprints</span><span class="inc-summary-hint">${plural(verificationRows.length, 'file', 'files')}</span></summary>
  <div class="inc-disclosure-body">
    <p class="sub">SHA-256, made when each file was saved and not checked again here. Also in the summary PDF.</p>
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
    // A phone cuts a long choice off, so the camera and the time come first.
    const thisYear = /, \d{4}$/.exec(dateAndTime(at, timeZone).date)?.[0] ?? '';
    const attachForm =
      availableClips.length > 0
        ? `<details class="panel inc-disclosure"${totalClips === 0 ? ' open' : ''}>
  <summary><span>Add a Ring clip</span><span class="inc-summary-hint">${availableClips.length} recent</span></summary>
  <div class="inc-disclosure-body">
    <form class="filter-bar" method="post" action="/api/incidents/${encodedId}/clips">
      <label>Ring clip <select name="clipId">${availableClips
        .map((clip) => {
          const when = dateAndTime(clip.eventTime, timeZone);
          const cam = cameraById.get(clip.deviceId)?.name ?? clip.deviceName ?? 'Camera';
          const status = clip.status === 'saved' ? '' : ` (${CLIP_OPTION_STATUS[clip.status]})`;
          const date = when.date.replace(thisYear, '');
          const label = `${cam} · ${date}, ${when.time} · ${clipType(clip)}${status}`;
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

    const uploadSection = `<details class="panel inc-disclosure"${totalClips === 0 && availableClips.length === 0 && (driveReady || cloudReady) ? ' open' : ''}>
  <summary><span>Add your own MP4 clip</span></summary>
  <div class="inc-disclosure-body">
    <p class="sub">From an encrypted camera or a neighbor. ${cloud && !driveReady && !cloudReady ? 'It is' : `Kept in ${!driveReady && cloudReady ? 'Everkeep cloud' : 'your Google Drive'},`} marked Added by you.</p>
    ${
      driveReady || cloudReady
        ? `<form class="stack-sm" method="post" action="/api/incidents/${encodedId}/upload" enctype="multipart/form-data" data-upload>
      <label>Camera <select name="deviceId"><option value="">Other camera (type name below)</option>${cameraOptions}</select></label>
      <label>Or camera name <input name="cameraName" maxlength="${MAX_CAMERA_NAME_LEN}" placeholder="e.g. Neighbor driveway"></label>
      <div class="row"><label>Date <input type="date" name="date" required></label> <label>Time <input type="time" name="time" required></label></div>
      <label>MP4 file <input type="file" name="file" accept="video/mp4,.mp4" required data-max-bytes="${maxUploadBytes}" data-max-label="${megabytes(maxUploadBytes)}" aria-describedby="upload-limit"></label>
      <p class="sub" id="upload-limit" role="status">One MP4 file, up to ${megabytes(maxUploadBytes)}.</p>
      <p class="sub" role="status" data-upload-status></p>
      <div><button class="btn sm" type="submit"><span>Add clip to incident</span></button></div>
    </form>`
        : `<p class="sub">${cloud ? 'It needs Google Drive or Everkeep cloud.' : 'Your MP4 is kept in your Google Drive.'}</p><div><a class="btn soft" href="/ring/linked"><span>${connectPlace}</span></a></div>`
    }
  </div>
</details>`;

    const editSection = `<details class="panel inc-disclosure">
  <summary><span>Edit title &amp; notes</span></summary>
  <div class="inc-disclosure-body">
    <form class="stack-sm" method="post" action="/api/incidents/${encodedId}">
      <label>Title <input name="title" value="${escapeHtml(incident.title)}" maxlength="${MAX_TITLE_LEN}" required></label>
      <label>Notes <textarea name="note" rows="4" maxlength="${MAX_NOTE_LEN}">${escapeHtml(incident.note)}</textarea></label>
      <div><button class="btn sm" type="submit"><span>Save notes</span></button></div>
    </form>
  </div>
</details>`;

    const clipsAfter = user.keepMonths
      ? `Clips older than ${KEEP_WORDS[user.keepMonths]} are then removed too.`
      : cloud && (cloudReady || timeline.ringClips.some((item) => item.clip.cloud))
        ? 'Saved camera clips stay where you saved them.'
        : `Saved clips stay in your Google Drive${pcEnabled ? ' and on your computer' : ''}.`;
    const keepCopy = `Removes this incident and its notes. ${clipsAfter}${timeline.manualClips.some((m) => m.manual.cloudFileId) ? ' MP4s you added here in Everkeep cloud are deleted.' : ''}`;

    const deleteSection = `<details class="panel inc-danger" data-delete-incident>
  <summary><span>Delete incident</span></summary>
  <div class="inc-disclosure-body">
    <p class="sub">${keepCopy}</p>
    <form method="post" action="/api/incidents/${encodedId}/delete">
      <button class="btn danger" type="submit"><span>Yes, delete incident</span></button>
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
${
  entriesHtml || timeline.untrackedCameras.length
    ? `<section class="stack-sm">
  <h2>Clips</h2>
  ${entriesHtml}
  ${timeline.untrackedCameras.length ? `<p class="sub">Untracked for gaps: ${escapeHtml(timeline.untrackedCameras.join(', '))}.</p>` : ''}
</section>`
    : ''
}
${notesPreviewHtml}
<div class="group">
  ${attachForm}
  ${uploadSection}
  ${editSection}
  ${verifyHtml}
  ${deleteSection}
</div>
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
    cloud?.deleteSoon();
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
      if ((await stores.clips.get(clipId))?.accountId === found.incident.accountId) {
        clipIsGoing(res, found.incident.id);
        return;
      }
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
    cloud?.deleteSoon();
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

    /** Everything but the video. It is checked first: the name of the file in Drive needs it. */
    async function details({ fields, fileName }: Upload) {
      const timeZone = user!.timeZone ?? DEFAULT_TIME_ZONE;
      const date = (fields.date ?? '').trim();
      const time = (fields.time ?? '').trim();
      const ranges =
        date && time ? timeRanges({ from: date, fromTime: time, to: date, toTime: time }, timeZone) : undefined;
      if (!ranges || ranges.length === 0) {
        throw new UploadError(
          400,
          'Enter a valid date and time for this clip.',
          'Check the date and time',
        );
      }

      const cameras = await stores.cameras.list([incident.accountId]);
      const pickedId = (fields.deviceId ?? '').trim();
      const picked = pickedId ? cameras.find((c) => c.deviceId === pickedId) : undefined;
      if (pickedId && !picked) {
        throw new UploadError(
          400,
          'Pick one of your cameras or enter a camera name.',
          'Camera not found',
        );
      }
      const cameraName = picked?.name ?? cleanCameraName(fields.cameraName);
      if (!cameraName) {
        throw new UploadError(400, 'Pick a camera or enter a camera name.', 'Camera name needed');
      }
      return {
        date,
        time,
        eventTime: ranges[0]!.from,
        deviceId: picked?.deviceId,
        cameraName,
        fileName: `${safeName(fileName.replace(/\.mp4$/i, ''), 'clip')}.mp4`,
      };
    }

    allowLongRequest(req);
    // The body waits in the network until it is this one's turn.
    await inUploadTurn(user.id, async () => {
      let upload: Upload | undefined;
      let saved = false;
      try {
        upload = await openUpload(req, maxUploadBytes);
        const { date, time, ...clip } = await details(upload);
        const toDrive = drive && (await drive.ready(incident.accountId)) ? drive : undefined;
        const toCloud =
          !toDrive && (await cloud?.destination.ready(incident.accountId)) ? cloud : undefined;
        if (!toDrive && !toCloud) throw new NoDestinationError();

        const id = randomUUID();
        const { parts, info } = checkedParts(upload, maxUploadBytes);
        await stores.watchErasures(async (watch) => {
          const fileId = toDrive
            ? await toDrive.saveParts(
                incident.accountId,
                {
                  folders: [
                    { key: 'manual:root', name: 'Added clips' },
                    { key: `manual:day:${date}`, name: date },
                  ],
                  name: `${safeName(clip.cameraName, 'Camera')} ${time.replace(':', '-')} ${clip.fileName}`,
                  key: `manual:${id}`,
                },
                parts,
              )
            : await toCloud!.saveParts(incident.accountId, parts);
          if (!watch.erased(incident.accountId)) {
            const { bytes, sha256, crc32, durationSec } = info();
            saved = await stores.incidents.addManualClip({
              id,
              incidentId: incident.id,
              accountId: incident.accountId,
              ...clip,
              durationSec,
              bytes,
              sha256,
              crc32,
              ...(toDrive ? { driveFileId: fileId } : { cloudFileId: fileId }),
              createdAt: now(),
            });
          }
          if (!saved) {
            await (toDrive ?? toCloud!.destination).remove(incident.accountId, fileId).catch(() => {});
          }
        });
      } catch (error) {
        upload?.discard();
        if (error instanceof UploadError) {
          refuse(error.status, error.heading, error.message);
          return;
        }
        if (error instanceof NoDestinationError) {
          if (cloud) {
            refuse(400, 'No place to save it', 'Connect Google Drive or Everkeep cloud before adding a clip.');
          } else {
            refuse(400, 'Google Drive not connected', 'Connect Google Drive before adding a clip.');
          }
          return;
        }
        if (error instanceof MonthlySpaceError) {
          refuse(400, 'Monthly space used', 'Your monthly space in Everkeep cloud is used.');
          return;
        }
        if (error instanceof BucketError) {
          logger.error('manual clip upload failed', {
            accountId: incident.accountId,
            status: error.status,
          });
          refuse(
            502,
            'Upload failed',
            'Everkeep cloud could not save that file right now. Try again in a moment.',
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
          cloud,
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
