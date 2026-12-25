import express, { type ErrorRequestHandler, type Express, type Router } from 'express';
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
  /** Feature routers. Each one declares its own body parser. */
  routers?: Router[];
}

export function createApp({ logger, trustedProxies = 0, notReady, routers = [] }: AppDeps): Express {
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

  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  // Never echo error details to the caller: they can carry upstream data.
  const onError: ErrorRequestHandler = (error, req, res, _next) => {
    const status = typeof error?.status === 'number' && error.status < 500 ? error.status : 500;
    logger.error('request failed', {
      path: req.path,
      status,
      error: error instanceof Error ? error.name : 'unknown',
    });
    res.status(status).json({ error: status === 500 ? 'internal_error' : 'bad_request' });
  };
  app.use(onError);

  return app;
}
