/** The searchable archive: every clip, and every time a camera was offline. */
import { Router } from 'express';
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
import { dateAndTime, endOf, startOf } from '../time.js';
import { DEFAULT_TIME_ZONE, send } from './account.js';

export interface ArchiveRouterDeps {
  sessions: Sessions;
  stores: Stores;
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
  if (from && (query.from = startOf(from, fromTime, timeZone)) === undefined) return undefined;
  if (to && (query.before = endOf(to, toTime, timeZone)) === undefined) return undefined;
  if (after && !(query.after = parseCursor(after))) return undefined;
  if (view && view !== 'older') return undefined;
  if (view) {
    query.before = Math.min(query.before ?? Infinity, now - RING_KEEPS_MS);
    query.show ??= 'kept';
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
    return `<form method="get" action="/clips">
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
<button type="submit">Search</button> <a href="/clips">Clear</a>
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
        `<h2>${date}</h2><ul>${group.map((item) => line(item, byId, timeZone)).join('')}</ul>`,
    );
    if (list.length === 0) {
      list.push(
        Object.keys(params).length > 0
          ? '<p>Nothing found.</p>'
          : '<p>No clips yet. The next motion or doorbell clip will show up here.</p>',
      );
    }
    const next =
      found.length > PAGE_SIZE
        ? `<p><a href="/clips?${escapeHtml(
            new URLSearchParams({ ...params, after: cursorText(items.at(-1)!) }).toString(),
          )}">Earlier</a></p>`
        : '';
    const number = (value: number) => value.toLocaleString('en-US');
    send(
      res,
      200,
      search.older ? 'Past 180 days' : 'Clips',
      `<p>${number(counts.kept)} clips kept. <a href="/clips?view=older">${number(counts.older)} past 180 days</a>.${
        counts.copying ? ` ${number(counts.copying)} not copied yet.` : ''
      }</p>
${filters(params, cameras, search.older)}
${list.join('')}${next}
<p><a href="/ring/linked">Your cameras</a></p>`,
    );
  });

  return router;
}
