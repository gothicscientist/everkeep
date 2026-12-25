/** The searchable archive: every clip, and every time a camera was offline. */
import { createHash } from 'node:crypto';
import { Router } from 'express';
import type { Coverage } from '../backup/coverage.js';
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
  NotSavedReason,
  OfflineGap,
  Stores,
} from '../store/types.js';
import { dateAndTime, intersect, timeRanges } from '../time.js';
import { howToAdd, isWorthAdding, noPlace, PRESSES_ONLY, savingState } from '../ui/cameraSaving.js';
import { isPaid, nextStep } from '../ui/nextStep.js';
import { auroraBannerSvg } from '../ui/pine.js';
import { DEFAULT_TIME_ZONE, send, SIGN_IN } from './account.js';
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

/** Such as "42s" or "1m 35s". Empty when there is no video, or its length is not known. */
function clipLength(clip: ClipRecord): string {
  const video = clip.status === 'not_saved' ? undefined : (clip.saved ?? clip.recording);
  const seconds = video ? Math.round((video.end - video.start) / 1000) : 0;
  if (!(seconds > 0)) return '';
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** Waiting is not a failure: only a clip that was not saved gets the red mark. */
export function clipTick(status: ClipRecord['status']): string {
  const [cls, mark] =
    status === 'saved' ? ['', '✓'] : status === 'waiting' ? [' busy', '…'] : [' gap', '!'];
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
    const shows = Object.entries(SHOWS).filter(([value]) => value !== 'pc' || deps.pc);
    const active = chips(params, cameras);
    // Closed, so the newest clip is on the first screen. The chips say what is active.
    return `<div class="stack-sm">
<details class="panel search clip-search">
<summary>${active ? 'Change search' : 'Search clips'}</summary>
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

  /** What Ring said before it stopped answering, told as the past. */
  function unsureNotice(offline: CameraRecord[]): string {
    if (offline.length === 0) return '';
    const lines = offline.map(
      ({ name }) => `<strong>${escapeHtml(name)} was offline when Ring last told us</strong>`,
    );
    return `<aside class="notice">${lines.join('')}<p>Ring did not answer the last time we asked, so this may have changed. <a href="/ring/linked">Check again</a></p></aside>`;
  }

  /** Paid cameras that are encrypted. Neutral: keeping encryption on is a fair choice. */
  function encryptedNotice(names: string[]): string {
    if (names.length === 0) return '';
    const list = escapeHtml(new Intl.ListFormat('en-US').format(names));
    return `<aside class="notice"><strong>${list} ${names.length === 1 ? 'is' : 'are'} not being saved</strong><p>In your plan, but video encryption is on. <a href="/ring/linked">See your cameras</a></p></aside>`;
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

  /** Adds a saved clip to a case without leaving the list to look for it again. */
  function addToIncident(clip: ClipRecord, incidents: OpenIncident[], more: boolean, what: string) {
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
    if (open.length === 0) return inside.join('');
    return `${inside.join('')}<details class="clip-add"><summary>Add to incident<span class="sr-only">: ${what}</span></summary><form method="post"><input type="hidden" name="clipId" value="${escapeHtml(clip.id)}">${open.join('')}${more ? '<a href="/incidents">All incidents</a>' : ''}</form></details>`;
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
      return `<li class="clip-row"><span class="thumb off"><span class="tick gap" aria-hidden="true">!</span></span><div class="clip-body"><p class="clip-top"><strong class="bad">Offline</strong> ${times}</p><p class="clip-where">${name}</p></div></li>`;
    }
    const { clip } = item;
    const { time } = dateAndTime(item.time, timeZone);
    const module = camera?.components?.find(({ id }) => id === clip.componentId)?.name;
    const where = `${name}${module ? ` (${escapeHtml(module)})` : ''}`;
    const length = clipLength(clip);
    const files = clip.saved?.fileIds ?? [];
    const links = files.map((id, index) => {
      // Two long links would not fit on a phone, and the line above says where the parts are.
      const label =
        files.length > 1
          ? `Open part ${index + 1}<span class="sr-only"> in Google Drive: ${where}, ${time}</span>`
          : `Open in Google Drive<span class="sr-only">: ${where}, ${time}</span>`;
      return `<a href="${driveUrl(id)}">${label}</a>`;
    });
    const actions = `${links.join('')}${
      clip.status === 'saved'
        ? addToIncident(clip, incidents, moreIncidents, `${where}, ${time}`)
        : ''
    }`;
    const tone = { saved: 'saved', waiting: 'waiting', not_saved: 'bad' }[clip.status];
    return `<li class="clip-row" data-clip="${escapeHtml(clip.id)}" data-status="${clip.status}">${thumb(clip, camera)}<div class="clip-body"><p class="clip-top"><strong>${time}</strong> ${clipType(clip)}</p><p class="clip-where">${where}${length ? ` · ${length}` : ''}</p><p class="clip-state ${tone}">${clipStatus(clip, item.onPc)}${clip.partial ? '. Ring had only part of it.' : ''}</p></div>${actions ? `<div class="clip-actions">${actions}</div>` : ''}</li>`;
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
    /** Why a camera saves nothing now. Empty when it saves, or when that is not known. */
    const whyNotSaved = (camera: CameraRecord): string => {
      const account = accounts.find(({ accountId }) => accountId === camera.accountId);
      if (!account || signedOut.has(camera.accountId)) return '';
      const name = escapeHtml(camera.name);
      const state = savingState(camera, {
        paid: paid(camera),
        planKnown: deps.coverage.isPlanCurrent(camera.accountId),
        current: current(camera.accountId),
        place: account.place.state,
      });
      if (state === 'plan_unknown') {
        return `Ring did not answer, so Everkeep cannot tell whether ${name} is in your plan.`;
      }
      if (!current(camera.accountId)) return '';
      const reason =
        state === 'encrypted'
          ? 'video encryption is on'
          : state === 'not_in_plan' && account.plan === 'active'
            ? 'it is not in your plan'
            : state === 'no_place' && account.place.state !== 'ready'
              ? noPlace(account.place.state, deps.pc)
              : '';
      return reason && `${name} is not being saved now: ${reason}.`;
    };
    const filtered = ['camera', 'type', 'show', 'from', 'to', 'view'].some((name) => params[name]);
    if (list.length === 0) {
      // Older clips can exist, so this says only what is true now.
      const searched = params.camera
        ? cameras.find((camera) => camera.deviceId === params.camera && !camera.removedAt)
        : undefined;
      const why = searched && (searched.isCamera || paid(searched)) ? whyNotSaved(searched) : '';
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
          `<div class="panel clip-empty"><p>${words}</p>${why ? `<p class="sub">${why}</p>` : ''}<a class="btn soft" href="/clips"><span>${link}</span></a></div>`,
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
    const [latest] = await stores.archive.search({ accountIds, limit: 1 });
    const lastClip = lastKept?.clip;
    const lastFile = lastClip?.saved?.fileIds[0];
    const lastSeen = lastClip && dateAndTime(lastClip.eventTime, timeZone);
    const last = lastClip &&
      lastSeen && {
        label: `${cameras.find(({ deviceId }) => deviceId === lastClip.deviceId)?.name ?? lastClip.deviceName ?? 'Camera'}, ${lastSeen.date}, ${lastSeen.time}`,
        url: lastFile && driveUrl(lastFile),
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
    const stepFor = (account: AccountState | undefined, copying: number) => {
      const isOffline = (camera: { deviceId: string }) =>
        offline.some(({ deviceId }) => deviceId === camera.deviceId);
      return nextStep({
        live: account?.plan === 'active' && account.place.ready,
        driveStatus: account?.place.driveStatus ?? 'none',
        driveFull: account?.place.driveFull ?? false,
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
        offlineUnsure: !!account && !deps.coverage.isCurrent(account.accountId),
        kept: counts.kept,
        copying,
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
      !place.ready &&
      (place.driveStatus === 'needs_reconnect' || waiting.get(accountId)! > 0);
    const rank = ({ account, step }: (typeof each)[number]) =>
      losing(account) ? -1 : order.indexOf(account.plan) * 2 + (step.action ? 0 : 1);
    const leader =
      each.find(({ account }) => account.plan === 'signed_out') ??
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
    const step = stepFor(leader?.account, copying);
    // "Saving new clips" would promise more than these cameras report.
    if (
      step.live &&
      about.every(
        ({ accountId, savable: paidFor }) =>
          current(accountId) && paidFor.length > 0 && paidFor.every(({ motionOff }) => motionOff),
      )
    ) {
      // Before the first clip, "walk past a camera" would be wrong too.
      step.detail = step.detail && counts.kept > 0 ? `${step.detail} ${PRESSES_ONLY}` : PRESSES_ONLY;
    }
    if (!step.live && about.length < accounts.length) {
      const whose = `For the ${about.map(({ label }) => label).join(' and the ')}.`;
      step.detail = step.detail ? `${whose} ${step.detail}` : whose;
    }
    // The card is about one Ring account. Never let it hide what stops another one.
    const othersHtml = each
      .filter(
        ({ account, step: other }) =>
          !about.includes(account) &&
          !other.live &&
          other.action &&
          ['unknown', 'active'].includes(account.plan),
      )
      .map(
        ({ account, step: other }) =>
          `<aside class="notice warn"><strong>${escapeHtml(`${other.status}: ${account.label}`)}</strong><p>${escapeHtml(other.detail ?? '')}</p><p><a href="${escapeHtml(other.action!.href)}">${escapeHtml(other.action!.label)}</a></p></aside>`,
      )
      .join('');
    const statusPill = `<span class="pill ${step.live ? 'live' : 'warn'}"><span class="beat" aria-hidden="true"></span><span>${escapeHtml(step.status)}</span></span>`;

    const places = about.map(({ place }) => place);
    const destPills = [
      places.some(({ driveFull }) => driveFull)
        ? step.live
          ? '<span class="pill"><span class="tick gap" aria-hidden="true">!</span>Google Drive is full</span>'
          : ''
        : places.some(({ driveStatus }) => driveStatus === 'active')
          ? '<span class="pill"><span class="tick" aria-hidden="true">✓</span>Google Drive</span>'
          : '',
      places.some(({ pcPaired }) => pcPaired > 0)
        ? '<span class="pill"><span class="tick" aria-hidden="true">✓</span>PC or NAS</span>'
        : '',
    ]
      .filter(Boolean)
      .join('');

    // Conditional uncovered-camera nudge (only when saving works, never for encrypted/unknown devices,
    // and not in the way of someone who is looking for a clip).
    // Only in a Ring account that saves right now, with its own plan and its own place: what works
    // for one saves nothing for another. While Ring is silent, a camera may be paid for by now.
    const uncovered = filtered
      ? []
      : each
          .filter(
            ({ account: { accountId }, step: { live } }) =>
              live && current(accountId) && deps.coverage.isPlanCurrent(accountId),
          )
          .map(({ account }) => ({
            label: account.label,
            names: account.cameras
              .filter((camera) => isWorthAdding(camera, paid(camera)))
              .map(({ name }) => name),
          }))
          .filter(({ names }) => names.length > 0);
    const uncoveredCameras = uncovered.flatMap(({ names }) => names);
    const whoseCameras = several
      ? `<p class="sub">For the ${uncovered.map(({ label }) => escapeHtml(label)).join(' and the ')}.</p>`
      : '';
    const nudgeHtml =
      uncoveredCameras.length > 0
        ? `<aside class="nudge" data-coverage-nudge data-coverage-key="${escapeHtml(uncoveredCameras.join(','))}">
  <div class="stack-sm">
    <strong>${uncoveredCameras.length === 1 ? `${escapeHtml(uncoveredCameras[0]!)} is` : `${uncoveredCameras.length} cameras are`} not being saved</strong>
    ${whoseCameras}<p class="sub">${howToAdd(uncoveredCameras)}</p>
  </div>
  <div class="row">
    <button class="btn soft" type="button" data-dismiss-nudge><span>Dismiss</span></button>
  </div>
</aside>`
        : '';

    const older = counts.older
      ? `<a class="pill" href="/clips?view=older">${number(counts.older)} past 180 days</a>`
      : '';
    const words = step.headline
      ? `<p class="headline">${escapeHtml(step.headline)}</p>`
      : `<div class="num">${number(counts.kept)}</div>
    <p class="what">${counts.kept === 1 ? 'clip' : 'clips'} kept.${step.live && copying ? ` ${number(copying)} not copied yet.` : ''}</p>`;
    const action = step.action
      ? `<a class="btn gold" href="${escapeHtml(step.action.href)}"><span>${escapeHtml(step.action.label)}</span></a>`
      : '';
    const hero = `class="vault m-live${step.live ? ' is-live' : ''}${step.first ? ' m-first' : ''}" data-state="${step.live && copying > 0 ? 'copying' : 'idle'}" data-kept="${counts.kept}">
  ${auroraBannerSvg(960, 220, 'cl')}
  <div class="pills">${statusPill}${destPills}${older}</div>
  <div>
    ${words}
    ${step.detail ? `<p class="sub">${escapeHtml(step.detail)}</p>` : ''}
    ${action}
  </div>
</section>`;
    // They pay for it, so they must hear it. An encrypted camera that is not in the plan is their choice.
    const paidEncrypted =
      step.live && !filtered
        ? cameras
            .filter((c) => !c.removedAt && c.encrypted && paid(c) && current(c.accountId))
            .map(({ name }) => name)
        : [];
    const offlineHtml =
      othersHtml +
      (await offlineNotice(offlineNow, accountIds, timeZone)) +
      unsureNotice(offlineBefore) +
      encryptedNotice(paidEncrypted);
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
${items.length > 0 || filtered ? filters(params, cameras, search.older) : ''}
${clips}
<p class="clip-links"><a href="/incidents">Incidents</a><a href="/ring/linked">Your cameras</a></p>`,
      { nav: 'clips' },
    );
  });

  return router;
}
