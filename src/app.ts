import express, {
  type ErrorRequestHandler,
  type Express,
  type Request,
  type Response,
  type Router,
} from 'express';
import { page } from './html.js';
import type { Logger } from './log.js';
import { assetsRouter } from './ui/assets.js';

export const BASE_CSP =
  "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'";

export interface AppDeps {
  logger: Logger;
  /** Proxies in front of the server, so `req.ip` is the client and not the proxy. */
  trustedProxies?: number;
  /** Why the server cannot take customers right now, if it cannot. */
  notReady?: () => string | undefined;
  /** True when the browser has a session. Error pages then keep the app's tabs. */
  signedIn?: (req: Request) => boolean;
  /** Feature routers. Each one declares its own body parser. */
  routers?: Router[];
}

/** Browsers ask for a page by name. Ring, the PC program and scripts get JSON. */
const wantsPage = (req: Request) => (req.get('accept') ?? '').includes('text/html');

function sendErrorPage(req: Request, res: Response, status: number, signedIn: boolean): void {
  const read = req.method === 'GET' || req.method === 'HEAD';
  const [title, next] =
    status >= 500
      ? [
          'Something went wrong',
          `This is a problem on our side. ${
            read
              ? 'Wait a moment, then reload this page.'
              : 'Go back and reload the page to see if it worked. If not, try again in a moment.'
          }`,
        ]
      : read || status === 404
        ? [
            'We could not find that page',
            read
              ? 'Check the address for a typing mistake, or start again from Everkeep.'
              : 'Nothing was changed. Go back and reload the page, or start again from Everkeep.',
          ]
        : [
            'That did not work',
            status === 413
              ? 'It was too long to send. Go back, make it shorter, and try again.'
              : 'We could not read what was sent. Go back, reload the page, and try again.',
          ];
  const body = `<p>${next}</p>
<p><a class="btn" href="/"><span>Go to Everkeep</span></a></p>
<p class="sub">Still not working? <a href="/support">Contact support</a>.</p>`;
  res
    .status(status)
    .type('html')
    .send(
      signedIn
        ? page(title, `<section class="panel">${body}</section>`, { nav: 'none' })
        : page(title, body, { standalone: true }),
    );
}

export function createApp({
  logger,
  trustedProxies = 0,
  notReady,
  signedIn = () => false,
  routers = [],
}: AppDeps): Express {
  // The database may be what failed, and an error page must still go out.
  const hasSession = (req: Request) => {
    try {
      return signedIn(req);
    } catch {
      return false;
    }
  };
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustedProxies);
  app.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Content-Security-Policy': BASE_CSP,
      'Referrer-Policy': 'no-referrer',
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
      'X-Content-Type-Options': 'nosniff',
    });
    next();
  });

  // The process is alive. Restart it when this fails.
  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Customers can be served. A release is good once this answers 200.
  app.get('/readyz', (_req, res) => {
    const reason = notReady?.();
    if (reason) res.status(503).json({ status: 'not_ready', reason });
    else res.json({ status: 'ready' });
  });

  app.use(assetsRouter());

  for (const router of routers) app.use(router);

  app.use((req, res) => {
    if (wantsPage(req)) sendErrorPage(req, res, 404, hasSession(req));
    else res.status(404).json({ error: 'not_found' });
  });

  // Never echo error details to the caller: they can carry upstream data.
  const onError: ErrorRequestHandler = (error, req, res, next) => {
    const status = typeof error?.status === 'number' && error.status < 500 ? error.status : 500;
    logger.error('request failed', {
      path: req.path,
      status,
      error: error instanceof Error ? error.name : 'unknown',
    });
    if (res.headersSent) {
      next(error);
      return;
    }
    if (wantsPage(req)) {
      sendErrorPage(req, res, status, hasSession(req));
      return;
    }
    res.status(status).json({ error: status === 500 ? 'internal_error' : 'bad_request' });
  };
  app.use(onError);

  return app;
}
