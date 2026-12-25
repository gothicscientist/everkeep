// Verifies email template escaping/nesting and prefers-reduced-motion in headless Chrome. Run: node check.mjs
import assert from 'node:assert/strict';
import { log } from 'node:console';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { openChrome } from './chrome.mjs';
import { fill, subject } from './emails/fill.mjs';
import { EMAILS, TEXTS } from './emails/samples.mjs';
import { serve } from './serve.mjs';

for (const [key, html] of Object.entries(EMAILS)) assert.ok(!/\{\{|<!-- (if|each|end):/.test(html), `Unexpanded HTML in ${key}`);
for (const [key, text] of Object.entries(TEXTS)) assert.ok(!/\{\{|<!-- (if|each|end):/.test(text), `Unexpanded text in ${key}`);

const digest = readFileSync(new URL('emails/email-monthly-digest.html', import.meta.url), 'utf8');
const safe = fill(digest, {
  assets_url: '/emails/img', open_url: 'https://example.com', emails_url: 'https://example.com', stop_url: 'https://example.com/stop',
  company: 'Example Co', address: '1 Main St', count: '10', count_label: 'clips', preview: 'ok',
  stats: [{ number: '10', label: 'saved', width: '100%' }],
  failed_title: '', failed_note: '', failed_url: '',
  cameras: [{ camera: '<script>{{stop_url}}</script>', clips: '10', bar: '100%' }],
  notes: [],
});
assert.ok(safe.includes('&#60;script&#62;{{stop_url}}&#60;/script&#62;'), 'Single-pass HTML escaping failed');
assert.ok(!safe.includes('<!-- end:notes -->'), 'Nested notes close tag leaked');
assert.equal(subject('<title>{{a}}\n{{b}}</title>', { a: 'Hello\r\nworld', b: 'ok' }), 'Hello world ok');

const site = await serve();
const chrome = await openChrome();
try {
  await chrome.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await chrome.size(1440, 900, 1);
  for (const path of ['pages/home.html', 'pages/components-sheet.html', 'pages/search.html']) {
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
  log('OK: emails (escaping, nesting, subjects) and prefers-reduced-motion verified.');
} finally {
  chrome.close();
  site.close();
}
