/* global window, document, fetch, Blob, URL, DOMParser, setTimeout, HTMLElement, HTMLAnchorElement, FormData */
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

  // Auto-detect browser timezone silently for hidden onboarding inputs and Settings dropdowns.
  const guessedZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (guessedZone) {
    for (const el of document.querySelectorAll('[data-guess-zone]')) {
      if (el.localName === 'select') {
        if ([...el.options].some(({ value }) => value === guessedZone)) el.value = guessedZone;
      } else if (el.localName === 'input') {
        el.value = guessedZone;
      }
    }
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
      caseBox.style.setProperty('--progress', '0');
      if (statusEl) statusEl.textContent = 'Preparing case bundle…';

      try {
        const response = await fetch(url, { credentials: 'same-origin' });
        if (response.status === 401) {
          caseBox.dataset.state = 'error';
          exportBtn.removeAttribute('aria-busy');
          if (statusEl) {
            const signIn = document.createElement('a');
            signIn.href = '/auth/sign-in';
            signIn.textContent = 'Sign in again';
            statusEl.replaceChildren('You are signed out. ', signIn, ', then download the bundle.');
          }
          return;
        }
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
              const progress = Math.min(1, received / total);
              caseBox.style.setProperty('--progress', progress.toFixed(3));
              if (statusEl) {
                statusEl.textContent = `Downloading case bundle… ${Math.floor(progress * 100)}%`;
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

        // The server says how many saved videos the ZIP could not hold. Then this is not "done".
        const included = Number(response.headers.get('everkeep-videos-included')) || 0;
        const leftOut = Number(response.headers.get('everkeep-videos-left-out')) || 0;
        caseBox.style.setProperty('--progress', '1');
        caseBox.dataset.state = leftOut > 0 ? 'partial' : 'done';
        exportBtn.removeAttribute('aria-busy');
        if (statusEl) {
          const size = formatBytes(received);
          const missing = `${leftOut} ${leftOut === 1 ? 'video was' : 'videos were'} left out.`;
          if (leftOut === 0) statusEl.textContent = `Clear record downloaded (${size}).`;
          else if (included === 0) {
            statusEl.textContent = `Only the summary PDF was downloaded (${size}). ${missing} The PDF says why.`;
          } else {
            statusEl.textContent = `Downloaded with ${included} of ${included + leftOut} videos (${size}). ${missing} The PDF says why.`;
          }
        }
      } catch {
        caseBox.dataset.state = 'error';
        exportBtn.removeAttribute('aria-busy');
        caseBox.style.setProperty('--progress', '0');
        if (statusEl) statusEl.textContent = 'Download could not finish. Try again.';
      }
    });
  }

  // 3. Says at once when a chosen file is too large or not an MP4, before a long upload.
  const picker = document.querySelector('input[type="file"][data-max-bytes]');
  const pickerNote = document.getElementById('upload-limit');
  if (picker && pickerNote) {
    const limitText = pickerNote.textContent;
    picker.addEventListener('change', () => {
      const file = picker.files?.[0];
      let problem = '';
      if (file && !/\.mp4$/i.test(file.name) && file.type !== 'video/mp4') {
        problem = 'This is not an MP4 file. Choose an MP4.';
      } else if (file && file.size > Number(picker.dataset.maxBytes)) {
        problem = `This file is ${formatBytes(file.size)}. Choose an MP4 up to ${picker.dataset.maxLabel}.`;
      }
      picker.setCustomValidity(problem); // the browser holds the form back until this is empty
      pickerNote.textContent = problem || limitText;
      pickerNote.classList.toggle('bad', problem !== '');
    });
  }

  // 4. Adds the owner's MP4 without leaving the page, so a refused file keeps the form as it was.
  const uploadForm = document.querySelector('form[data-upload]');
  const uploadStatus = uploadForm?.querySelector('[data-upload-status]');
  if (uploadForm && uploadStatus) {
    const button = uploadForm.querySelector('button[type="submit"]');
    const say = (bad, ...words) => {
      uploadStatus.replaceChildren(...words);
      uploadStatus.classList.toggle('bad', bad);
    };
    uploadForm.addEventListener('input', () => {
      if (!button.hasAttribute('aria-busy')) say(false); // the old problem may be fixed now
    });
    uploadForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (button.hasAttribute('aria-busy')) return; // a second press must not add the clip twice
      button.setAttribute('aria-busy', 'true');
      say(false, 'Adding your clip…');
      try {
        const res = await fetch(uploadForm.action, {
          method: 'POST',
          body: new FormData(uploadForm),
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
        if (res.ok) {
          window.location.assign(res.url); // the incident, now with the clip
          return;
        }
        if (res.status === 401 || res.status === 403) {
          const signIn = document.createElement('a');
          signIn.href = '/auth/sign-in';
          signIn.textContent = 'Sign in again';
          say(true, 'You are signed out. ', signIn, ', then add the clip.');
        } else {
          const { problem } = await res.json();
          say(true, problem);
        }
      } catch {
        say(true, 'The clip may not have been added. Reload this page to check before you try again.');
      }
      button.removeAttribute('aria-busy');
    });
  }

  // Use the larger side of the trigger, excluding the fixed mobile tabs.
  const placeMenu = (menu) => {
    const rect = menu.querySelector('summary').getBoundingClientRect();
    const bottom = document.querySelector('.tabs')?.getBoundingClientRect().top || window.innerHeight;
    menu.classList.toggle('opens-up', rect.top > bottom - rect.bottom);
  };
  document.addEventListener('toggle', ({ target }) => {
    if (target.open && target.matches?.('.clip-more')) placeMenu(target);
  }, true);
  if (document.querySelector('[data-live-list]')) {
    window.addEventListener('resize', () => {
      for (const menu of document.querySelectorAll('.clip-more[open]')) placeMenu(menu);
    });
  }

  // 5. Keeps an open Clips page true. It asks for itself again and says which version it
  // shows. When any word changed, the server's status, offer and clips replace the old ones.
  // The search form stays as it is, so nothing the customer is typing gets lost.
  const live = () => document.querySelector('[data-live-poll]');
  // What a screen reader should hear: a headline or a problem, not every count.
  const words = () => live().querySelector('.headline, .pill.warn')?.textContent ?? '';
  const rowOf = (page, id) =>
    [...page.querySelectorAll('[data-clip]')].find((row) => row.dataset.clip === id);
  // Remembers where the clips are on the screen, and returns a function that puts them back there.
  // A new clip at the top must not push another clip under the customer's finger.
  const holdPlace = () => {
    if (!(window.scrollY > 0)) return () => {}; // at the top, a new clip comes into view
    const topOf = (el) => el.getBoundingClientRect().top;
    const onScreen = (el) => topOf(el) < window.innerHeight && el.getBoundingClientRect().bottom > 0;
    const rows = [...document.querySelectorAll('[data-clip]')].filter((row) => topOf(row) < window.innerHeight);
    const inUse = document.activeElement?.closest('.search :is(input, select), [data-clip]');
    const spots = [
      ...(inUse && onScreen(inUse) ? [inUse] : []), // the clip or search field in use goes first
      ...rows.filter(onScreen),
      ...rows.reverse(), // none of those left, or below the list: the nearest clip above
    ].map((el) => [el, topOf(el)]);
    return () => {
      for (const [el, top] of spots) {
        const same = el.isConnected ? el : rowOf(document, el.dataset.clip);
        if (!same) continue; // that clip is gone
        window.scrollBy(0, topOf(same) - top);
        return;
      }
    };
  };
  if (live()) {
    const show = (html) => {
      const fresh = new DOMParser().parseFromString(html, 'text/html');
      hideDismissed(fresh);
      // Keep any open clip overflow menu open across live updates.
      for (const menu of document.querySelectorAll('[data-clip] .clip-more[open]')) {
        const row = rowOf(fresh, menu.closest('[data-clip]').dataset.clip);
        const next = row?.querySelector('.clip-more');
        if (next) {
          next.classList.toggle('opens-up', menu.classList.contains('opens-up'));
          next.open = true;
        }
      }
      const focused = document.activeElement;
      const focusedClip = focused?.closest('[data-clip]')?.dataset.clip;
      const before = new Map(
        [...document.querySelectorAll('[data-clip]')].map((row) => [row.dataset.clip, row.dataset.status]),
      );
      const hadNone = live().dataset.kept === '0';
      const putBack = holdPlace();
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
      // The keyboard stays where it was: on the same control of the same clip, or else on that clip's menu.
      if (focused && focused !== document.body && !focused.isConnected) {
        const row = focusedClip && rowOf(document, focusedClip);
        const same = (el) =>
          el.localName === focused.localName &&
          ['href', 'formaction'].every((name) => el.getAttribute(name) === focused.getAttribute(name));
        const next = row
          ? ([...row.querySelectorAll('a, button, summary')].find(same) ?? row.querySelector('summary') ?? row.querySelector('a'))
          : focused.hasAttribute('href') && [...document.links].find(same);
        // The page must not jump: the customer may have scrolled away from that clip.
        if (next) next.focus({ preventScroll: true });
      }
      putBack();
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

  // 6. The first-visit tour. It opens by itself once, and from Help at any time.
  // Skip, the last button and the Escape key all close it.
  const tour = document.querySelector('[data-tour]');
  if (tour?.showModal) {
    const steps = [...tour.querySelectorAll('[data-tour-step]')];
    const dots = tour.querySelectorAll('.tour-dots i');
    const next = tour.querySelector('[data-tour-next]');
    let at = 0;
    const go = (index) => {
      at = index;
      const last = at === steps.length - 1;
      steps.forEach((step, i) => {
        step.hidden = i !== at;
        dots[i].classList.toggle('on', i === at);
      });
      tour.querySelector('[data-tour-skip]').hidden = last;
      next.firstElementChild.textContent = last ? next.dataset.end : 'Next';
      steps[at].querySelector('h2').focus(); // read out by a screen reader
    };
    const open = () => {
      tour.showModal();
      go(0);
    };
    next.addEventListener('click', () => {
      if (at < steps.length - 1) {
        go(at + 1);
        return;
      }
      tour.close();
      // "Finish setup": on to the first step that is still open.
      const todo = document.querySelector('.panel.todo h2');
      if (todo) {
        todo.tabIndex = -1;
        todo.focus();
      }
    });
    tour.querySelector('[data-tour-skip]').addEventListener('click', () => tour.close());
    for (const button of document.querySelectorAll('[data-tour-open]')) {
      button.hidden = false;
      button.addEventListener('click', open);
    }
    if (tour.matches('[data-tour-auto]')) {
      open();
      // If this fails, the tour opens once more on the next visit.
      fetch('/api/tour/seen', { method: 'POST', credentials: 'same-origin', keepalive: true }).catch(() => {});
    }
  }
})();
