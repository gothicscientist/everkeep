/** The searchable archive: every clip, and every time a camera was offline. */
import { createHash } from 'node:crypto';
import { Router } from 'express';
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
  NotSavedReason,
  OfflineGap,
  Stores,
} from '../store/types.js';
import { dateAndTime, intersect, timeRanges } from '../time.js';
import { isPaid, nextStep } from '../ui/nextStep.js';
import { auroraBannerSvg } from '../ui/pine.js';
import { DEFAULT_TIME_ZONE, send, SIGN_IN } from './account.js';
import { readLiveStatus } from './ui.js';

export interface ArchiveRouterDeps {
  sessions: Sessions;
  stores: Stores;
  client: RingClient;
  connections: RingConnections;
  logger: Logger;
  drive?: DriveDestination;
  /** The PC and NAS program is switched on. */
  pc: boolean;
  /** False when Ring did not answer the latest camera check of this account. */
  isCurrent: (accountId: string) => boolean;
  now?: () => number;
}

/** Ring keeps videos for at most this long. */
export const RING_KEEPS_MS = 180 * 24 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const PAGE_SIZE = 50;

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
  copying: 'Copying',
  not_saved: 'Not saved',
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
  no_recording: 'Ring had no recording',
  storage_full: 'Google Drive was full',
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

export function clipStatus(clip: ClipRecord, onPc: boolean): string {
  const places = [onPc && 'PC or NAS', clip.saved && 'Google Drive'].filter(Boolean);
  if (clip.status === 'saved') return `Saved on ${places.join(' and ') || 'your computer'}`;
  if (clip.status === 'waiting') return (clip.reason && WAITING[clip.reason]) ?? 'Copying';
  return `Not saved${clip.reason ? `: ${NOT_SAVED[clip.reason]}` : ''}`;
}

/** Waiting is not a failure: only a clip that was not saved gets the red mark. */
export function clipTick(status: ClipRecord['status']): string {
  const [cls, mark] =
    status === 'saved' ? ['', '✓'] : status === 'waiting' ? [' busy', '…'] : [' gap', '!'];
  return `<span class="tick${cls}" aria-hidden="true">${mark}</span>`;
}

/** Says "or earlier" when we only found out later. */
export function gapTimes(gap: OfflineGap, timeZone: string): string {
  const start = dateAndTime(gap.startedAt, timeZone);
  const from = `${start.time}${gap.startExact ? '' : ' or earlier'}`;
  if (gap.endedAt === undefined) return `since ${from}`;
  const end = dateAndTime(gap.endedAt, timeZone);
  const day = end.date === start.date ? '' : `${end.date}, `;
  return `from ${from} to ${day}${end.time}${gap.endExact ? '' : ' or earlier'}`;
}

/** Ring makes pictures only from recordings that it still has and that we can read. */
function hasPicture(clip: ClipRecord, camera: CameraRecord | undefined, now: number): boolean {
  return (
    clip.status !== 'not_saved' &&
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

  function filters(params: Record<string, string>, cameras: CameraRecord[], older: boolean) {
    const shows = Object.entries(SHOWS).filter(([value]) => value !== 'pc' || deps.pc);
    // Closed until it is needed, so the newest clip is on the first screen.
    return `<details class="panel search"${Object.keys(params).some((name) => name !== 'view' && name !== 'after') ? ' open' : ''}>
<summary>Search clips</summary>
<form class="filter-bar" method="get" action="/clips">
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
<div class="row"><button class="btn sm" type="submit"><span>Search</span></button> <a class="btn soft sm" href="/clips"><span>Clear</span></a></div>
</form>
</details>`;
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

  /** What Ring said before it stopped answering, told as the past. */
  function unsureNotice(offline: CameraRecord[]): string {
    if (offline.length === 0) return '';
    const lines = offline.map(
      ({ name }) => `<strong>${escapeHtml(name)} was offline when Ring last told us</strong>`,
    );
    return `<aside class="notice">${lines.join('')}<p>Ring did not answer the last time we asked, so this may have changed. <a href="/ring/linked">Check again</a></p></aside>`;
  }

  /** Paid cameras that are offline right now. Only those cost the customer clips. */
  async function offlineNotice(
    offline: CameraRecord[],
    accountIds: string[],
    timeZone: string,
  ): Promise<string> {
    if (offline.length === 0) return '';
    const gaps = (
      await Promise.all(accountIds.map((id) => stores.archive.gaps(id, now(), now() + 1)))
    ).flat();
    const today = dateAndTime(now(), timeZone).date;
    const lines = offline.map((camera) => {
      const gap = gaps.find(
        ({ accountId, deviceId, endedAt }) =>
          accountId === camera.accountId && deviceId === camera.deviceId && endedAt === undefined,
      );
      if (!gap) return `<strong>${escapeHtml(camera.name)} is offline</strong>`;
      const { date } = dateAndTime(gap.startedAt, timeZone);
      return `<strong>${escapeHtml(camera.name)} is offline ${gapTimes(gap, timeZone)}${date === today ? '' : `, ${date}`}</strong>`;
    });
    return `<aside class="notice warn">${lines.join('')}<p>${lines.length === 1 ? 'It records nothing until it is back. Check its' : 'They record nothing until they are back. Check their'} power and Wi-Fi.</p></aside>`;
  }

  function line(item: ArchiveItem, cameras: Map<string, CameraRecord>, timeZone: string): string {
    const deviceId = (item.clip ?? item.gap).deviceId;
    const camera = cameras.get(deviceId);
    const name = escapeHtml(camera?.name ?? item.clip?.deviceName ?? 'Camera');
    if (item.gap) {
      return `<li class="clip-row"><span class="thumb off"></span><div class="grow">${name} offline ${gapTimes(item.gap, timeZone)}</div></li>`;
    }
    const { clip } = item;
    const module = camera?.components?.find(({ id }) => id === clip.componentId)?.name;
    const files = clip.saved?.fileIds ?? [];
    const links = files.map((id, index) => {
      const part = files.length > 1 ? ` part ${index + 1}` : '';
      return ` <a href="${driveUrl(id)}">Open${part} in Google Drive</a>`;
    });
    return `<li class="clip-row" data-clip="${escapeHtml(clip.id)}" data-status="${clip.status}">${thumb(clip, camera)}<div class="grow">${dateAndTime(item.time, timeZone).time} ${clipType(clip)}, ${name}${
      module ? ` (${escapeHtml(module)})` : ''
    }. ${clipStatus(clip, item.onPc)}.${clip.partial ? ' Ring had only part of it.' : ''}${links.join('')}</div></li>`;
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

    const liveStatus = await readLiveStatus(
      { stores, drive: deps.drive, pc: deps.pc },
      accountIds,
      now(),
    );
    const billing = new Map(
      await Promise.all(
        accountIds.map(async (id) => [id, await stores.billing.get(id)] as const),
      ),
    );
    const present = cameras.filter((camera) => !camera.removedAt);
    const paid = (camera: CameraRecord) => isPaid(camera, billing.get(camera.accountId), now());
    const savable = present.filter((camera) => camera.encrypted !== true && paid(camera));
    // While Ring is signed out, nothing is known about its cameras: the top of the page says why.
    const signedOut = new Set(
      connections.filter(({ status }) => status === 'needs_relink').map((c) => c.accountId),
    );
    const offline = savable.filter(
      (camera) => camera.online === false && !signedOut.has(camera.accountId),
    );
    const offlineNow = offline.filter((camera) => deps.isCurrent(camera.accountId));
    const offlineBefore = offline.filter((camera) => !deps.isCurrent(camera.accountId));

    // One more than a page, to know whether there is another one.
    const found = await stores.archive.search({
      ...search.query,
      accountIds,
      limit: PAGE_SIZE + 1,
    });
    const items = found.slice(0, PAGE_SIZE);
    const counts = await stores.archive.counts(accountIds, now() - RING_KEEPS_MS);

    const days = new Map<string, ArchiveItem[]>();
    for (const item of items) {
      const { date } = dateAndTime(item.time, timeZone);
      days.set(date, [...(days.get(date) ?? []), item]);
    }
    const byId = new Map(cameras.map((camera) => [camera.deviceId, camera]));
    const list = [...days].map(
      ([date, group]) =>
        `<section class="stack-sm"><h2>${date}</h2><ul class="rows">${group.map((item) => line(item, byId, timeZone)).join('')}</ul></section>`,
    );
    if (list.length === 0) {
      list.push(
        Object.keys(params).length > 0
          ? '<div class="panel"><p>Nothing found.</p></div>'
          : '<div class="panel"><p>No clips yet.</p></div>',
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
    const [latest] = await stores.archive.search({ accountIds, limit: 1 });
    const lastClip = lastKept?.clip;
    const lastFile = lastClip?.saved?.fileIds[0];
    const lastSeen = lastClip && dateAndTime(lastClip.eventTime, timeZone);
    const step = nextStep({
      ...liveStatus,
      planEnded:
        !liveStatus.planActive && liveStatus.paidThrough !== undefined
          ? dateAndTime(liveStatus.paidThrough, timeZone).date
          : undefined,
      ringSignedOut: connections.some(({ status }) => status === 'needs_relink'),
      nothingToSave: savable.length === 0,
      noCameras: present.length === 0,
      allOffline: offline.length > 0 && offline.length === savable.length,
      offlineUnsure: offlineBefore.length > 0,
      last: lastClip &&
        lastSeen && {
          label: `${cameras.find(({ deviceId }) => deviceId === lastClip.deviceId)?.name ?? lastClip.deviceName ?? 'Camera'}, ${lastSeen.date}, ${lastSeen.time}`,
          url: lastFile && driveUrl(lastFile),
          recent: lastClip.eventTime > now() - DAY_MS,
          newest: latest?.clip?.id === lastClip.id,
        },
    });
    const statusPill = `<span class="pill ${step.live ? 'live' : 'warn'}"><span class="beat" aria-hidden="true"></span><span>${escapeHtml(step.status)}</span></span>`;

    const destPills = [
      liveStatus.driveStatus !== 'active'
        ? ''
        : !liveStatus.driveFull
          ? '<span class="pill"><span class="tick" aria-hidden="true">✓</span>Google Drive</span>'
          : liveStatus.live
            ? '<span class="pill"><span class="tick gap" aria-hidden="true">!</span>Google Drive is full</span>'
            : '',
      deps.pc && liveStatus.pcPaired > 0
        ? '<span class="pill"><span class="tick" aria-hidden="true">✓</span>PC or NAS</span>'
        : '',
    ]
      .filter(Boolean)
      .join('');

    // Conditional uncovered-camera nudge (only when saving works, never for encrypted/unknown devices).
    const uncoveredCameras = step.live
      ? present
          .filter((camera) => camera.isCamera && camera.encrypted === false && !paid(camera))
          .map((camera) => camera.name)
      : [];
    const nudgeHtml =
      uncoveredCameras.length > 0
        ? `<aside class="nudge" data-coverage-nudge data-coverage-key="${escapeHtml(uncoveredCameras.join(','))}">
  <div class="stack-sm">
    <strong>${uncoveredCameras.length} ${uncoveredCameras.length === 1 ? 'camera is' : 'cameras are'} not backed up yet</strong>
    <p class="sub">${escapeHtml(uncoveredCameras.join(', '))} · $2.99 each per month in Ring My Apps.</p>
  </div>
  <div class="row">
    <a class="btn gold sm" href="/ring/linked"><span>Review cameras</span></a>
    <button class="btn soft sm" type="button" data-dismiss-nudge><span>Dismiss</span></button>
  </div>
</aside>`
        : '';

    const older = counts.older
      ? `<a class="pill" href="/clips?view=older">${number(counts.older)} past 180 days</a>`
      : '';
    const words = step.headline
      ? `<p class="headline">${escapeHtml(step.headline)}</p>`
      : `<div class="num">${number(counts.kept)}</div>
    <p class="what">${counts.kept === 1 ? 'clip' : 'clips'} kept.${step.live && counts.copying ? ` ${number(counts.copying)} not copied yet.` : ''}</p>`;
    const action = step.action
      ? `<a class="btn gold" href="${escapeHtml(step.action.href)}"><span>${escapeHtml(step.action.label)}</span></a>`
      : '';
    const hero = `class="vault m-live${step.live ? ' is-live' : ''}${step.first ? ' m-first' : ''}" data-state="${step.live && liveStatus.copying > 0 ? 'copying' : 'idle'}" data-kept="${counts.kept}">
  ${auroraBannerSvg(960, 220, 'cl')}
  <div class="pills">${statusPill}${destPills}${older}</div>
  <div>
    ${words}
    ${step.detail ? `<p class="sub">${escapeHtml(step.detail)}</p>` : ''}
    ${action}
  </div>
</section>`;
    const offlineHtml =
      (await offlineNotice(offlineNow, accountIds, timeZone)) + unsureNotice(offlineBefore);
    const notice = `<div data-live-notice${offlineHtml ? '' : ' hidden'}>${offlineHtml}</div>`;
    // An open page swaps these parts, so its version is made from every word in them.
    const offer = `<div data-live-offer${nudgeHtml ? '' : ' hidden'}>${nudgeHtml}</div>`;
    const clips = `<div class="stack" data-live-list>${list.join('')}${next}</div>`;
    const version = createHash('sha256').update(hero + notice + offer + clips).digest('base64url');
    if (req.get('Everkeep-Version') === version) {
      res.status(204).end();
      return;
    }

    send(
      res,
      200,
      search.older ? 'Past 180 days' : 'Clips',
      `<section data-live-poll data-version="${version}" ${hero}
<p class="sr-only" role="status" data-live-said></p>
${notice}
${offer}
${items.length > 0 || Object.keys(params).length > 0 ? filters(params, cameras, search.older) : ''}
${clips}
<p class="sub"><a href="/incidents">Incidents</a> · <a href="/ring/linked">Your cameras</a></p>`,
      { nav: 'clips' },
    );
  });

  return router;
}
