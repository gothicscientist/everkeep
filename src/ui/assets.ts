/**
 * Allowlisted static asset router for Pine v4 Aurora CSS, motion.css,
 * progressive enhancement JS, and bundled OFL fonts. Zero path traversal.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { auroraIconSvg } from './pine.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const ALLOWLIST: Record<string, { file: string; type: string }> = {
  '/assets/pine-v4.css': {
    file: resolve(ROOT, 'assets', 'ui', 'pine-v4.css'),
    type: 'text/css; charset=utf-8',
  },
  '/assets/motion.css': {
    file: resolve(ROOT, 'assets', 'ui', 'motion.css'),
    type: 'text/css; charset=utf-8',
  },
  '/assets/public.css': {
    file: resolve(ROOT, 'assets', 'ui', 'public.css'),
    type: 'text/css; charset=utf-8',
  },
  '/assets/front.css': {
    file: resolve(ROOT, 'assets', 'ui', 'front.css'),
    type: 'text/css; charset=utf-8',
  },
  '/assets/front/clips.webp': {
    file: resolve(ROOT, 'assets', 'ui', 'front', 'clips.webp'),
    type: 'image/webp',
  },
  '/assets/front/plan.webp': {
    file: resolve(ROOT, 'assets', 'ui', 'front', 'plan.webp'),
    type: 'image/webp',
  },
  '/assets/front/drive.webp': {
    file: resolve(ROOT, 'assets', 'ui', 'front', 'drive.webp'),
    type: 'image/webp',
  },
  '/assets/app.js': {
    file: resolve(ROOT, 'assets', 'ui', 'app.js'),
    type: 'text/javascript; charset=utf-8',
  },
  '/assets/fonts/BricolageGrotesque_700Bold.ttf': {
    file: resolve(ROOT, 'assets', 'fonts', 'BricolageGrotesque_700Bold.ttf'),
    type: 'font/ttf',
  },
  '/assets/fonts/HankenGrotesk_400Regular.ttf': {
    file: resolve(ROOT, 'assets', 'fonts', 'HankenGrotesk_400Regular.ttf'),
    type: 'font/ttf',
  },
  '/assets/fonts/HankenGrotesk_600SemiBold.ttf': {
    file: resolve(ROOT, 'assets', 'fonts', 'HankenGrotesk_600SemiBold.ttf'),
    type: 'font/ttf',
  },
};

export function assetsRouter(): Router {
  const router = Router();
  const cache = new Map<string, Buffer>();

  // Browsers also ask for /favicon.ico by themselves.
  const icon = auroraIconSvg().replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
  router.get(['/assets/icon.svg', '/favicon.ico'], (_req, res) => {
    res
      .set({ 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=3600' })
      .send(icon);
  });

  for (const [routePath, entry] of Object.entries(ALLOWLIST)) {
    router.get(routePath, (_req, res) => {
      let body = cache.get(routePath);
      if (!body) {
        body = readFileSync(entry.file);
        cache.set(routePath, body);
      }
      res
        .status(200)
        .set({
          'Content-Type': entry.type,
          'Cache-Control': 'public, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
        })
        .send(body);
    });
  }

  return router;
}
