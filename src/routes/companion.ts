/**
 * The PC and NAS program's side of the server: pairing it with a signed-in
 * customer, and handing it the recordings to copy.
 *
 * The program never gets a Ring or Google token. Its own token reaches only the
 * Ring account it was paired with. Video passes through in memory and is not
 * stored here.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import express, { type Request, type Response, Router } from 'express';
import { type Keep, type KeepRule, LOOK_AGAIN_MS } from '../backup/keep.js';
import { clipPath, clipRanges } from '../backup/naming.js';
import type { Billing } from '../billing/ring.js';
import { createPackageStore } from '../companion/packages.js';
import {
  CAN_REMOVE,
  type ClipDone,
  type ClipJob,
  type ClipRemoval,
  type JobList,
  PARTIAL_HEADER,
  type PairStart,
  type RemovalAnswer,
  type RemovalResult,
  SAVER_STATES,
} from '../companion/protocol.js';
import { pcStatus, pcTick } from '../companion/status.js';
import { escapeHtml } from '../html.js';
import type { Logger } from '../log.js';
import { createRateLimit } from '../rateLimit.js';
import type { RingClient } from '../ring/client.js';
import { NeedsRelinkError, type RingConnections } from '../ring/connections.js';
import { RingApiError } from '../ring/http.js';
import type { Sessions } from '../session.js';
import type {
  ClipRecord,
  Companion,
  LocalCopy,
  NotSavedReason,
  RingConnection,
  Stores,
} from '../store/types.js';
import { isTimeZone, send, SIGN_IN, timeZoneHidden } from './account.js';

const PAIRING_LIFETIME_MS = 10 * 60_000;
const POLL_WINDOW_MS = 60_000;
/** Pairing starts without a sign-in, so the number waiting is capped. */
const MAX_WAITING_PAIRINGS = 500;
const MAX_PAIR_STARTS_PER_IP = 20;
const MAX_PAIR_POLLS_PER_IP = 60;
const MAX_PACKAGE_LISTS_PER_USER = 60;
const MAX_PACKAGE_DOWNLOADS_PER_USER = 20;
const DOWNLOAD_WINDOW_MS = 10 * 60_000;
const MAX_TRACKED_KEYS = 5_000;
const MAX_COMPUTERS = 5;
/** Wrong codes one customer may type per pairing lifetime. */
const MAX_WRONG_CODES = 10;
/** No look-alike characters. 32 of them, so a random byte maps evenly. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Ring cannot serve video older than this. */
const OLDEST_MS = 180 * 24 * 60 * 60_000;
const JOB_LIMIT = 20;
/** How long after a recording ends "no media yet" still counts as "not ready". */
const NOT_READY_MS = 2 * 60_000;
/** A large clip over a slow home line takes a while. */
const DOWNLOAD_TIMEOUT_MS = 30 * 60_000;
/** Matches Ring client clip cap so a runaway stream cannot cause unbounded egress. */
const DEFAULT_MAX_CLIP_BYTES = 512 * 1024 * 1024;

/** The names of the packages in src/companion/packages.ts, for people. */
const PROGRAMS: Record<string, { name: string; needs: string }> = {
  windows: { name: 'Windows', needs: 'Windows 10 or 11' },
  'macos-arm64': { name: 'Mac with an Apple chip', needs: 'M1 or newer' },
  'macos-x64': { name: 'Mac with an Intel chip', needs: 'Older Macs' },
  nas: { name: 'NAS', needs: 'Needs Docker' },
};

export interface CompanionDeps {
  sessions: Sessions;
  stores: Stores;
  client: RingClient;
  connections: RingConnections;
  billing: Billing;
  keep: Pick<Keep, 'rule' | 'claim'>;
  logger: Logger;
  publicBaseUrl: string;
  /** Optional directory containing built companion saver zips and `manifest.json`. */
  packagesDir?: string;
  maxClipBytes?: number;
  /** A new computer takes clips from now on. */
  onPaired: (accountId: string) => void;
  now?: () => number;
}

const hash = (value: string) => createHash('sha256').update(value).digest('hex');

function newCode(): string {
  return Array.from(randomBytes(8), (byte) => CODE_ALPHABET[byte % 32]).join('');
}

const shownCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

function computerName(value: unknown): string {
  const name =
    typeof value === 'string'
      ? // eslint-disable-next-line no-control-regex
        value.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 40)
      : '';
  return name || 'Computer';
}

export function companionRouter(deps: CompanionDeps) {
  const { sessions, stores, client, connections, billing, keep, logger, publicBaseUrl } = deps;
  const { packagesDir } = deps;
  const maxClipBytes = deps.maxClipBytes ?? DEFAULT_MAX_CLIP_BYTES;
  const now = deps.now ?? Date.now;
  const router = Router();
  const form = express.urlencoded({ extended: false, limit: '4kb' });
  const json = express.json({ limit: '16kb' });
  const back = '<div class="act"><a class="btn" href="/ring/linked"><span>Back to cameras</span></a></div>';
  const wrongCodes = new Map<string, { count: number; since: number }>();
  const allowPairStart = createRateLimit(MAX_PAIR_STARTS_PER_IP, PAIRING_LIFETIME_MS);
  const allowPairPoll = createRateLimit(MAX_PAIR_POLLS_PER_IP, POLL_WINDOW_MS);
  const allowPackageList = createRateLimit(MAX_PACKAGE_LISTS_PER_USER, POLL_WINDOW_MS);
  const allowPackageDownload = createRateLimit(MAX_PACKAGE_DOWNLOADS_PER_USER, DOWNLOAD_WINDOW_MS);
  const packages = packagesDir ? createPackageStore(packagesDir, publicBaseUrl) : undefined;

  // ---- pairing

  router.post('/api/companion/pair/start', json, async (req, res) => {
    const at = now();
    if (!allowPairStart(req.ip ?? 'unknown', at)) {
      res.status(429).json({ error: 'too_many_requests' });
      return;
    }
    const secret = randomBytes(32).toString('base64url');
    const code = newCode();
    const added = await stores.companions.addPairing(
      {
        secretHash: hash(secret),
        code,
        name: computerName(req.body?.name),
        expiresAt: at + PAIRING_LIFETIME_MS,
      },
      at,
      MAX_WAITING_PAIRINGS,
    );
    if (!added) {
      res.status(503).json({ error: 'try_again_later' });
      return;
    }
    const body: PairStart = {
      code: shownCode(code),
      secret,
      expiresInSeconds: PAIRING_LIFETIME_MS / 1000,
      approveUrl: `${publicBaseUrl}/ring/linked`,
    };
    res.status(201).json(body);
  });

  router.post('/api/companion/pair/poll', json, async (req, res) => {
    const at = now();
    if (!allowPairPoll(req.ip ?? 'unknown', at)) {
      res.status(429).json({ error: 'too_many_requests' });
      return;
    }
    const secret: unknown = req.body?.secret;
    const pairing =
      typeof secret === 'string'
        ? await stores.companions.findPairing({ secretHash: hash(secret) }, at)
        : undefined;
    if (!pairing) {
      res.status(404).json({ error: 'pairing_expired' });
      return;
    }
    if (!pairing.accountId) {
      res.status(202).json({ status: 'waiting' });
      return;
    }
    // Deleted first, so one approval can never produce two tokens.
    await stores.companions.deletePairing(pairing.secretHash);
    const token = randomBytes(32).toString('base64url');
    const added = await stores.companions.add({
      id: randomUUID(),
      accountId: pairing.accountId,
      name: pairing.name,
      tokenHash: hash(token),
      pairedAt: now(),
    });
    // The customer deleted their account just now.
    if (!added) {
      res.status(404).json({ error: 'pairing_expired' });
      return;
    }
    deps.onPaired(pairing.accountId);
    res.json({ token });
  });

  async function signedIn(req: Request): Promise<RingConnection[] | undefined> {
    const userId = sessions.read(req);
    // The origin check stops another site from posting this form for the customer.
    if (!userId || req.get('origin') !== publicBaseUrl) return undefined;
    return stores.connections.listByUser(userId);
  }

  const refuse = (res: Response) =>
    send(res, 403, 'Request refused', SIGN_IN);

  function tooManyWrongCodes(userId: string): boolean {
    const entry = wrongCodes.get(userId);
    return !!entry && now() - entry.since < PAIRING_LIFETIME_MS && entry.count >= MAX_WRONG_CODES;
  }

  function countWrongCode(userId: string): void {
    const at = now();
    if (wrongCodes.size > MAX_TRACKED_KEYS) {
      for (const [key, item] of wrongCodes) {
        if (at - item.since >= PAIRING_LIFETIME_MS) wrongCodes.delete(key);
      }
    }
    const entry = wrongCodes.get(userId);
    if (!entry || at - entry.since >= PAIRING_LIFETIME_MS) {
      wrongCodes.set(userId, { count: 1, since: at });
    } else entry.count += 1;
  }

  router.post('/api/companion/approve', form, async (req, res) => {
    const own = await signedIn(req);
    if (!own) return refuse(res);
    const userId = sessions.read(req)!;
    const connection = own.find((item) => item.accountId === req.body?.accountId);
    const timeZone: unknown = req.body?.timeZone;
    if (!connection || typeof timeZone !== 'string' || !isTimeZone(timeZone)) {
      return send(res, 400, 'Something is missing', back);
    }
    if (tooManyWrongCodes(userId)) {
      return send(res, 429, 'Too many tries', `<p>Wait ten minutes and try again.</p>${back}`);
    }
    if ((await stores.companions.listByAccount(connection.accountId)).length >= MAX_COMPUTERS) {
      return send(res, 400, 'Too many computers', `<p>Remove one first.</p>${back}`);
    }
    const typed = String(req.body?.code ?? '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    const pairing = await stores.companions.findPairing({ code: typed }, now());
    if (
      !pairing ||
      !(await stores.companions.approvePairing(pairing.secretHash, connection.accountId, now()))
    ) {
      countWrongCode(userId);
      return send(
        res,
        400,
        'That code did not work',
        `<p>Codes last ten minutes. Get a new one.</p>${back}`,
      );
    }
    await stores.users.setTimeZone(userId, timeZone);
    send(res, 200, 'Computer connected', `<p>New clips will copy to it.</p>${back}`);
  });

  router.post('/api/companion/remove', form, async (req, res) => {
    const own = await signedIn(req);
    if (!own) return refuse(res);
    for (const connection of own) {
      const computers = await stores.companions.listByAccount(connection.accountId);
      const match = computers.find((computer) => computer.id === req.body?.companionId);
      if (match) await stores.companions.delete(match.id);
    }
    res.redirect(303, '/ring/linked');
  });

  /** Where the program comes from. Empty while no packages are published. */
  async function programs(): Promise<string> {
    const published = (await packages?.list())?.packages ?? [];
    const rows = published
      .map(({ id, bytes, downloadPath }) => {
        const { name, needs } = PROGRAMS[id]!;
        const size = bytes < 1_000_000 ? 'under 1 MB' : `${Math.round(bytes / 1_000_000)} MB`;
        return `<li><div class="grow"><strong>${name}</strong><div class="sub">${needs} · ${size}</div></div><a href="${downloadPath}">Download<span class="sr-only"> for ${name}</span></a></li>`;
      })
      .join('');
    return rows ? `<ul class="rows bare">${rows}</ul>` : '';
  }

  /** `savedZone` is undefined until the customer has one: then the browser fills it in. */
  async function section(
    connection: RingConnection,
    savedZone: string | undefined,
    /** Only the steps to connect a first one, for a page that has a title for them. */
    stepsOnly = false,
  ): Promise<string> {
    const computers = await stores.companions.listByAccount(connection.accountId);
    const rows = computers
      .map((item) => {
        const name = escapeHtml(item.name);
        const status = pcStatus(item, now());
        return `<li>${pcTick(status)}<div class="grow"><strong>${name}</strong><div class="${status.bad ? 'bad' : 'sub'}">${status.label}</div></div>
<form class="inline" method="post" action="/api/companion/remove">
<input type="hidden" name="companionId" value="${escapeHtml(item.id)}">
<button class="cam-recheck" type="submit">Remove<span class="sr-only"> ${name}</span></button>
</form></li>`;
      })
      .join('');
    const pair = (look: string) => `<form class="pair" method="post" action="/api/companion/approve">
<input type="hidden" name="accountId" value="${escapeHtml(connection.accountId)}">
${timeZoneHidden(savedZone)}
<label>Code <input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX" required></label>
<button class="btn ${look}" type="submit"><span>Connect</span></button>
<p class="sub even">Only use a code from your own computer. It will receive your clips.</p>
</form>`;
    const program = await programs();
    if (stepsOnly) {
      return `<p class="sub">${program ? 'Get the program, open it, then type its code.' : 'Type the code from the Everkeep program.'}</p>
${program}${pair('soft')}`;
    }
    return rows
      ? `<h2>PC or NAS</h2>
<ul class="rows bare">${rows}</ul>
<details class="quiet-disclosure">
<summary>Connect another computer</summary>
<div class="quiet-disclosure-body">${program}${pair('soft')}</div>
</details>`
      : `<h2>PC or NAS</h2>
${
          program
            ? `<p class="sub">Get the Everkeep program, open it, then type its code here.</p>
<details class="quiet-disclosure">
<summary>Get the program</summary>
<div class="quiet-disclosure-body">${program}</div>
</details>`
            : '<p class="sub">Type the code from the Everkeep program.</p>'
        }
${pair('soft')}`;
  }

  // ---- copying

  async function computer(req: Request, res: Response): Promise<Companion | undefined> {
    const token = /^Bearer (\S+)$/.exec(req.get('authorization') ?? '')?.[1];
    const found = token ? await stores.companions.findByTokenHash(hash(token)) : undefined;
    if (!found) res.status(401).json({ error: 'not_paired' });
    return found;
  }

  const entitled = (record: ClipRecord) =>
    billing.isEntitled(record.accountId, {
      deviceId: record.deviceId,
      locationId: record.locationId,
    });

  /** The recording, only if it belongs to this computer's account. */
  async function ownRecord(companion: Companion, clipId: unknown) {
    const record = await stores.clips.get(String(clipId));
    return record?.accountId === companion.accountId && record.recording ? record : undefined;
  }

  /** The customer removed the program from this computer. */
  router.post('/api/companion/unpair', async (req, res) => {
    const companion = await computer(req, res);
    if (!companion) return;
    await stores.companions.delete(companion.id);
    res.status(204).end();
  });

  router.get('/api/companion/jobs', async (req, res) => {
    const companion = await computer(req, res);
    if (!companion) return;
    const canRemove = req.query.can === CAN_REMOVE;
    // Anything but a word that we know counts as an older program, which sends none.
    const state = SAVER_STATES.find((known) => known === req.query.state);
    await stores.companions.setLastSeen(companion.id, now(), canRemove, state);

    const connection = await stores.connections.get(companion.accountId);
    const user = connection && (await stores.users.findById(connection.userId));
    const jobs: ClipJob[] = [];
    const rule = await keep.rule(companion.accountId);
    // What would go again tomorrow is not copied today.
    const since = Math.max(now() - OLDEST_MS, rule?.before ?? 0);
    // Extra rows, so clips outside the plan do not crowd out the rest.
    for (const record of await stores.companions.pending(
      companion,
      since,
      JOB_LIMIT * 5,
    )) {
      if (jobs.length === JOB_LIMIT) break;
      if (!(await entitled(record))) continue;
      const { start, end, version } = record.recording!;
      jobs.push({
        clipId: record.id,
        version,
        files: clipRanges(start, end).map((_, index) => {
          const path = clipPath(record, user?.timeZone, index + 1);
          return {
            part: index + 1,
            folders: path.folders.map((folder) => folder.name),
            name: path.name,
          };
        }),
      });
    }
    const body: JobList = { jobs };
    if (rule && canRemove) body.remove = await removals(companion, rule);
    res.json(body);
  });

  /** Old clips whose files this computer may have. It still has to ask for each one. */
  async function removals(companion: Companion, rule: KeepRule): Promise<ClipRemoval[]> {
    const found = await stores.companions.listOld(companion, {
      before: rule.before,
      keptBefore: now() - LOOK_AGAIN_MS,
      limit: JOB_LIMIT * 5,
    });
    const remove: ClipRemoval[] = [];
    for (const { clip, copies } of found) {
      if (remove.length === JOB_LIMIT) break;
      if (!(await entitled(clip))) continue;
      remove.push({
        clipId: clip.id,
        eventTime: clip.eventTime,
        before: rule.before,
        copies: copies.map(({ files }) => files!.map(({ sha256 }) => sha256)),
      });
    }
    return remove;
  }

  /** Asked by the program right before it deletes the files of one recording. */
  router.post('/api/companion/clips/:clipId/remove', async (req, res) => {
    const companion = await computer(req, res);
    if (!companion) return;
    const clip = await stores.clips.get(req.params.clipId);
    const rule = await keep.rule(companion.accountId);
    if (
      !rule ||
      clip?.accountId !== companion.accountId ||
      !(await keep.claim(clip, companion.id, rule))
    ) {
      res.status(409).json({ error: 'keep' });
      return;
    }
    const answer: RemovalAnswer = { remove: true, now: now() };
    res.json(answer);
  });

  router.post('/api/companion/clips/:clipId/removed', json, async (req, res) => {
    const companion = await computer(req, res);
    if (!companion) return;
    const { result, files } = (req.body ?? {}) as Partial<RemovalResult>;
    const clip = await stores.clips.get(req.params.clipId);
    if (clip?.accountId !== companion.accountId) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    if ((result !== 'removed' && result !== 'kept') || !Array.isArray(files)) {
      res.status(400).json({ error: 'bad_request' });
      return;
    }
    const connected = await stores.companions.listByAccount(companion.accountId);
    const copies = ((await stores.companions.listCopies([clip.id])).get(clip.id) ?? []).filter(
      ({ companionId, status }) =>
        status === 'saved' &&
        (companionId === companion.id || !connected.some(({ id }) => id === companionId)),
    );
    const went = (copy: LocalCopy) =>
      copy.files?.map(({ sha256 }) => sha256).join() === files.map(String).join();
    // Only the copies that these files were. Any other is somewhere we cannot look.
    const gone = result === 'removed' ? copies.filter(went) : [];
    const rest = copies.filter((copy) => !gone.includes(copy));
    const ids = (list: LocalCopy[]) => list.map(({ companionId }) => companionId);
    if (gone.length > 0) {
      const user = await stores.users.findById(
        (await stores.connections.get(companion.accountId))?.userId ?? '',
      );
      await stores.companions.removedCopies(clip.id, ids(gone), {
        at: now(),
        months: user?.keepMonths,
      });
    }
    if (rest.length > 0) await stores.companions.keptCopies(clip.id, ids(rest), now());
    await stores.clips.releaseRemoval(clip.id, companion.id);
    res.status(204).end();
  });

  /** This computer can never have this recording version, so stop offering it. */
  async function skip(
    companion: Companion,
    offered: ClipRecord,
    expectedVersion: string,
    reason: NotSavedReason,
  ) {
    // Read again: Ring was slow to answer, and the account or recording version may have changed.
    const record = await ownRecord(companion, offered.id);
    if (!record?.recording || record.recording.version !== expectedVersion) return;
    await stores.companions.putCopy({
      companionId: companion.id,
      clipId: record.id,
      accountId: record.accountId,
      version: expectedVersion,
      status: 'skipped',
      at: now(),
    });
    // Re-read after awaiting putCopy/hasSavedCopy so a concurrent Google Drive save or revision is never clobbered.
    const hasPc = await stores.companions.hasSavedCopy(record.id);
    const latest = await ownRecord(companion, record.id);
    if (
      latest &&
      latest.recording?.version === expectedVersion &&
      !latest.saved &&
      !latest.cloud &&
      !hasPc &&
      latest.status === 'waiting' &&
      (latest.nextAttemptAt === undefined || latest.reason === 'waiting_for_pc')
    ) {
      await stores.clips.update({ ...latest, status: 'not_saved', reason });
    }
  }

  router.get('/api/companion/clips/:clipId/parts/:part', async (req, res) => {
    const companion = await computer(req, res);
    if (!companion) return;
    if (!/^[1-9]\d*$/.test(req.params.part)) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    const record = await ownRecord(companion, req.params.clipId);
    const recording = record?.recording;
    const range =
      recording && clipRanges(recording.start, recording.end)[Number(req.params.part) - 1];
    if (!record || !recording || !range) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    if (req.query.version !== recording.version) {
      res.status(409).json({ error: 'recording_changed' });
      return;
    }
    if (!(await entitled(record))) {
      res.status(403).json({ error: 'not_subscribed' });
      return;
    }
    // Many large clips in a row take hours, without a question for jobs in between.
    await stores.companions.setBusy(companion.id, now(), false);

    const connection = await stores.connections.get(record.accountId);
    const user = connection && (await stores.users.findById(connection.userId));
    let clip;
    try {
      clip = await connections.withAuth(record.accountId, (auth) =>
        client.openClip(
          auth,
          record.deviceId,
          { ...range, componentId: record.componentId, sound: user?.saveSound },
          DOWNLOAD_TIMEOUT_MS,
        ),
      );
    } catch (error) {
      if (error instanceof NeedsRelinkError) {
        res.status(503).json({ error: 'relink_needed' });
        return;
      }
      const status = error instanceof RingApiError ? error.httpStatus : 0;
      const notReady = status === 425 || (status === 416 && now() < recording.end + NOT_READY_MS);
      if (notReady) {
        res.status(425).json({ error: 'not_ready' });
        return;
      }
      const lost: Partial<Record<number, NotSavedReason>> = {
        400: 'failed',
        403: 'not_authorized',
        404: 'failed',
        416: 'no_recording',
        422: 'unreadable',
      };
      const reason = lost[status];
      if (reason) {
        await skip(companion, record, recording.version, reason);
        res.status(410).json({ error: reason });
        return;
      }
      logger.error('companion download failed', {
        accountId: record.accountId,
        error: error instanceof Error ? error.name : 'unknown',
      });
      res.status(502).json({ error: 'ring_unavailable' });
      return;
    }

    if (!clip.response.body) {
      res.status(502).json({ error: 'ring_unavailable' });
      return;
    }
    if (req.destroyed || res.destroyed) {
      await clip.response.body.cancel();
      return;
    }
    const length = clip.response.headers.get('content-length');
    const declaredBytes = length ? Number(length) : undefined;
    if (declaredBytes !== undefined && Number.isFinite(declaredBytes) && declaredBytes > maxClipBytes) {
      await clip.response.body.cancel();
      res.status(502).json({ error: 'ring_unavailable' });
      return;
    }
    res.status(200).type('video/mp4');
    if (clip.partial) res.set(PARTIAL_HEADER, '1');
    if (length && !clip.response.headers.get('content-encoding')) res.set('Content-Length', length);
    let streamed = 0;
    const cap = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        streamed += chunk.length;
        if (streamed > maxClipBytes) {
          done(new Error('Companion clip stream exceeded byte cap'));
          return;
        }
        done(null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(clip.response.body), cap, res);
    } catch {
      // Either side hung up or exceeded the stream cap. The program sees a broken download and asks again.
      logger.info('companion download interrupted', { accountId: record.accountId });
    }
  });

  function parseDone(body: unknown): ClipDone | undefined {
    const { version, files, partial } = (body ?? {}) as Partial<ClipDone>;
    const valid =
      typeof version === 'string' &&
      Array.isArray(files) &&
      files.every(
        (file) =>
          Number.isSafeInteger(file?.bytes) &&
          file.bytes > 0 &&
          typeof file.sha256 === 'string' &&
          /^[0-9a-f]{64}$/.test(file.sha256),
      );
    return valid ? { version, files, partial: partial === true } : undefined;
  }

  router.post('/api/companion/clips/:clipId/done', json, async (req, res) => {
    const companion = await computer(req, res);
    if (!companion) return;
    const record = await ownRecord(companion, req.params.clipId);
    const done = parseDone(req.body);
    if (!record?.recording) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    const { start, end, version } = record.recording;
    if (!done || done.files.length !== clipRanges(start, end).length) {
      res.status(400).json({ error: 'bad_request' });
      return;
    }
    if (done.version !== version) {
      res.status(409).json({ error: 'recording_changed' });
      return;
    }
    await stores.companions.putCopy({
      companionId: companion.id,
      clipId: record.id,
      accountId: record.accountId,
      version,
      status: 'saved',
      files: done.files.map(({ bytes, sha256 }) => ({ bytes, sha256 })),
      partial: done.partial,
      at: now(),
    });
    await stores.companions.setBusy(companion.id, now(), true);
    // Re-read after awaiting putCopy so a concurrent Google Drive save (`saved` metadata) is preserved.
    const latest = await ownRecord(companion, record.id);
    if (latest) {
      await stores.clips.update({
        ...latest,
        status: 'saved',
        removed: undefined,
        reason:
          latest.reason === 'waiting_for_pc' || latest.reason === 'no_destination'
            ? undefined
            : latest.reason,
        partial: latest.partial || done.partial,
      });
    }
    res.status(204).end();
  });

  /** The download did not produce a video the program could read. */
  router.post('/api/companion/clips/:clipId/unreadable', json, async (req, res) => {
    const companion = await computer(req, res);
    if (!companion) return;
    const record = await ownRecord(companion, req.params.clipId);
    if (!record?.recording || req.body?.version !== record.recording.version) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    await skip(companion, record, record.recording.version, 'unreadable');
    res.status(204).end();
  });

  // Downloads require a current browser session. Pairing tokens do not grant access.
  if (packages) {
    function authorize(req: Request, res: Response, allow: typeof allowPackageList) {
      const user = sessions.read(req);
      if (!user) {
        res.status(401).json({ error: 'sign_in_required' });
        return false;
      }
      if (!allow(user, now())) {
        res.status(429).json({ error: 'too_many_requests' });
        return false;
      }
      return true;
    }

    router.get('/api/companion/packages', async (req, res) => {
      if (!authorize(req, res, allowPackageList)) return;
      const manifest = await packages.list();
      if (!manifest) return res.status(404).json({ error: 'not_found' });
      res.json(manifest);
    });

    router.get('/api/companion/download/:platform', async (req, res) => {
      if (!authorize(req, res, allowPackageDownload)) return;
      const download = await packages.download(req.params.platform);
      if (!download) return res.status(404).json({ error: 'not_found' });
      const { pkg, file } = download;
      try {
        res.set({
          'Cache-Control': 'private, no-cache',
          Vary: 'Cookie',
          ETag: `"${pkg.sha256}"`,
          'X-Content-Type-Options': 'nosniff',
        });
        if (req.fresh) return res.status(304).end();
        res.set({
          'Content-Type': 'application/zip',
          'Content-Length': String(pkg.bytes),
          'Content-Disposition': `attachment; filename="${pkg.filename}"`,
        });
        if (req.method === 'HEAD') return res.end();
        await pipeline(file.createReadStream({ start: 0, end: pkg.bytes - 1 }), res);
      } finally {
        await file.close();
      }
    });
  }

  return { router, section };
}
