/** Serves the public pages. They need no sign-in and no Ring keys. */
import { Router } from 'express';
import type { CompanyDetails } from '../config.js';
import { page } from '../html.js';
import { frontPage } from '../ui/front.js';
import { publicPages, renderPublicPage } from '../publicPages.js';

export interface PublicPagesDeps {
  /** Without the company's details nothing is published: the pages would have blanks. */
  company?: CompanyDetails;
  /** The PC and NAS program is offered. */
  pc: boolean;
  /** The app itself is running, so the pages may link to its screens. */
  app: boolean;
}

export function publicPagesRouter({ company, pc, app }: PublicPagesDeps): Router {
  const router = Router();
  for (const item of publicPages(pc)) {
    const html = company && renderPublicPage(item, company, app);
    router.get(`/${item.slug}`, (_req, res) => {
      if (html) res.type('html').send(html);
      else {
        res
          .status(404)
          .type('html')
          .send(page(item.title, '<p>This page is not published yet.</p>', { standalone: true, noLinks: true }));
      }
    });
  }
  // The start page belongs to the app. Before the Ring keys exist, this one stands in for it.
  router.get('/', (_req, res) => {
    if (company) res.type('html').send(frontPage({ pc, app }));
    else res.redirect(302, '/support');
  });
  return router;
}
