/* global window, document, fetch, Blob, URL, DOMParser, setTimeout, HTMLElement, HTMLAnchorElement */
/* Progressive enhancement for Everkeep Pine v4 Aurora.
 * Follows motion.css contract strictly: zero fake timers claiming success.
 * Every progress or success state is driven solely by real network/server events.
 */
(() => {
  // 1. Dismissible coverage card on Clips (reappears if the uncovered camera set changes).
  const nudge = document.querySelector('[data-coverage-nudge]');
  if (nudge instanceof HTMLElement) {
    const key = `everkeep.nudge.dismissed.${nudge.dataset.coverageKey || ''}`;
    try {
      if (window.localStorage.getItem(key) === '1') nudge.hidden = true;
    } catch {
      // Ignore storage restrictions.
    }
    const closeBtn = nudge.querySelector('[data-dismiss-nudge]');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        nudge.hidden = true;
        try {
          window.localStorage.setItem(key, '1');
        } catch {
          // Ignore storage restrictions.
        }
      });
    }
  }

  // 2. Real byte-progress Case Bundle ZIP download driving .m-case[data-state].
  const caseBox = document.querySelector('.m-case[data-export-url]');
  const exportBtn = caseBox?.querySelector('[data-export-trigger]');
  const statusEl = caseBox?.querySelector('[data-export-status]');
  if (caseBox instanceof HTMLElement && exportBtn instanceof HTMLAnchorElement) {
    exportBtn.addEventListener('click', async (event) => {
      event.preventDefault();
      if (caseBox.dataset.state === 'packing') return;
      const url = caseBox.dataset.exportUrl;
      if (!url) return;

      caseBox.dataset.state = 'packing';
      caseBox.style.setProperty('--progress', '0.05');
      if (statusEl) statusEl.textContent = 'Preparing case bundle…';

      try {
        const response = await fetch(url, { credentials: 'same-origin' });
        if (!response.ok || !response.body) {
          throw new Error(`HTTP ${response.status}`);
        }
        const total = Number(response.headers.get('content-length')) || 0;
        const reader = response.body.getReader();
        const chunks = [];
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.byteLength;
            if (total > 0) {
              const progress = Math.min(0.98, received / total);
              caseBox.style.setProperty('--progress', progress.toFixed(3));
            }
          }
        }
        const blob = new Blob(chunks, { type: 'application/zip' });
        const disp = response.headers.get('content-disposition') || '';
        const match = /filename="([^"]+)"/.exec(disp);
        const filename = match ? match[1] : 'everkeep-case-bundle.zip';
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);

        caseBox.style.setProperty('--progress', '1');
        caseBox.dataset.state = 'done';
        if (statusEl) statusEl.textContent = 'Case bundle downloaded.';
      } catch {
        caseBox.dataset.state = 'idle';
        caseBox.style.setProperty('--progress', '0');
        if (statusEl) statusEl.textContent = 'Download could not finish. Try again.';
      }
    });
  }

  // 3. Keeps an open Clips page true. When /api/status says something changed, the server
  // draws the page again and its words, glow and clips replace the old ones. The search
  // form stays as it is, so nothing the customer is typing gets lost.
  const live = () => document.querySelector('[data-live-poll]');
  if (live()) {
    const refresh = async () => {
      const res = await fetch(window.location.href, { credentials: 'same-origin' });
      if (!res.ok) return;
      const fresh = new DOMParser().parseFromString(await res.text(), 'text/html');
      const focused = document.activeElement?.getAttribute('href');
      for (const part of ['[data-live-poll]', '[data-live-list]']) {
        const next = fresh.querySelector(part);
        if (next) document.querySelector(part)?.replaceWith(next);
      }
      if (focused && document.activeElement === document.body) {
        [...document.links].find((link) => link.getAttribute('href') === focused)?.focus();
      }
    };
    const poll = async () => {
      try {
        const res = await fetch('/api/status', { credentials: 'same-origin' });
        if (res.status === 401) {
          window.location.reload(); // signed out: nothing here is known to be true any more
        } else if (res.ok && (await res.json()).version !== live().dataset.version) {
          await refresh();
        }
      } catch {
        // No connection: the old version stays on the page, so the next check tries again.
      }
    };
    window.setInterval(poll, 30_000);
    // A phone or laptop that was asleep checks at once.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void poll();
    });
  }
})();
