/** The searchable archive: every clip, and every time a camera was offline. */
import { createHash } from 'node:crypto';
import { Router } from 'express';
import type { DriveDestination } from '../drive/destination.js';
import { escapeHtml } from '../html.js';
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
import { auroraBannerSvg } from '../ui/pine.js';
import { DEFAULT_TIME_ZONE, send } from './account.js';
import { readLiveStatus } from './ui.js';

export interface ArchiveRouterDeps {
  sessions: Sessions;
  stores: Stores;
  drive?: DriveDestination;
  /** The PC and NAS program is switched on. */
  pc: boolean;
  now?: () => number;
}

/** Ring keeps videos for at most this long. */
export const RING_KEEPS_MS = 180 * 24 * 60 * 60_000;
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

  function filters(params: Record<string, string>, cameras: CameraRecord[], older: boolean) {
    const shows = Object.entries(SHOWS).filter(([value]) => value !== 'pc' || deps.pc);
    return `<form class="panel filter-bar" method="get" action="/clips">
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
</form>`;
  }

  function line(item: ArchiveItem, cameras: Map<string, CameraRecord>, timeZone: string): string {
    const deviceId = (item.clip ?? item.gap).deviceId;
    const camera = cameras.get(deviceId);
    const name = escapeHtml(camera?.name ?? item.clip?.deviceName ?? 'Camera');
    if (item.gap) return `<li>${name} offline ${gapTimes(item.gap, timeZone)}</li>`;
    const { clip } = item;
    const module = camera?.components?.find(({ id }) => id === clip.componentId)?.name;
    const files = clip.saved?.fileIds ?? [];
    const links = files.map((id, index) => {
      const part = files.length > 1 ? ` part ${index + 1}` : '';
      return ` <a href="https://drive.google.com/file/d/${encodeURIComponent(id)}/view">Open${part} in Google Drive</a>`;
    });
    return `<li>${dateAndTime(item.time, timeZone).time} ${clipType(clip)}, ${name}${
      module ? ` (${escapeHtml(module)})` : ''
    }. ${clipStatus(clip, item.onPc)}.${clip.partial ? ' Ring had only part of it.' : ''}${links.join('')}</li>`;
  }

  router.get('/clips', async (req, res) => {
    const userId = deps.sessions.read(req);
    const user = userId ? await stores.users.findById(userId) : undefined;
    if (!user) {
      send(res, 401, 'Not signed in', '<p>Open Everkeep again from the Ring app.</p>');
      return;
    }
    const timeZone = user.timeZone ?? DEFAULT_TIME_ZONE;
    const accountIds = (await stores.connections.listByUser(user.id)).map(
      (connection) => connection.accountId,
    );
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
          : '<div class="panel"><p>No clips yet. The next motion or doorbell clip will show up here.</p><p class="sub">Linking worked. A doorbell press tests it.</p></div>',
      );
    }
    const next =
      found.length > PAGE_SIZE
        ? `<p><a class="pager" href="/clips?${escapeHtml(
            new URLSearchParams({ ...params, after: cursorText(items.at(-1)!) }).toString(),
          )}">Earlier</a></p>`
        : '';
    const number = (value: number) => value.toLocaleString('en-US');
    const warn = (text: string) =>
      `<span class="pill warn"><span class="beat" aria-hidden="true"></span><span>${text}</span></span>`;
    const statusPill = liveStatus.live
      ? `<span class="pill live"><span class="beat" aria-hidden="true"></span><span>${liveStatus.copying > 0 ? 'Copying new clip' : 'Saving new clips'}</span></span>`
      : liveStatus.driveStatus === 'needs_reconnect'
        ? warn('Google Drive signed out · Reconnect today')
        : liveStatus.driveFull && liveStatus.planActive
          ? warn('Google Drive is full · Free up space today')
          : warn('Saving is paused');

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
    const uncoveredCameras: string[] = [];
    if (liveStatus.live) {
      for (const accountId of accountIds) {
        const billing = await stores.billing.get(accountId);
        const activeCoverage = (billing?.coverage ?? []).filter((e) => e.expiresAt > now());
        for (const cam of cameras) {
          if (cam.accountId !== accountId || cam.removedAt || !cam.isCamera || cam.encrypted !== false) {
            continue;
          }
          const covered = activeCoverage.some(
            (e) =>
              e.deviceIds.includes(cam.deviceId) ||
              (cam.locationId !== undefined && e.locationIds.includes(cam.locationId)),
          );
          if (!covered) uncoveredCameras.push(cam.name);
        }
      }
    }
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

    const hero = `class="vault m-live${liveStatus.live ? ' is-live' : ''}" data-state="${liveStatus.live && liveStatus.copying > 0 ? 'copying' : 'idle'}">
  ${auroraBannerSvg(960, 220, 'cl')}
  <div class="pills">${statusPill}${destPills}<a class="pill" href="/clips?view=older">${number(counts.older)} past 180 days</a></div>
  <div>
    <div class="num">${number(counts.kept)}</div>
    <p class="what">${counts.kept === 1 ? 'clip' : 'clips'} kept.${counts.copying ? ` ${number(counts.copying)} not copied yet.` : ''}</p>
  </div>
</section>`;
    // An open page swaps these three parts, so its version is made from every word in them.
    const offer = `<div data-live-offer${nudgeHtml ? '' : ' hidden'}>${nudgeHtml}</div>`;
    const clips = `<div class="stack" data-live-list>${list.join('')}${next}</div>`;
    const version = createHash('sha256').update(hero + offer + clips).digest('base64url');
    if (req.get('Everkeep-Version') === version) {
      res.status(204).end();
      return;
    }

    send(
      res,
      200,
      search.older ? 'Past 180 days' : 'Clips',
      `<section data-live-poll data-version="${version}" ${hero}
${offer}
${filters(params, cameras, search.older)}
${clips}
<p class="sub"><a href="/incidents">Incidents</a> · <a href="/ring/linked">Your cameras</a></p>`,
      { nav: 'clips' },
    );
  });

  return router;
}
