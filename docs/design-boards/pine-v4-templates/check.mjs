// Verifies Board 005 strict CSP, Drive-only PC/NAS leak guard, Ring/billing copy rules, and prefers-reduced-motion in headless Chrome.
import assert from 'node:assert/strict';
import { log } from 'node:console';
import { AUTH } from './auth.mjs';
import { openChrome } from './chrome.mjs';
import { COMPANION } from './companion.mjs';
import { INCIDENTS } from './incidents.mjs';
import { serve } from './serve.mjs';
import { SETTINGS } from './settings.mjs';

const ALL = { ...INCIDENTS, ...AUTH, ...SETTINGS, ...COMPANION };
const DRIVE_ONLY = { ...INCIDENTS, ...AUTH, 'settings-desktop': SETTINGS['settings-desktop'], 'settings-phone-main': SETTINGS['settings-phone-main'], 'settings-phone-plan': SETTINGS['settings-phone-plan'], 'settings-phone-delete': SETTINGS['settings-phone-delete'], 'settings-phone-deleted': SETTINGS['settings-phone-deleted'] };

for (const [name, html] of Object.entries(ALL)) {
  assert.ok(!/<script\b|\bstyle\s*=/i.test(html), `CSP violation in ${name}: inline style or script found`);
  assert.ok(!/court-ready/i.test(html), `Prohibited claim "court-ready" in ${name}`);
}

for (const [name, html] of Object.entries(DRIVE_ONLY)) {
  const leak = html.match(/\bPC\b|\bNAS\b|\bcompanion\b|D:\\/i);
  assert.ok(!leak, `Drive-only guard failed in ${name}: found "${leak?.[0]}"`);
}

// Required Ring, billing, and provenance strings
assert.ok(INCIDENTS['incidents-timeline'].includes('Added by you'), 'Missing "Added by you" on desktop timeline');
assert.ok(INCIDENTS['incidents-phone-timeline'].includes('Added by you'), 'Missing "Added by you" on phone timeline');
assert.ok(INCIDENTS['incidents-export-ready'].includes('Clear record ready'), 'Missing "clear record" on export ready');
assert.ok(SETTINGS['settings-desktop'].includes('Automatic backup'), 'Missing plan name on settings');
assert.ok(SETTINGS['settings-desktop'].includes('Paid through'), 'Missing Paid through on settings');
assert.ok(SETTINGS['settings-desktop'].includes('$2.99 each per month'), 'Missing per-month coverage wording');
assert.ok(SETTINGS['settings-phone-delete'].includes('Deleting your Everkeep account does not cancel billing. Cancel in Ring My Apps.'), 'Missing billing warning on delete');
assert.ok(SETTINGS['settings-phone-deleted'].includes('Deleting your Everkeep account does not cancel billing. Cancel in Ring My Apps.'), 'Missing billing warning on deleted confirmation');
assert.ok(COMPANION['tray-pair'].includes('K7M4-P9W2'), 'Missing 8-char XXXX-XXXX pairing code matching src/routes/companion.ts');

const site = await serve();
const chrome = await openChrome();
try {
  await chrome.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await chrome.size(1440, 900, 1);
  for (const path of ['pages/incidents-index.html', 'pages/incidents-timeline.html', 'pages/auth-sign-in.html', 'pages/auth-relinked.html', 'pages/settings-desktop.html', 'pages/tray-active.html']) {
    await chrome.open(`${site.url}/${path}`);
    const leaked = await chrome.run(`(() => {
      const out = [];
      for (const el of document.querySelectorAll('*')) {
        const s = getComputedStyle(el);
        if (s.animationName !== 'none') out.push('anim:' + el.className + ':' + s.animationName);
        if (s.transitionProperty !== 'none' && s.transitionDuration !== '0s') out.push('trans:' + el.className + ':' + s.transitionDuration);
      }
      return out;
    })()`);
    assert.deepEqual(leaked, [], `Reduced motion leaked on ${path}: ${leaked.join(', ')}`);
  }
  log(`OK: verified ${Object.keys(ALL).length} templates (CSP, Drive-only guard, copy rules, prefers-reduced-motion).`);
} finally {
  chrome.close();
  site.close();
}
