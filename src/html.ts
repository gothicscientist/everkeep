/**
 * Pine v4 Aurora HTML page shell and escaping helpers.
 * Renders the responsive desktop evergreen sidebar + mobile tab bar for
 * signed-in screens, or a calm standalone Aurora card for auth/public states.
 */
import { auroraBannerSvg, auroraIconSvg } from './ui/pine.js';

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

export type NavSection = 'clips' | 'incidents' | 'activity' | 'settings' | 'help';

export interface PageOptions {
  /**
   * Active navigation tab. 'none' shows the tabs with none of them active. Omit for
   * standalone / public screens.
   */
  nav?: NavSection | 'none';
  /** True for public / linking / error screens without the app sidebar. */
  standalone?: boolean;
  /** Leaves out the links to the public pages, for when they are not published. */
  noLinks?: boolean;
  /** Omit the default top <h1> when the page renders its own hero banner. */
  customHeader?: boolean;
}

const ICONS: Record<NavSection, string> = {
  clips:
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3V9z"/></svg>',
  incidents:
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>',
  activity:
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h4l3-7 4 14 3-7h2"/></svg>',
  settings:
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 .99-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51.99H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  help: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 4.8.8c0 1.7-2.3 2.2-2.3 3.7"/><circle cx="12" cy="17.5" r=".8" fill="currentColor"/></svg>',
};

const NAV_ITEMS: { id: NavSection; href: string; label: string }[] = [
  { id: 'clips', href: '/clips', label: 'Clips' },
  { id: 'incidents', href: '/incidents', label: 'Incidents' },
  { id: 'activity', href: '/activity', label: 'Activity' },
  { id: 'settings', href: '/settings', label: 'Settings' },
  { id: 'help', href: '/help', label: 'Help' },
];

const MOBILE_TABS: { id: NavSection; href: string; label: string }[] = [
  { id: 'clips', href: '/clips', label: 'Clips' },
  { id: 'incidents', href: '/incidents', label: 'Incidents' },
  { id: 'settings', href: '/settings', label: 'Settings' },
  { id: 'help', href: '/help', label: 'Help' },
];

/** `body` must already be escaped. */
export function page(title: string, body: string, options: PageOptions = {}): string {
  const head = `<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · Everkeep</title>
<link rel="icon" type="image/svg+xml" href="/assets/icon.svg">
<link rel="stylesheet" href="/assets/pine-v4.css">
<link rel="stylesheet" href="/assets/motion.css">
<script src="/assets/app.js" defer></script>
</head>`;

  if (options.standalone || !options.nav) {
    return `<!doctype html>
<html lang="en">
${head}
<body>
<div class="solo">
  <main class="solo-card">
    <div class="solo-hero">
      ${auroraBannerSvg(560, 140, 'sh')}
      <div class="brand">${auroraIconSvg('si')}<span class="word">Everkeep</span></div>
    </div>
    <section class="panel">
      ${options.customHeader ? '' : `<h1>${escapeHtml(title)}</h1>`}
      ${body}
    </section>
  </main>
  ${options.noLinks ? '' : '<footer class="solo-foot"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/support">Support</a></footer>'}
</div>
</body>
</html>`;
  }

  const sidebarLinks = NAV_ITEMS.map(
    (item) =>
      `<a href="${item.href}"${item.id === options.nav ? ' class="on" aria-current="page"' : ''}>${ICONS[item.id]}<span>${item.label}</span></a>`,
  ).join('');

  const mobileTabs = MOBILE_TABS.map(
    (item) =>
      `<a href="${item.href}"${item.id === options.nav ? ' class="on" aria-current="page"' : ''}>${ICONS[item.id]}<span>${item.label}</span></a>`,
  ).join('');

  return `<!doctype html>
<html lang="en">
${head}
<body>
<div class="shell">
  <aside class="side">
    <a class="brand" href="/clips">${auroraIconSvg('bi')}<span class="word">Everkeep</span></a>
    <nav class="side-nav" aria-label="Main">${sidebarLinks}</nav>
    <div class="side-art">${auroraBannerSvg(240, 220, 'sd')}</div>
  </aside>
  <main class="main">
    ${options.customHeader ? '' : `<div class="page-head"><h1>${escapeHtml(title)}</h1></div>`}
    ${body}
  </main>
  <nav class="tabs" aria-label="Mobile">${mobileTabs}</nav>
</div>
</body>
</html>`;
}
