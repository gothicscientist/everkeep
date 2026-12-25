// Production UI spec for the optional PC/NAS Companion Desktop Tray App (360px macOS menu-bar / Windows system-tray popover).
// Feature-flagged behind COMPANION_ENABLED=true pending written Ring confirmation (DEC-005).
// Pairing code matches src/routes/companion.ts (8-character XXXX-XXXX code shown by the tray app, approved in signed-in Everkeep web Settings).
import { btn, heroArt, ico, page, tick } from './parts.mjs';

const tray = ({ live, pill, big, sub, body, footLeft, footRight }) => `<div class="tray">
  <header class="tray-head${live ? ' is-live' : ''}">
    ${heroArt()}
    <div class="tray-top">
      <span class="tray-brand"><img src="/assets/icon.png" alt="" width="30" height="30">Everkeep</span>
      <span class="pill ${live ? 'live' : 'stopped'}"><i class="beat"></i>${pill}</span>
    </div>
    <div class="tray-status">
      <div><p class="num">${big}</p><p class="what">${sub}</p></div>
    </div>
  </header>
  <div class="tray-body">${body}</div>
  <footer class="tray-foot"><span>${footLeft}</span>${footRight}</footer>
</div>`;

const trayActive = tray({
  live: true,
  pill: 'Saving to PC',
  big: '11,418',
  sub: 'clips saved · 3 cameras active',
  body: `<section class="tray-card">
      <div class="tray-folder"><code>D:\\Everkeep</code><a class="link" href="#open-folder">Open folder</a></div>
      <label class="field">642 GB free of 1 TB<progress class="bar" value="358" max="1000"></progress></label>
      <div class="row-between"><span class="sub">Home PC · Auto-start on</span><button class="btn soft small" type="button"><span>Pause</span></button></div>
    </section>
    <section class="tray-card">
      <b>Recent MP4 files</b>
      <ul class="tray-clips">
        <li>${tick('saved')}<div><b>Front Door · 2:18 PM</b><small>14-18-04 Motion.mp4 · 8.1 MB</small></div></li>
        <li>${tick('copying')}<div><b>Driveway · 2:16 PM</b><small>Downloading 4.2 of 9.6 MB…</small></div></li>
        <li>${tick('saved')}<div><b>Backyard · 12:38 PM</b><small>12-38-11 Motion.mp4 · 5.4 MB</small></div></li>
      </ul>
    </section>`,
  footLeft: 'Plain MP4s · No audio',
  footRight: '<a href="/clips">Open web app</a>',
});

const trayPair = tray({
  live: false,
  pill: 'Not paired',
  big: 'Pair PC',
  sub: 'Approve this code in Everkeep Settings',
  body: `<section class="tray-code">
      <span class="sub">Your pairing code</span>
      <strong>K7M4-P9W2</strong>
      <span class="sub">Expires in 9 min · Waiting for approval</span>
    </section>
    <section class="tray-card">
      <div class="tray-folder"><code>D:\\Everkeep</code><a class="link" href="#pick-folder">Change folder</a></div>
      <span class="sub">642 GB free · New clips write as plain MP4s</span>
    </section>
    ${btn('Open Everkeep to approve', 'wide', 'type="button"')}`,
  footLeft: 'Never receives Ring passwords',
  footRight: '<a href="#new-code">New code</a>',
});

const trayPaused = tray({
  live: false,
  pill: 'Paused',
  big: 'Paused',
  sub: '2 new clips waiting to copy',
  body: `<section class="tray-card">
      <div class="tray-folder"><code>D:\\Everkeep</code><a class="link" href="#open-folder">Open folder</a></div>
      <p class="sub">Google Drive backup is unaffected. Resume anytime to copy waiting clips.</p>
      ${btn('Resume saving', 'wide', 'type="button"')}
    </section>
    <section class="tray-card">
      <b>Last saved</b>
      <ul class="tray-clips">
        <li>${tick('saved')}<div><b>Front Door · 2:18 PM</b><small>14-18-04 Motion.mp4 · 8.1 MB</small></div></li>
      </ul>
    </section>`,
  footLeft: '642 GB free',
  footRight: '<a href="/clips">Open web app</a>',
});

const trayErrors = tray({
  live: false,
  pill: 'Stopped',
  big: 'Disk full',
  sub: 'Only 180 MB free on D:\\',
  body: `<section class="tray-card err">
      <div class="row-inline">${tick('failed')}<b>Can't save new MP4s</b></div>
      <p class="sub">Free up space on D:\\ or pick another folder or NAS share. 4 clips are waiting.</p>
      ${btn('Choose another folder', 'wide', 'type="button"')}
    </section>
    <section class="tray-card err">
      <div class="row-inline"><span class="art ember">${ico('offline')}</span><div><b>Offline state preview</b><p class="sub">Can't reach Everkeep. Retrying automatically when internet returns.</p></div></div>
      <button class="btn soft small wide" type="button"><span>Retry now</span></button>
    </section>`,
  footLeft: 'Google Drive unaffected',
  footRight: '<a href="/support">Help</a>',
});

export const COMPANION = {
  'tray-active': page('Everkeep Companion — Saving', trayActive),
  'tray-pair': page('Everkeep Companion — Pair', trayPair),
  'tray-paused': page('Everkeep Companion — Paused', trayPaused),
  'tray-errors': page('Everkeep Companion — Errors', trayErrors),
};
