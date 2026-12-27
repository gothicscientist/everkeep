/**
 * What a customer can do with Everkeep cloud: choose it, leave it, watch and download a clip,
 * save one by hand, delete one or all, and see that what they deleted is gone.
 * The screens that lead here are not in this file.
 */
import express, { type Request, type Response, Router } from 'express';
import { clipPath } from '../backup/naming.js';
import type { EverkeepCloud } from '../cloud/everkeepCloud.js';
import { escapeHtml } from '../html.js';
import type { Logger } from '../log.js';
import type { Sessions } from '../session.js';
import type { ClipRecord, Stores, User } from '../store/types.js';
import { dateAndTime, DEFAULT_TIME_ZONE } from '../time.js';
import { send, SIGN_IN } from './account.js';
import { RECEIPT } from './deletion.js';

export interface CloudRouterDeps {
  sessions: Sessions;
  stores: Stores;
  cloud: Pick<
    EverkeepCloud,
    'enabled' | 'deleteAll' | 'deleteClip' | 'link'
  >;
  logger: Logger;
  publicBaseUrl: string;
}

const TO_CLIPS = '<p><a href="/clips">Back to clips</a></p>';
/** Inside the app, where the tabs lead back to the clips. */
const IN_APP = { nav: 'clips' } as const;

export function cloudRouter(deps: CloudRouterDeps): Router {
  const { sessions, stores, cloud, logger, publicBaseUrl } = deps;
  const router = Router();
  const form = express.urlencoded({ extended: false, limit: '4kb' });

  async function signedIn(req: Request): Promise<User | undefined> {
    const userId = sessions.read(req);
    return userId ? await stores.users.findById(userId) : undefined;
  }

  const owns = async (user: User, accountId: unknown): Promise<boolean> =>
    typeof accountId === 'string' &&
    (await stores.connections.listByUser(user.id)).some((own) => own.accountId === accountId);

  const notFound = (res: Response) => send(res, 404, 'Not found', TO_CLIPS);

  /** The customer, when this form is theirs. Another site cannot post it for them. */
  async function poster(req: Request, res: Response): Promise<User | undefined> {
    const user = await signedIn(req);
    if (user && req.get('origin') === publicBaseUrl) return user;
    send(res, 403, 'Request refused', SIGN_IN);
    return undefined;
  }

  /** The clip, when it is this customer's. One of somebody else looks like one that never was. */
  async function ownClip(user: User, id: string): Promise<ClipRecord | undefined> {
    const clip = await stores.clips.get(id);
    return clip && (await owns(user, clip.accountId)) ? clip : undefined;
  }

  /** The Ring account that a form is about. */
  async function account(req: Request, res: Response): Promise<string | undefined> {
    const user = await poster(req, res);
    if (!user) return undefined;
    const accountId: unknown = req.body?.accountId;
    if (await owns(user, accountId)) return accountId as string;
    notFound(res);
    return undefined;
  }

  router.post('/api/cloud/delete', form, async (req, res) => {
    const accountId = await account(req, res);
    if (!accountId) return;
    const receipt = await cloud.deleteAll(accountId);
    logger.info('everkeep cloud deleted', { accountId });
    // A second click finds nothing left to delete.
    res.redirect(303, receipt ? `/deletions/${receipt}` : '/ring/linked');
  });

  router.get('/cloud/download', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!cloud.enabled) return notFound(res);
    const user = await signedIn(req);
    if (!user) return send(res, 401, 'Not signed in', SIGN_IN);
    const ids = (await stores.connections.listByUser(user.id)).map((c) => c.accountId);
    const after = typeof req.query.after === 'string' && /^(\d{1,15})_(.+)$/.exec(req.query.after);
    const files = await stores.cloud.downloads(
      ids, after ? { time: Number(after[1]), id: after[2]! } : undefined, 51,
    );
    const page = files.slice(0, 50);
    const rows = page.map(({ time, clip, manual }) => {
      const when = dateAndTime(time, user.timeZone ?? DEFAULT_TIME_ZONE);
      const title = escapeHtml(manual?.cameraName ?? clip?.deviceName ?? 'Camera');
      const links = manual
        ? [`/cloud/manual/${encodeURIComponent(manual.incidentId)}/${encodeURIComponent(manual.id)}?download=1`]
        : clip!.cloud!.fileIds.map((_, i) => `/clips/${encodeURIComponent(clip!.id)}/video?download=1&amp;part=${i + 1}`);
      const about = `<span class="sr-only"> ${title}, ${when.date}, ${when.time}</span>`;
      const get = links.map((url, i) =>
        `<a href="${url}">Download${links.length > 1 ? ` part ${i + 1}` : ''}${about}</a>`).join('');
      const what = `<strong>${title}</strong><div class="sub">${when.date}, ${when.time}</div>`;
      return links.length > 1
        ? `<li><div class="grow">${what}<div class="row">${get}</div></div></li>`
        : `<li><div class="grow">${what}</div>${get}</li>`;
    });
    const last = page.at(-1);
    const next = files.length > 50 && last
      ? `<p><a href="/cloud/download?after=${last.time}_${encodeURIComponent(last.id)}">Older clips</a></p>` : '';
    send(res, 200, 'Download clips', rows.length
      ? `<ul class="rows">${rows.join('')}</ul>${next}`
      : '<section class="panel"><p>No clips in Everkeep cloud.</p></section>', IN_APP);
  });

  router.get('/cloud/manual/:incident/:id', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!cloud.enabled) return notFound(res);
    const user = await signedIn(req);
    if (!user) return send(res, 401, 'Not signed in', SIGN_IN);
    const incident = await stores.incidents.get(req.params.incident);
    if (!incident || !(await owns(user, incident.accountId))) return notFound(res);
    const file = (await stores.incidents.listManualClips(incident.id)).find((m) => m.id === req.params.id);
    if (!file?.cloudFileId || file.accountId !== incident.accountId) return notFound(res);
    const url = await cloud.link(file.accountId, file.cloudFileId, req.query.download === '1' ? file.fileName : undefined);
    if (!url) return notFound(res);
    res.redirect(302, url);
  });

  /** Sends the browser to a link that works for five minutes. The video never passes through here. */
  router.get('/clips/:id/video', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!cloud.enabled) return notFound(res);
    const user = await signedIn(req);
    if (!user) return send(res, 401, 'Not signed in', SIGN_IN, { standalone: true });
    const clip = await ownClip(user, req.params.id);
    const part = req.query.part === undefined ? 1 : Number(req.query.part);
    const file = Number.isInteger(part) ? clip?.cloud?.fileIds[part - 1] : undefined;
    if (!clip || !file) return notFound(res);
    const name = clipPath(clip, user.timeZone ?? DEFAULT_TIME_ZONE, part).name;
    const url = await cloud.link(clip.accountId, file, req.query.download === '1' ? name : undefined);
    if (!url) return notFound(res);
    res.redirect(302, url);
  });

  router.post('/api/clips/:id/delete', form, async (req, res) => {
    const user = await poster(req, res);
    if (!user) return;
    const clip = await ownClip(user, String(req.params.id));
    if (!clip) return notFound(res);
    const receipt = await cloud.deleteClip(clip.id);
    if (receipt) logger.info('clip deleted from everkeep cloud', { accountId: clip.accountId });
    res.redirect(303, receipt ? `/deletions/${receipt}` : '/clips');
  });

  // Needs no sign-in, because the account can be what was deleted. The address cannot be
  // guessed, and the page names nobody.
  router.get('/deletions/:receipt', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const { receipt } = req.params;
    const found = RECEIPT.test(receipt) ? await stores.cloud.receipt(receipt) : undefined;
    if (!found) return send(res, 404, 'Not found', '', { standalone: true });
    const user = await signedIn(req);
    const day = (at: number) => {
      const { date, time } = dateAndTime(at, user?.timeZone ?? DEFAULT_TIME_ZONE);
      return `${date}, ${time}`;
    };
    const files = `${found.objects.toLocaleString('en-US')} ${found.objects === 1 ? 'file' : 'files'}`;
    // Whoever deleted their account has no app to go back to.
    const show = (title: string, body: string) => user
      ? send(res, 200, title, `<section class="panel stack-sm">${body}</section>`, IN_APP)
      : send(res, 200, title, body);
    if (found.doneAt === undefined) {
      return show(
        'Deleting your video',
        `<p>You asked on ${day(found.requestedAt)}. We are deleting the video from Everkeep cloud now, with every copy.</p>
<p>Open this page again later to see that it is done.</p>`,
      );
    }
    show(
      'Your video is deleted',
      `<p>Deleted from Everkeep cloud on ${day(found.doneAt)}, with every copy: ${files}.</p>
<p>You asked on ${day(found.requestedAt)}. This cannot be undone.</p>`,
    );
  });

  return router;
}
