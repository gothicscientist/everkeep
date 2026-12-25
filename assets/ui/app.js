/* global window, document, fetch, Blob, URL, DOMParser, setTimeout, HTMLElement, HTMLAnchorElement */
/* Progressive enhancement for Everkeep Pine v4 Aurora.
 * Follows motion.css contract strictly: zero fake timers claiming success.
 * Every progress or success state is driven solely by real network/server events.
 */
(() => {
  // 1. Dismissible coverage card on Clips (reappears if the uncovered camera set changes).
  // The card can come and go while the page is open, so this works on any page it is in.
  const dismissed = new Set(); // still remembers when the browser blocks storage
  const hideDismissed = (page) => {
    const nudge = page.querySelector('[data-coverage-nudge]');
    if (!nudge) return;
    const key = `everkeep.nudge.dismissed.${nudge.dataset.coverageKey || ''}`;
    try {
      if (window.localStorage.getItem(key) === '1') dismissed.add(key);
    } catch {
      // Ignore storage restrictions.
    }
    if (dismissed.has(key)) nudge.parentElement.hidden = true;
  };
  hideDismissed(document);
  document.addEventListener('click', (event) => {
    if (!event.target.closest?.('[data-dismiss-nudge]')) return;
    const nudge = event.target.closest('[data-coverage-nudge]');
    const key = `everkeep.nudge.dismissed.${nudge.dataset.coverageKey || ''}`;
    dismissed.add(key);
    try {
      window.localStorage.setItem(key, '1');
    } catch {
      // Ignore storage restrictions.
    }
    hideDismissed(document);
  });

  // A first-time customer's own time zone, instead of New York's. They can still change it.
  for (const select of document.querySelectorAll('select[data-guess-zone]')) {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if ([...select.options].some(({ value }) => value === zone)) select.value = zone;
  }

  // Ring did not give the picture: the plain clip tile stays, without a broken image on it.
  const hideBroken = (img) => {
    if (img.matches?.('.thumb img')) img.remove();
  };
  document.addEventListener('error', (event) => hideBroken(event.target), true);
  for (const img of document.querySelectorAll('.thumb img')) {
    if (img.complete && img.naturalWidth === 0 && img.loading !== 'lazy') hideBroken(img);
  }

  // 2. Real byte-progress Case Bundle ZIP download driving .m-case[data-state].
  const formatBytes = (bytes) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };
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
      exportBtn.setAttribute('aria-busy', 'true');
      caseBox.style.setProperty('--progress', '0.08');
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
              const progress = Math.min(0.98, Math.max(0.12, received / total));
              caseBox.style.setProperty('--progress', progress.toFixed(3));
              if (statusEl) {
                statusEl.textContent = `Downloading case bundle… ${Math.round(progress * 100)}%`;
              }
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
        exportBtn.removeAttribute('aria-busy');
        if (statusEl) {
          statusEl.textContent = `Clear record downloaded (${formatBytes(received)}).`;
        }
      } catch {
        caseBox.dataset.state = 'error';
        exportBtn.removeAttribute('aria-busy');
        caseBox.style.setProperty('--progress', '0');
        if (statusEl) statusEl.textContent = 'Download could not finish. Try again.';
      }
    });
  }

  // 3. Keeps an open Clips page true. It asks for itself again and says which version it
  // shows. When any word changed, the server's status, offer and clips replace the old ones.
  // The search form stays as it is, so nothing the customer is typing gets lost.
  const live = () => document.querySelector('[data-live-poll]');
  // What a screen reader should hear: a headline or a problem, not every count.
  const words = () => live().querySelector('.headline, .pill.warn')?.textContent ?? '';
  if (live()) {
    const show = (html) => {
      const fresh = new DOMParser().parseFromString(html, 'text/html');
      hideDismissed(fresh);
      const focused = document.activeElement?.getAttribute('href');
      const before = new Map(
        [...document.querySelectorAll('[data-clip]')].map((row) => [row.dataset.clip, row.dataset.status]),
      );
      const hadNone = live().dataset.kept === '0';
      const wordsBefore = words();
      for (const part of ['[data-live-poll]', '[data-live-notice]', '[data-live-offer]', '[data-live-list]']) {
        const old = document.querySelector(part);
        const next = fresh.querySelector(part);
        if (old && next && !old.isEqualNode(next)) old.replaceWith(next);
      }
      // The first save, seen happening: the server said none, and now it says at least one.
      if (hadNone && live().matches('.m-first')) live().classList.add('go');
      if (words() !== wordsBefore) document.querySelector('[data-live-said]').textContent = words();
      // Only a clip that this page showed as waiting, and that the server now calls saved.
      for (const row of document.querySelectorAll('[data-clip][data-status="saved"]')) {
        if (before.get(row.dataset.clip) === 'waiting') row.classList.add('just-saved');
      }
      if (focused && document.activeElement === document.body) {
        [...document.links].find((link) => link.getAttribute('href') === focused)?.focus();
      }
    };
    const poll = async () => {
      // By the next check it is no longer "just".
      for (const row of document.querySelectorAll('.just-saved')) row.classList.remove('just-saved');
      try {
        const res = await fetch(window.location.href, {
          credentials: 'same-origin',
          headers: { 'Everkeep-Version': live().dataset.version },
        });
        if (res.status === 401) {
          window.location.reload(); // signed out: nothing here is known to be true any more
        } else if (res.status === 200) {
          show(await res.text()); // 204: nothing changed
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
