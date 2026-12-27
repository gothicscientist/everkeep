/** The searchable archive: every clip, and every time a camera was offline. */
import { createHash } from 'node:crypto';
import { Router } from 'express';
import type { Coverage } from '../backup/coverage.js';
import { pcTick } from '../companion/status.js';
import type { DriveDestination } from '../drive/destination.js';
import { escapeHtml } from '../html.js';
import type { Logger } from '../log.js';
import type { RingClient } from '../ring/client.js';
import { NeedsRelinkError, type RingConnections } from '../ring/connections.js';
import { RingApiError } from '../ring/http.js';
import type { Sessions } from '../session.js';
import type {
  ArchiveCursor,
  ArchiveItem,
  ArchiveQuery,
  CameraRecord,
  ClipRecord,
  IncidentRecord,
  KeepMonths,
  NotSavedReason,
  OfflineGap,
  Stores,
} from '../store/types.js';
import { dateAndTime, DEFAULT_TIME_ZONE, intersect, timeRanges } from '../time.js';
import { isPaid, motionOff, nextStep, WAITING_FOR_RING } from '../ui/nextStep.js';
import { CLOUD, type CloudPlace, inCloud, leftOut, MONTH_USED, percentUsed } from '../ui/cloud.js';
import { auroraBannerSvg } from '../ui/pine.js';
import { motionOffNotice } from '../ui/ringSettings.js';
import { addCamerasAnchor, clipsNotSaved, PRICE } from '../ui/plan.js';
import { send, SIGN_IN } from './account.js';
import { type AccountState, type PlanState, readAccounts } from './accountState.js';

export interface ArchiveRouterDeps {
  sessions: Sessions;
  stores: Stores;
  client: RingClient;
  connections: RingConnections;
  logger: Logger;
  drive?: DriveDestination;
  /** The PC and NAS program is switched on. */
  pc: boolean;
  /** Absent while Everkeep cloud is switched off. */
  cloud?: CloudPlace;
  coverage: Pick<Coverage, 'isCurrent' | 'isPlanCurrent' | 'checkFirst'>;
  now?: () => number;
}

/** Ring keeps videos for at most this long. */
export const RING_KEEPS_MS = 180 * 24 * 60 * 60_000;
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const PAGE_SIZE = 50;
/** The newest incidents that a clip can be added to right here. The rest are one tap away. */
const INCIDENTS_OFFERED = 3;

const TYPES = {
  motion: 'Motion',
  ding: 'Doorbell',
  human: 'Person',
  vehicle: 'Vehicle',
  package_delivery: 'Package',
};

const SHOWS = {
  kept: 'Saved',
  pc: 'Saved on PC or NAS',
  drive: 'Saved in Google Drive',
  cloud: 'Saved in Everkeep cloud',
  copying: 'Copying',
  not_saved: 'Not saved',
  removed: 'Removed',
  offline: 'Camera offline',
};

const WAITING: Partial<Record<NotSavedReason, string>> = {
  no_destination: 'Waiting: connect a place to save clips',
  waiting_for_pc: 'Waiting for your PC or NAS',
  storage_full: 'Waiting: Google Drive is full',
  relink_needed: 'Waiting: link Ring again',
};

const NOT_SAVED: Record<NotSavedReason, string> = {
  not_subscribed: 'camera not in your plan',
  encrypted: 'video encryption was on',
  no_destination: 'no place to save it was connected',
  waiting_for_pc: 'your PC or NAS did not copy it',
  no_recording: 'Ring had no video ready',
  storage_full: 'Google Drive was full',
  month_used: MONTH_USED,
  relink_needed: 'Ring was not linked',
  not_authorized: 'Ring did not allow it',
  unreadable: 'the video from Ring could not be read',
  failed: 'the copy failed',
};

export function clipType({ kind, subType }: Pick<ClipRecord, 'kind' | 'subType'>): string {
  if (kind === 'ding') return TYPES.ding;
  return subType && Object.hasOwn(TYPES, subType)
    ? TYPES[subType as keyof typeof TYPES]
    : TYPES.motion;
}

/** Words for one line of the list. The card above already says what is wrong and how to fix it. */
function waitingFor(reason: NotSavedReason | undefined): string {
  if (!reason || !WAITING[reason]) return 'Copying';
  return reason === 'waiting_for_pc' ? 'Waiting for PC/NAS' : 'Waiting';
}

/** The choices of "Keep clips". No number means Forever. */
export const KEEP_WORDS: Record<KeepMonths, string> = {
  12: '1 year',
  6: '6 months',
  3: '3 months',
};

export const inWords = (names: unknown[]) =>
  [names.slice(0, -1).join(', '), ...names.slice(-1)].filter(Boolean).join(' and ');

export function clipStatus(clip: ClipRecord, onPc: boolean): string {
  const places = [
    onPc && 'PC or NAS',
    clip.saved && 'Google Drive',
    clip.cloud && 'Everkeep cloud',
  ].filter(Boolean);
  if (clip.status === 'saved') return `Saved on ${inWords(places) || 'your computer'}`;
  if (clip.status === 'waiting') return (clip.reason && WAITING[clip.reason]) ?? 'Copying';
  if (clip.status === 'removed') {
    const { months, why } = clip.removed ?? {};
    if (why) return why === 'deleted' ? 'Deleted by you' : 'Deleted after your plan ended';
    return months ? `Removed after ${KEEP_WORDS[months]}` : 'Removed';
  }
  if (leftOut(clip)) return MONTH_USED;
  return `Not saved${clip.reason ? `: ${NOT_SAVED[clip.reason]}` : ''}`;
}

/** Such as "42s" or "1m 35s". Empty when there is no video, or its length is not known. */
function clipLength(clip: ClipRecord): string {
  const none = clip.status === 'not_saved' || clip.status === 'removed';
  const video = none ? undefined : (clip.saved ?? clip.cloud ?? clip.recording);
  const seconds = video ? Math.round((video.end - video.start) / 1000) : 0;
  if (!(seconds > 0)) return '';
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** Waiting is not a failure, nor is removing: only a clip that was not saved gets the red mark. */
export function clipTick(status: ClipRecord['status']): string {
  const [cls, mark] = {
    saved: ['', '✓'],
    waiting: [' busy', '…'],
    not_saved: [' gap', '!'],
    removed: [' busy', '–'],
  }[status] as [string, string];
  return `<span class="tick${cls}" aria-hidden="true">${mark}</span>`;
}

/**
 * Says "or earlier" when we only found out later. Without `current`, Ring cannot tell
 * whether a gap that has no end yet is over, so it is not said to go on.
 */
export function gapTimes(gap: OfflineGap, timeZone: string, current = true): string {
  const start = dateAndTime(gap.startedAt, timeZone);
  const from = `${start.time}${gap.startExact ? '' : ' or earlier'}`;
  if (gap.endedAt === undefined) return current ? `since ${from}` : `from ${from}, end not known`;
  const end = dateAndTime(gap.endedAt, timeZone);
  const day = end.date === start.date ? '' : `${end.date}, `;
  return `from ${from} to ${day}${end.time}${gap.endExact ? '' : ' or earlier'}`;
}

/** Ring makes pictures only from recordings that it still has and that we can read. */
function hasPicture(clip: ClipRecord, camera: CameraRecord | undefined, now: number): boolean {
  return (
    // Someone who can still save it by hand has to see what it is.
    (clip.status !== 'not_saved' || leftOut(clip)) &&
    clip.status !== 'removed' &&
    clip.eventTime > now - RING_KEEPS_MS &&
    camera !== undefined &&
    !camera.removedAt &&
    camera.encrypted !== true
  );
}

const isKey = <T extends object>(options: T, key: string): key is keyof T & string =>
  Object.hasOwn(options, key);

const cursorText = ({ time, id }: ArchiveCursor) => `${time}_${id}`;

function parseCursor(value: string): ArchiveCursor | undefined {
  const [, time, id] = /^(\d{1,15})_(.+)$/.exec(value) ?? [];
  return time && id ? { time: Number(time), id } : undefined;
}

/** An incident that a clip can be added to, and the clips it has already. */
interface OpenIncident extends IncidentRecord {
  clipIds: Set<string>;
}

interface Search {
  query: Omit<ArchiveQuery, 'accountIds' | 'limit'>;
  older: boolean;
}

/** Undefined when any part makes no sense: a half-understood search would mislead. */
function parseSearch(
  params: Record<string, string>,
  cameras: CameraRecord[],
  timeZone: string,
  now: number,
): Search | undefined {
  const { camera, type, show, from, fromTime = '', to, toTime = '', view, after } = params;
  const query: Search['query'] = {};
  if (camera) {
    if (!cameras.some((known) => known.deviceId === camera)) return undefined;
    query.deviceId = camera;
  }
  if (type) {
    if (!isKey(TYPES, type)) return undefined;
    query.type = type;
  }
  if (show) {
    if (!isKey(SHOWS, show)) return undefined;
    query.show = show;
  }
  if ((fromTime && !from) || (toTime && !to)) return undefined;
  const ranges = timeRanges({ from, fromTime, to, toTime }, timeZone);
  if (!ranges) return undefined;
  query.ranges = ranges;
  if (after && !(query.after = parseCursor(after))) return undefined;
  if (view && view !== 'older') return undefined;
  if (view) {
    query.ranges = intersect(ranges, [{ from: 0, before: now - RING_KEEPS_MS }]);
    query.keptOnly = true;
  }
  return { query, older: view === 'older' };
}

function select(
  name: string,
  label: string,
  all: string,
  options: [string, string][],
  chosen = '',
): string {
  const items = [['', all] as [string, string], ...options].map(
    ([value, text]) =>
      `<option value="${escapeHtml(value)}"${value === chosen ? ' selected' : ''}>${escapeHtml(text)}</option>`,
  );
  return `<label>${label} <select name="${name}">${items.join('')}</select></label>`;
}

const input = (name: string, label: string, type: string, value = '') =>
  `<label>${label} <input type="${type}" name="${name}" value="${escapeHtml(value)}"></label>`;

export function archiveRouter(deps: ArchiveRouterDeps): Router {
  const { stores } = deps;
  const router = Router();
  const now = deps.now ?? Date.now;
  /** Shares simultaneous in-flight picture fetches without caching any image after it finishes. */
  const inFlightPictures = new Map<string, Promise<Buffer | undefined>>();

  const searchUrl = (params: Record<string, string>) => {
    const text = new URLSearchParams(params).toString();
    return escapeHtml(text ? `/clips?${text}` : '/clips');
  };

  /** What the list is limited to, in words, each with a link that takes it away. */
  function chips(params: Record<string, string>, cameras: CameraRecord[]): string {
    const { camera, type, show, from, fromTime, to, toTime, view } = params;
    // Already the customer's own date and time, so no time zone changes it.
    const day = (date: string, time?: string) => {
      const at = dateAndTime(Date.parse(`${date}T${time ?? '00:00'}Z`), 'UTC');
      return time ? `${at.date}, ${at.time}` : at.date;
    };
    const active: [string, string[]][] = [];
    if (view) active.push(['Past 180 days', ['view']]);
    if (camera) {
      active.push([cameras.find(({ deviceId }) => deviceId === camera)?.name ?? 'Camera', ['camera']]);
    }
    if (type && isKey(TYPES, type)) active.push([TYPES[type], ['type']]);
    if (show && isKey(SHOWS, show)) active.push([SHOWS[show], ['show']]);
    if (from) active.push([`From ${day(from, fromTime)}`, ['from', 'fromTime']]);
    if (to) active.push([`To ${day(to, toTime)}`, ['to', 'toTime']]);
    if (active.length === 0) return '';
    const links = active.map(([label, names]) => {
      const rest = Object.entries(params).filter(
        ([name]) => name !== 'after' && !names.includes(name),
      );
      return `<li><a class="clip-chip" href="${searchUrl(Object.fromEntries(rest))}"><span class="sr-only">Remove filter: </span><span>${escapeHtml(label)}</span><span class="x" aria-hidden="true">×</span></a></li>`;
    });
    if (active.length > 1) links.push('<li><a class="clip-clear" href="/clips">Clear all</a></li>');
    return `<ul class="clip-filters" aria-label="Active filters">${links.join('')}</ul>`;
  }

  function filters(params: Record<string, string>, cameras: CameraRecord[], older: boolean) {
    const shows = Object.entries(SHOWS).filter(
      ([value]) => (value !== 'pc' || deps.pc) && (value !== 'cloud' || deps.cloud !== undefined),
    );
    const active = chips(params, cameras);
    // Closed, so the newest clip is on the first screen. The chips say what is active.
    return `<div class="stack-sm">
<details class="clip-search">
<summary><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg><span>${active ? 'Edit filters' : 'Search clips'}</span></summary>
<form method="get" action="/clips">
${older ? '<input type="hidden" name="view" value="older">' : ''}
${select(
  'camera',
  'Camera',
  'All cameras',
  cameras.map((camera) => [camera.deviceId, camera.name]),
  params.camera,
)}
${select('type', 'Event', 'All events', Object.entries(TYPES), params.type)}
${select('show', 'Show', 'Everything', shows, params.show)}
${input('from', 'From', 'date', params.from)}
${input('fromTime', 'From time', 'time', params.fromTime)}
${input('to', 'To', 'date', params.to)}
${input('toTime', 'To time', 'time', params.toTime)}
<button class="btn" type="submit"><span>Search</span></button>
</form>
</details>
${active}
</div>`;
  }

  /** The picture comes from Ring when the page is opened. We never keep one. */
  function thumb(clip: ClipRecord, camera: CameraRecord | undefined): string {
    const picture = hasPicture(clip, camera, now())
      ? `<img src="/clips/${encodeURIComponent(clip.id)}/picture.jpg" alt="" width="96" height="54" loading="lazy" decoding="async">`
      : '';
    return `<span class="thumb">${picture}${clipTick(clip.status)}</span>`;
  }

  const driveUrl = (fileId: string) =>
    `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;

  /** Checks who asks, and sends them on to the video. */
  const cloudUrl = (clip: ClipRecord, part = 1) =>
    `/clips/${encodeURIComponent(clip.id)}/video${part > 1 ? `?part=${part}` : ''}`;
  const cloudFiles = (clip: ClipRecord) => (deps.cloud && clip.cloud?.fileIds) ?? [];

  /** What Ring said before it stopped answering, told concisely. */
  function unsureNotice(offline: CameraRecord[]): string {
    if (offline.length === 0) return '';
    const names = new Intl.ListFormat('en-US').format(offline.map(({ name }) => name));
    return `<aside class="slim-bar info"><span class="slim-bar-text"><span class="slim-bar-dot" aria-hidden="true"></span><span>${escapeHtml(names)} last seen offline</span></span><span class="slim-bar-actions"><a class="slim-bar-link" href="/ring/linked">Check</a></span></aside>`;
  }

  /** Calm single-line offline status bar (no troubleshooting lecture). */
  async function offlineNotice(
    offline: CameraRecord[],
    accountIds: string[],
    timeZone: string,
  ): Promise<string> {
    if (offline.length === 0) return '';
    const gaps = (
      await Promise.all(accountIds.map((id) => stores.archive.gaps(id, now(), now() + 1)))
    ).flat();
    const first = offline[0]!;
    const gap = gaps.find(
      ({ accountId, deviceId, endedAt }) =>
        accountId === first.accountId && deviceId === first.deviceId && endedAt === undefined,
    );
    const since = gap && dateAndTime(gap.startedAt, timeZone).date;
    const label =
      offline.length > 1
        ? `${offline.length} cameras offline`
        : gap
          ? `${first.name} offline · ${since === dateAndTime(now(), timeZone).date ? gapTimes(gap, timeZone) : `since ${since}${gap.startExact ? '' : ' or earlier'}`}`
          : `${first.name} offline`;
    return `<aside class="slim-bar warn"><span class="slim-bar-text"><span class="slim-bar-dot" aria-hidden="true"></span><span>${escapeHtml(label)}</span></span><span class="slim-bar-actions"><a class="slim-bar-link" href="/ring/linked">Cameras</a></span></aside>`;
  }

  /** Clean overflow menu (⋯) for adding a saved clip to an incident or opening extra parts. */
  function clipOverflow(
    clip: ClipRecord,
    files: string[],
    incidents: OpenIncident[],
    more: boolean,
    what: string,
  ): string {
    const own = incidents.filter(({ accountId }) => accountId === clip.accountId);
    const url = (incident: OpenIncident) => `/incidents/${encodeURIComponent(incident.id)}`;
    const inside = own
      .filter(({ clipIds }) => clipIds.has(clip.id))
      .map((incident) => `<a href="${url(incident)}">In ${escapeHtml(incident.title)}</a>`);
    const open = own
      .filter(({ clipIds }) => !clipIds.has(clip.id))
      .map(
        (incident) =>
          `<button type="submit" formaction="/api${url(incident)}/clips">${escapeHtml(incident.title)}</button>`,
      );
    const parts =
      files.length > 1
        ? files.map((id, i) => `<a href="${driveUrl(id)}">Open part ${i + 1}</a>`).join('')
        : files.length === 1
          ? `<a href="${driveUrl(files[0]!)}">Open in Google Drive</a>`
          : '';
    const held = cloudFiles(clip)
      .map((_id, i, all) => {
        const url = cloudUrl(clip, i + 1);
        const which = all.length > 1 ? ` part ${i + 1}` : '';
        return `<a href="${url}">Play${which}</a><a href="${url}${i > 0 ? '&amp;' : '?'}download=1">Download${which}</a>`;
      })
      .join('');
    const incidentItems =
      open.length > 0
        ? `<div class="clip-menu-head">Add to incident</div><form method="post"><input type="hidden" name="clipId" value="${escapeHtml(clip.id)}">${open.join('')}${more ? '<a href="/incidents">All incidents</a>' : ''}</form>`
        : '';
    const remove = held ? `<details class="clip-remove"><summary>Delete from Everkeep cloud</summary><form method="post" action="/api/clips/${encodeURIComponent(clip.id)}/delete"><button type="submit">Yes, delete clip</button></form></details>` : '';
    const items = `${parts}${held}${remove}${inside.join('')}${incidentItems}`;
    if (!items) return '';
    return `<details class="clip-more" name="clip-actions"><summary aria-label="More options for ${escapeHtml(what)}"><span aria-hidden="true">⋯</span></summary><div class="clip-menu">${items}</div></details>`;
  }

  function line(
    item: ArchiveItem,
    cameras: Map<string, CameraRecord>,
    timeZone: string,
    incidents: OpenIncident[],
    moreIncidents: boolean,
    current: (accountId: string) => boolean,
  ): string {
    const deviceId = (item.clip ?? item.gap).deviceId;
    const camera = cameras.get(deviceId);
    const name = escapeHtml(camera?.name ?? item.clip?.deviceName ?? 'Camera');
    if (item.gap) {
      const times = gapTimes(item.gap, timeZone, current(item.gap.accountId)).replace(/ (?=[AP]M)/g, '&nbsp;');
      return `<li class="clip-row"><div class="clip-main"><span class="thumb off"><span class="tick gap" aria-hidden="true">!</span></span><div class="clip-body"><p class="clip-title"><span class="bad">Offline</span> <span class="clip-cam"><span class="dot">·</span> ${name}</span></p><p class="clip-meta">${times}</p></div></div></li>`;
    }
    const { clip } = item;
    const { status } = clip;
    const { time } = dateAndTime(item.time, timeZone);
    const module = camera?.components?.find(({ id }) => id === clip.componentId)?.name;
    const where = `${name}${module ? ` (${escapeHtml(module)})` : ''}`;
    const length = clipLength(clip);
    const files = clip.saved?.fileIds ?? [];
    const primaryHref = files[0]
      ? driveUrl(files[0])
      : cloudFiles(clip).length > 0
        ? cloudUrl(clip)
        : undefined;
    // Each part brings its own dot, which is cut off when that part starts a new line.
    const part = (words: string, state?: string) =>
      ` <span class="part${state ? ` clip-state ${state}` : ''}"><span class="dot">·</span> ${words}</span>`;
    // Visual-first: saved clips show clean 2-line metadata (zero repeated "Saved on Google Drive").
    const statusBadge =
      status === 'saved'
        ? clip.partial
          ? part('Partial', 'waiting')
          : !clip.saved && !clip.cloud && item.onPc
            ? part('On PC', 'saved')
            : ''
        : [
            clip.status === 'waiting' ? waitingFor(clip.reason) : escapeHtml(clipStatus(clip, item.onPc)),
            ...(clip.partial && clip.status !== 'removed' ? ['Partial'] : []),
          ]
            .map((words) =>
              part(words, { waiting: 'waiting', removed: undefined, not_saved: 'bad' }[status]),
            )
            .join('');
    const inner = `${thumb(clip, camera)}<div class="clip-body"><p class="clip-title">${clipType(clip)} <span class="clip-cam"><span class="dot">·</span> ${where}</span></p><p class="clip-meta"><span>${time}</span>${length ? part(length) : ''}${statusBadge}</p></div>`;
    const main = primaryHref
      ? `<a class="clip-main" href="${primaryHref}">${inner}</a>`
      : `<div class="clip-main">${inner}</div>`;
    const menu =
      clip.status === 'saved'
        ? clipOverflow(clip, files, incidents, moreIncidents, `${where}, ${time}`)
        : deps.cloud && leftOut(clip) && clip.eventTime > now() - RING_KEEPS_MS
          ? `<form method="post" action="/api/cloud/save"><input type="hidden" name="clipId" value="${escapeHtml(clip.id)}"><button class="btn soft sm" type="submit"><span>Save<span class="sr-only"> ${where}, ${time}</span></span></button></form>`
          : '';
    return `<li class="clip-row" data-clip="${escapeHtml(clip.id)}" data-status="${clip.status}">${main}${menu}</li>`;
  }

  /** Passes one small picture from Ring to the customer, straight through. */
  router.get('/clips/:id/picture.jpg', async (req, res) => {
    const none = () => void res.status(404).end();
    const userId = deps.sessions.read(req);
    const user = userId ? await stores.users.findById(userId) : undefined;
    const clip = user && (await stores.clips.get(req.params.id));
    if (!clip) return none();
    const own = await stores.connections.listByUser(user.id);
    if (!own.some(({ accountId }) => accountId === clip.accountId)) return none();
    const cameras = await stores.cameras.list([clip.accountId]);
    const camera = cameras.find(({ deviceId }) => deviceId === clip.deviceId);
    if (!hasPicture(clip, camera, now())) return none();

    // Ring needs a moment that it recorded.
    const { start = clip.eventTime, end = clip.eventTime } = clip.recording ?? {};
    const at = Math.min(Math.max(clip.eventTime, start), end);
    const key = `${clip.accountId}:${clip.id}:${at}:${clip.componentId ?? ''}`;
    let pending = inFlightPictures.get(key);
    if (!pending) {
      pending = deps.connections
        .withAuth(clip.accountId, (auth) =>
          deps.client.downloadPicture(auth, clip.deviceId, { at, componentId: clip.componentId }),
        )
        .catch((error: unknown) => {
          // The list says everything without it, so a missing picture is not a problem to show.
          if (!(error instanceof RingApiError) && !(error instanceof NeedsRelinkError)) {
            deps.logger.error('picture not loaded', {
              accountId: clip.accountId,
              error: error instanceof Error ? error.name : 'unknown',
            });
          }
          return undefined;
        })
        .finally(() => {
          inFlightPictures.delete(key);
        });
      inFlightPictures.set(key, pending);
    }
    const picture = await pending;
    if (!picture) return none();
    // Only the customer's own browser may keep it, and not for long.
    res.set('Cache-Control', 'private, max-age=3600').type('jpeg').send(picture);
  });

  router.get('/clips', async (req, res) => {
    const userId = deps.sessions.read(req);
    const user = userId ? await stores.users.findById(userId) : undefined;
    if (!user) {
      send(res, 401, 'Not signed in', SIGN_IN);
      return;
    }
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const connections = await stores.connections.listByUser(user.id);
    const accountIds = connections.map(({ accountId }) => accountId);
    // While Ring is signed out, nothing is known about its cameras: the top of the page says why.
    const signedOut = new Set(
      connections.filter(({ status }) => status === 'needs_relink').map((c) => c.accountId),
    );
    await deps.coverage.checkFirst(accountIds.filter((id) => !signedOut.has(id)));
    const cameras = await stores.cameras.list(accountIds);
    const params = Object.fromEntries(
      Object.entries(req.query).filter((entry): entry is [string, string] => {
        return typeof entry[1] === 'string' && entry[1] !== '';
      }),
    );
    const search = parseSearch(params, cameras, timeZone, now());
    if (!search) {
      send(
        res,
        400,
        'That search did not work',
        '<p>Check the dates and try again. A time needs a date.</p><p><a href="/clips">All clips</a></p>',
      );
      return;
    }

    const accounts = await readAccounts(deps, connections, timeZone, now());
    const billing = new Map(
      await Promise.all(
        accountIds.map(async (id) => [id, await stores.billing.get(id)] as const),
      ),
    );
    const paid = (camera: CameraRecord) => isPaid(camera, billing.get(camera.accountId), now());
    const savable = accounts.flatMap((account) => account.savable);
    const current = (accountId: string) => deps.coverage.isCurrent(accountId) && !signedOut.has(accountId);
    const offline = savable.filter(
      (camera) => camera.online === false && !signedOut.has(camera.accountId),
    );
    const offlineNow = offline.filter((camera) => deps.coverage.isCurrent(camera.accountId));
    const offlineBefore = offline.filter((camera) => !deps.coverage.isCurrent(camera.accountId));

    // One more than a page, to know whether there is another one.
    const found = await stores.archive.search({
      ...search.query,
      accountIds,
      limit: PAGE_SIZE + 1,
    });
    const items = found.slice(0, PAGE_SIZE);
    const counts = await stores.archive.counts(accountIds, now() - RING_KEEPS_MS);

    const allIncidents = await stores.incidents.list(accountIds);
    const incidents = await Promise.all(
      accountIds
        .flatMap((id) =>
          allIncidents.filter(({ accountId }) => accountId === id).slice(0, INCIDENTS_OFFERED),
        )
        .map(async (incident) => ({
          ...incident,
          clipIds: new Set((await stores.incidents.listClips(incident.id)).map(({ id }) => id)),
        })),
    );

    const today = dateAndTime(now(), timeZone).date;
    // By the hour, because the day that clocks change is not 24 hours long.
    let before = now();
    while (dateAndTime(before, timeZone).date === today) before -= HOUR_MS;
    const yesterday = dateAndTime(before, timeZone).date;
    const heading = (date: string) => {
      const word = date === today ? 'Today' : date === yesterday ? 'Yesterday' : '';
      return word ? `<h2>${word} <span class="clip-date">${date}</span></h2>` : `<h2>${date}</h2>`;
    };

    const days = new Map<string, ArchiveItem[]>();
    for (const item of items) {
      const { date } = dateAndTime(item.time, timeZone);
      days.set(date, [...(days.get(date) ?? []), item]);
    }
    const byId = new Map(cameras.map((camera) => [camera.deviceId, camera]));
    const list = [...days].map(
      ([date, group]) =>
        `<section class="stack-sm">${heading(date)}<ul class="rows clip-list">${group.map((item) => line(item, byId, timeZone, incidents, allIncidents.length > incidents.length, current)).join('')}</ul></section>`,
    );
    const filtered = ['camera', 'type', 'show', 'from', 'to', 'view'].some((name) => params[name]);
    if (list.length === 0) {
      const [words, link] = filtered
        ? [
            params.show === 'offline'
              ? 'No offline times match this search.'
              : 'No clips match this search.',
            'Clear search',
          ]
        : params.after
          ? ['No earlier clips.', 'Newest clips']
          : ['', '']; // The top of the page already says what comes first.
      if (words) {
        list.push(
          `<div class="panel clip-empty"><p>${words}</p><a class="btn soft" href="/clips"><span>${link}</span></a></div>`,
        );
      }
    } else if (filtered && !params.after && found.length <= PAGE_SIZE) {
      list.unshift(
        `<p class="sub">${items.length} ${items.length === 1 ? 'result' : 'results'}</p>`,
      );
    }
    const next =
      found.length > PAGE_SIZE
        ? `<p><a class="pager" href="/clips?${escapeHtml(
            new URLSearchParams({ ...params, after: cursorText(items.at(-1)!) }).toString(),
          )}">Earlier</a></p>`
        : '';
    const number = (value: number) => value.toLocaleString('en-US');

    // The newest saved clip, and whether Ring has told us about anything after it.
    const [lastKept] = await stores.archive.search({ accountIds, show: 'kept', limit: 1 });
    // Until one is saved, look behind offline times for the newest event.
    const newest = await stores.archive.search({ accountIds, limit: lastKept ? 1 : 10 });
    const [latest] = newest;
    const newestClip = newest.find(({ clip }) => clip)?.clip;
    const lastClip = lastKept?.clip;
    const lastFile = lastClip?.saved?.fileIds[0];
    const lastSeen = lastClip && dateAndTime(lastClip.eventTime, timeZone);
    const last = lastClip &&
      lastSeen && {
        label: `${cameras.find(({ deviceId }) => deviceId === lastClip.deviceId)?.name ?? lastClip.deviceName ?? 'Camera'}, ${`${lastSeen.date}, ${lastSeen.time}`.replaceAll(' ', '\u00a0')}`,
        url: lastFile
          ? driveUrl(lastFile)
          : cloudFiles(lastClip).length > 0
            ? cloudUrl(lastClip)
            : undefined,
        recent: lastClip.eventTime > now() - DAY_MS,
        newest: latest?.clip?.id === lastClip.id,
      };
    const waiting = new Map(
      await Promise.all(
        accountIds.map(
          async (id) =>
            [id, (await stores.archive.counts([id], now() - RING_KEEPS_MS)).copying] as const,
        ),
      ),
    );
    const several = accounts.length > 1;
    /** What is true for one Ring account. `copying` can add up those that need the same. */
    const stepFor = (account: AccountState | undefined, copying: number, firstClip?: string) => {
      const isOffline = (camera: { deviceId: string }) =>
        offline.some(({ deviceId }) => deviceId === camera.deviceId);
      return nextStep({
        live: account?.plan === 'active' && account.place.saving,
        driveStatus: account?.place.driveStatus ?? 'none',
        driveFull: account?.place.driveFull ?? false,
        choosePlace: deps.cloud !== undefined,
        monthUsedUntil:
          account?.place.monthUsed && account.place.cloud
            ? dateAndTime(account.place.cloud.monthEnds, timeZone).date
            : undefined,
        pcStopped: account?.place.pc?.bad ? account.place.pc.label : undefined,
        pcResting: account?.place.resting,
        planActive: account?.plan === 'active',
        planUnknown: account?.plan === 'unknown',
        planEnded:
          account?.until !== undefined && account.plan !== 'active'
            ? dateAndTime(account.until, timeZone).date
            : undefined,
        ringSignedOut: account?.plan === 'signed_out',
        nothingToSave: !account || account.savable.length === 0,
        allEncrypted: account?.encrypted,
        several,
        noCameras: !account || account.cameras.length === 0,
        allOffline: !!account && account.savable.length > 0 && account.savable.every(isOffline),
        camerasUnsure: !!account && !deps.coverage.isCurrent(account.accountId),
        kept: counts.kept,
        copying,
        noRecording: newestClip?.status === 'not_saved' && newestClip.reason === 'no_recording',
        firstClip,
        last,
      });
    };
    const each = accounts.map((account) => ({
      account,
      step: stepFor(account, waiting.get(account.accountId)!),
    }));
    // Saving works if it works for one Ring account. Otherwise the first thing to do leads.
    const order: PlanState[] = ['signed_out', 'unknown', 'active', 'ended', 'new', 'blocked'];
    // Clips that wait are given up after a day, so a paid plan with a broken Google Drive leads
    // before a plan that Ring has not confirmed.
    const losing = ({ accountId, plan, place }: AccountState) =>
      plan === 'active' &&
      !place.saving &&
      (place.driveStatus === 'needs_reconnect' || waiting.get(accountId)! > 0);
    const rank = ({ account, step }: (typeof each)[number]) =>
      losing(account) ? -1 : order.indexOf(account.plan) * 2 + (step.action ? 0 : 1);
    const leader =
      each.find(({ account }) => account.plan === 'signed_out') ??
      each.find(({ account, step }) => step.live && !account.place.resting) ??
      each.find(({ step }) => step.live) ??
      [...each].sort((a, b) => rank(a) - rank(b))[0];
    const about = each
      .filter(({ account, step }) =>
        leader?.step.live
          ? step.live
          : account.plan === leader?.account.plan && step.status === leader.step.status,
      )
      .map(({ account }) => account);
    const copying = about.reduce((sum, { accountId }) => sum + waiting.get(accountId)!, 0);
    const motion = motionOff(about.filter(({ accountId }) => current(accountId)).flatMap((account) => account.savable));
    const step = stepFor(
      leader?.account,
      copying,
      motion.walkPast
        ? `Walk past ${motion.walkPast}.`
        : motion.off.length > 0
          ? `Motion off: ${new Intl.ListFormat('en-US').format(motion.off)}. Turn it on in the Ring app.`
          : undefined,
    );
    if (!step.live && about.length < accounts.length) {
      // An account is named by its cameras, which are not known while Ring has not listed them.
      const whose =
        step.status === WAITING_FOR_RING
          ? `For ${about.length} of ${accounts.length} Ring accounts.`
          : `For the ${about.map(({ label }) => label).join(' and the ')}.`;
      step.detail = step.detail ? `${whose} ${step.detail}` : whose;
    }
    const othersHtml = each
      .filter(
        ({ account, step: other }) =>
          !about.includes(account) &&
          !other.live &&
          other.action &&
          ['unknown', 'active'].includes(account.plan),
      )
      .slice(0, 1)
      .map(
        ({ account, step: other }) =>
          `<aside class="slim-bar warn"><span class="slim-bar-text"><span class="slim-bar-dot" aria-hidden="true"></span><span>${escapeHtml(`${other.status} · ${account.label}`)}</span></span><span class="slim-bar-actions"><a class="slim-bar-link" href="${escapeHtml(other.action!.href)}">${escapeHtml(other.action!.label)}</a></span></aside>`,
      )
      .join('');
    /** The status is that the computer is off, so nothing here says that clips are on their way. */
    const resting = step.live && leader?.account.place.resting === true;
    const statusPill = resting
      ? `<span class="pill"><span class="tick muted" aria-hidden="true">·</span>${escapeHtml(step.status)}</span>`
      : `<span class="pill ${step.live ? 'live' : 'warn'}"><span class="beat" aria-hidden="true"></span><span>${escapeHtml(step.status)}</span></span>`;

    const places = about.map(({ place }) => place);
    const pcs = places.flatMap(({ pc: one }) => one ?? []);
    const pc = pcs.find(({ bad }) => bad) ?? pcs.find(({ problem }) => problem) ?? pcs[0];
    const destPills = [
      places.some(({ cloud }) => inCloud(cloud))
        ? `<span class="pill"><span class="tick" aria-hidden="true">✓</span>${CLOUD}</span>`
        : '',
      places.some(({ driveFull }) => driveFull)
        ? step.live
          ? '<span class="pill"><span class="tick gap" aria-hidden="true">!</span>Drive full</span>'
          : ''
        : places.some(({ driveStatus }) => driveStatus === 'active')
          ? '<span class="pill"><span class="tick" aria-hidden="true">✓</span>Google Drive</span>'
          : '',
      // While nothing is saved, the status above says what is wrong with it.
      pc && !resting && (step.live || !pc.bad)
        ? `<span class="pill">${pcTick(pc)}PC or NAS${pc.problem ? `: ${pc.label}` : ''}</span>`
        : '',
    ]
      .filter(Boolean)
      .join('');

    const cloudBar = (tone: string, words: string, href: string, label: string) =>
      `<aside class="slim-bar${tone}"><span class="slim-bar-text"><span class="slim-bar-dot" aria-hidden="true"></span><span>${words}</span></span><span class="slim-bar-actions"><a class="slim-bar-link" href="${escapeHtml(href)}">${label}</a></span></aside>`;
    const lastDays = accounts.flatMap(({ place }) => place.cloud?.downloadUntil ?? []);
    const lastDayHtml =
      deps.cloud && lastDays.length > 0
        ? cloudBar(
            ' warn',
            `Download clips by ${dateAndTime(Math.min(...lastDays), timeZone).date}`,
            deps.cloud.downloadPath,
            'Download',
          )
        : '';
    // Where clips are saved somewhere else too, Settings says it and nothing is at stake here.
    const high = accounts.find(
      ({ place }) => inCloud(place.cloud) && place.cloud?.month === 'high' && !place.elsewhere,
    )?.place.cloud;
    const highHtml = high ? cloudBar('', percentUsed(high, '’s space'), '/ring/linked', 'Manage') : '';

    const offlineHtml =
      // After that day the clips are gone, so nothing else comes before it.
      lastDayHtml ||
      othersHtml ||
      (await offlineNotice(offlineNow, accountIds, timeZone)) ||
      unsureNotice(offlineBefore) ||
      // Someone can want motion off, so this is only said until the first clip. Without a
      // camera to walk past instead, the card above says it.
      (step.live && counts.kept === 0 && motion.walkPast ? motionOffNotice(motion.off) : '') ||
      highHtml;

    // Never stack an upsell bar beneath an offline/status bar: at most one slim bar on screen.
    const known = accounts.filter(
      ({ accountId }) => current(accountId) && deps.coverage.isPlanCurrent(accountId),
    );
    // The first clip comes first: until one is saved, the card above says the one thing to do.
    const uncovered =
      step.live && counts.kept > 0 && !filtered && !offlineHtml
        ? known.flatMap((account) =>
            account.cameras.filter((camera) => camera.isCamera && camera.encrypted === false && !paid(camera)),
          )
        : [];
    // A rename or reorder keeps a dismissal. A replacement with the same name does not.
    let nudgeHtml = '';
    const first = uncovered[0];
    if (first) {
      const keys = uncovered.map(({ accountId, deviceId }) =>
        createHash('sha256').update(JSON.stringify([accountId, deviceId])).digest('base64url'),
      );
      const active = known.some(({ accountId, plan }) => accountId === first.accountId && plan === 'active');
      const anchor = active ? '#' + addCamerasAnchor(first.accountId) : '';
      const one = uncovered.length === 1;
      // The same 7 days as the camera list this leads to, so both give one number.
      let missed = 0;
      for (const accountId of new Set(uncovered.map((camera) => camera.accountId))) {
        const counted = await stores.archive.missed(accountId, now() - 7 * DAY_MS);
        for (const camera of uncovered) {
          if (camera.accountId === accountId) missed += counted.get(camera.deviceId) ?? 0;
        }
      }
      const cost = one ? '$2.99/mo' : '$2.99/mo each';
      nudgeHtml = `<aside class="slim-bar" data-coverage-nudge data-coverage-key="${keys.join(' ')}">
  <span class="slim-bar-text"><span class="slim-bar-dot" aria-hidden="true"></span><span class="offer-text"><span>${one ? escapeHtml(first.name) : `${uncovered.length} cameras`} not in plan</span><span class="offer-why">${missed > 0 ? `${clipsNotSaved(missed)} · ` : ''}${cost}</span></span></span>
  <span class="slim-bar-actions"><a class="slim-bar-link" href="/ring/linked${anchor}">Add</a><button class="icon-btn" type="button" data-dismiss-nudge aria-label="Dismiss">×</button></span>
</aside>`;
    }

    const older = counts.older
      ? `<a class="pill" href="/clips?view=older">${number(counts.older)} past 180d</a>`
      : '';
    const words = step.headline
      ? `<p class="headline">${escapeHtml(step.headline)}</p>`
      : `<div class="vault-stat"><div class="num">${number(counts.kept)}</div><p class="what">${counts.kept === 1 ? 'clip saved' : 'clips saved'}${step.live && copying ? ` · ${number(copying)} ${resting ? 'waiting' : 'copying'}` : ''}</p></div>`;
    // The total alone does not say what the last bill paid for. In the first month it is the same number.
    const recent =
      step.live && !step.headline
        ? (await stores.archive.tally(accountIds, [{ from: now() - 30 * DAY_MS, before: now() }])).saved
        : 0;
    const recently =
      recent > 0 && recent < counts.kept
        ? `<p class="sub">${number(recent)} in the last 30 days</p>`
        : '';
    const action = step.action
      ? `<a class="btn gold" href="${escapeHtml(step.action.href)}"><span>${escapeHtml(step.action.label)}</span></a>`
      : '';
    const hero = `class="vault m-live${step.live ? ' is-live' : ''}${step.first ? ' m-first' : ''}" data-state="${step.live && !resting && copying > 0 ? 'copying' : 'idle'}" data-kept="${counts.kept}">
  ${auroraBannerSvg(960, 220, 'cl', true)}
  <div class="pills">${statusPill}${destPills}${older}</div>
  <div>
    ${words}
    ${recently}
    ${step.detail ? `<p class="sub">${escapeHtml(step.detail).replace(` · ${PRICE}`, `<span class="dot"> · </span><strong>${PRICE}</strong>`)}</p>` : ''}
    ${action}
  </div>
</section>`;
    const notice = `<div data-live-notice${offlineHtml ? '' : ' hidden'}>${offlineHtml}</div>`;
    const offer = `<div data-live-offer${nudgeHtml ? '' : ' hidden'}>${nudgeHtml}</div>`;
    const clips = `<div class="stack" data-live-list>${list.join('')}${next}</div>`;
    const version = createHash('sha256').update(hero + notice + offer + clips).digest('base64url');
    if (req.get('Everkeep-Version') === version) {
      res.status(204).end();
      return;
    }

    // Keep Origin on incident form posts without sending clip searches to Drive.
    res.set('Referrer-Policy', 'same-origin');
    send(
      res,
      200,
      search.older ? 'Past 180 days' : 'Clips',
      `<section data-live-poll data-version="${version}" ${hero}
<p class="sr-only" role="status" data-live-said></p>
${notice}
${offer}
${items.length > 0 || filtered ? filters(params, cameras, search.older) : ''}
${clips}`,
      { nav: 'clips' },
    );
  });

  return router;
}
