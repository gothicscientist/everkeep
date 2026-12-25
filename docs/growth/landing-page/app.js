/* global document, window, URLSearchParams, fetch */

const PRICE_PER_CAMERA = 2.99;
const MIN_CAMERAS = 1;
const MAX_CAMERAS = 10;

function formatUsd(amount) {
  return `$${amount.toFixed(2)}`;
}

function initCalculator() {
  const slider = document.getElementById('camera-slider');
  const minusBtn = document.getElementById('cam-minus');
  const plusBtn = document.getElementById('cam-plus');
  const countDisplay = document.getElementById('cam-count-display');
  const monthlyTotal = document.getElementById('monthly-total');
  const breakdown = document.getElementById('calc-breakdown');
  const annualTotal = document.getElementById('annual-total');
  const waitlistSelect = document.getElementById('wl-cams');

  if (!slider || !countDisplay || !monthlyTotal || !breakdown || !annualTotal) {
    return;
  }

  function render(rawValue, syncSelect) {
    const cams = Math.max(MIN_CAMERAS, Math.min(MAX_CAMERAS, Number(rawValue) || 1));
    const monthly = cams * PRICE_PER_CAMERA;
    const annual = monthly * 12;
    const unitLabel = cams === 1 ? 'camera' : 'cameras';

    slider.value = String(cams);
    countDisplay.textContent = String(cams);
    monthlyTotal.innerHTML = `${formatUsd(monthly)}<span class="per-unit"> / month</span>`;
    breakdown.textContent = `${cams} ${unitLabel} × ${formatUsd(PRICE_PER_CAMERA)}`;
    annualTotal.textContent = `${formatUsd(annual)} / year · Sensors $0`;

    if (minusBtn) {
      minusBtn.disabled = cams <= MIN_CAMERAS;
    }
    if (plusBtn) {
      plusBtn.disabled = cams >= MAX_CAMERAS;
    }
    if (syncSelect && waitlistSelect) {
      waitlistSelect.value = String(cams);
    }
  }

  slider.addEventListener('input', () => render(slider.value, true));

  if (minusBtn) {
    minusBtn.addEventListener('click', () => render(Number(slider.value) - 1, true));
  }
  if (plusBtn) {
    plusBtn.addEventListener('click', () => render(Number(slider.value) + 1, true));
  }
  if (waitlistSelect) {
    waitlistSelect.addEventListener('change', () => render(waitlistSelect.value, false));
  }

  render(slider.value, false);
}

function initCompareMode() {
  const params = new URLSearchParams(window.location.search);
  const queryMode = params.get('compare');
  const bodyMode = document.body.getAttribute('data-compare-mode') || 'named';
  const activeMode = queryMode === 'generic' || bodyMode === 'generic' ? 'generic' : 'named';

  const headers = document.querySelectorAll('#compare-table thead th[data-generic]');
  headers.forEach((th) => {
    const text = th.getAttribute(activeMode === 'generic' ? 'data-generic' : 'data-named');
    if (text) {
      th.textContent = text;
    }
  });
}

function initUtmCapture() {
  const params = new URLSearchParams(window.location.search);
  const keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
  keys.forEach((key) => {
    const el = document.getElementById(key);
    const val = params.get(key);
    if (el && val) {
      el.value = val;
    }
  });
}

function initWaitlistForm() {
  const form = document.getElementById('waitlist-form');
  const statusEl = document.getElementById('waitlist-status');
  const emailEl = document.getElementById('wl-email');
  const readyEl = document.getElementById('wl-ready');
  const camsEl = document.getElementById('wl-cams');
  const storageEl = document.getElementById('wl-storage');

  if (!form || !statusEl || !emailEl) {
    return;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    statusEl.className = 'form-status small';

    const email = emailEl.value.trim();
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (!emailOk) {
      statusEl.classList.add('err');
      statusEl.textContent = 'Enter a valid email address so we can send the launch notice.';
      emailEl.focus();
      return;
    }

    if (readyEl && !readyEl.checked) {
      statusEl.classList.add('err');
      statusEl.textContent = 'Confirm the paid Ring plan and encryption note above before joining.';
      readyEl.focus();
      return;
    }

    const payload = {
      email,
      camera_count: camsEl ? Number(camsEl.value) : 4,
      storage_pref: storageEl ? storageEl.value : 'pc_nas_and_drive',
      paid_ring_standard: true,
      utm_source: document.getElementById('utm_source')?.value || '',
      utm_medium: document.getElementById('utm_medium')?.value || '',
      utm_campaign: document.getElementById('utm_campaign')?.value || '',
      utm_content: document.getElementById('utm_content')?.value || '',
      utm_term: document.getElementById('utm_term')?.value || '',
      captured_at: new Date().toISOString(),
    };

    const endpoint = (form.getAttribute('data-waitlist-endpoint') || '').trim();
    if (!endpoint) {
      statusEl.classList.add('ok');
      statusEl.textContent = `Preview captured locally for ${email} (${payload.camera_count} cameras). Connect data-waitlist-endpoint before going live.`;
      return;
    }

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      statusEl.classList.add('ok');
      statusEl.textContent = 'You are on the launch list. We will send one plain-text email when Everkeep goes live.';
      form.reset();
    } catch {
      statusEl.classList.add('err');
      statusEl.textContent = 'Could not save your signup right now. Email support@everkeep.app instead.';
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initCalculator();
  initCompareMode();
  initUtmCapture();
  initWaitlistForm();
});
