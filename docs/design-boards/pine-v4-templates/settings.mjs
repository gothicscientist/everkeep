// Production templates for Live Settings, Plan/Billing, Storage (Drive-only default per DEC-005 + optional COMPANION_ENABLED toggle), and Account Deletion.
import { btn, frame, ico, page, tick } from './parts.mjs';

function storageSection(companion) {
  const drive = `<li class="set-row">
    <div class="set-item"><span class="art">${ico('cloud')}</span><div><b>Google Drive</b><small>Connected · Everkeep folder · alex@example.com</small></div></div>
    <span class="chip">Saving</span>
  </li>`;
  if (!companion) {
    return `<section class="set-card">
      <div class="row-between"><h2>Backup destination</h2><span class="chip">Google Drive</span></div>
      <ul class="set-list">${drive}</ul>
      <div class="row-between"><span class="sub">Uses narrow drive.file access. Plain MP4 files, no audio by default.</span><a class="link" href="/api/drive/reconnect">Reconnect</a></div>
    </section>`;
  }
  return `<section class="set-card">
    <div class="row-between"><h2>Backup destinations</h2><span class="chip gold">COMPANION_ENABLED=true</span></div>
    <ul class="set-list">
      ${drive}
      <li>
        <div class="set-item"><span class="art">${ico('pc')}</span><div><b>Home PC (Windows)</b><small>Paired · D:\\Everkeep · Last seen 2 min ago</small></div></div>
        <form method="post" action="/api/companion/remove">${btn('Remove', 'soft small', 'type="submit"')}</form>
      </li>
    </ul>
    <form class="pair-form" method="post" action="/api/companion/approve">
      <label class="field">Pair another PC or NAS<input class="input" name="code" placeholder="K7M4-P9W2" autocomplete="off"><small>Type the 8-character code shown by the Everkeep desktop app. Only approve codes from your own computer.</small></label>
      ${btn('Connect', '', 'type="submit"')}
    </form>
  </section>`;
}

const camerasCard = `<section class="set-card">
  <div class="row-between"><h2>Cameras</h2><a class="link" href="/ring/my-apps">Manage in Ring My Apps</a></div>
  <div class="banner">
    <span class="art gold">${ico('camera')}</span>
    <div><h2>2 cameras not backed up yet</h2><p>Back Door and Shed. $2.99 each per month.</p></div>
    <a class="btn small" href="/ring/my-apps"><span>Open Ring My Apps</span></a>
  </div>
  <ul class="set-list">
    <li><div class="set-item">${tick('saved')}<div><b>Front Door</b><small>Online · Saving new clips</small></div></div><span class="chip">In plan</span></li>
    <li><div class="set-item">${tick('saved')}<div><b>Driveway</b><small>Online · Saving new clips</small></div></div><span class="chip">In plan</span></li>
    <li><div class="set-item">${tick('failed')}<div><b>Garage</b><small>Offline since 1:40 PM</small></div></div><span class="chip ember">Offline</span></li>
    <li><div class="set-item"><span class="art">${ico('lock')}</span><div><b>Side Gate</b><small>Video encryption is on. Skipping here does not stop Ring billing.</small></div></div><span class="chip cedar">Encrypted</span></li>
  </ul>
</section>`;

const planCard = `<section class="set-card">
  <h2>Plan &amp; billing</h2>
  <div class="plan-box">
    <div class="row-between"><b>Automatic backup</b><span class="chip">Active</span></div>
    <p class="plan-price">$8.97 <span class="sub">/ month</span></p>
    <p class="sub">3 cameras · $2.99 each per month · Paid through May 1</p>
    <p class="sub">Ring bills this plan. If you cancel, saving continues through your Paid through date.</p>
  </div>
  <a class="btn soft wide" href="/ring/my-apps"><span>Manage or cancel in Ring My Apps</span></a>
</section>`;

const alertsCard = `<section class="set-card">
  <h2>Email alerts</h2>
  <form class="stack-sm" method="post" action="/settings/emails">
    <ul class="set-list">
      <li><div class="set-item"><span class="art">${ico('mail')}</span><div><b>Monthly backup summary</b><small>Clips saved, clips past 180 days, and any gaps.</small></div></div><input class="switch" type="checkbox" role="switch" name="monthly" aria-label="Monthly backup summary" checked></li>
      <li><div class="set-item"><span class="art">${ico('offline')}</span><div><b>Camera offline alert</b><small>Sends after a camera stays offline for 15 minutes.</small></div></div><input class="switch" type="checkbox" role="switch" name="offline" aria-label="Camera offline alert" checked></li>
      <li><div class="set-item"><span class="art">${ico('cloud')}</span><div><b>Saving stopped alert</b><small>Sends right away if Drive is full or signed out.</small></div></div><input class="switch" type="checkbox" role="switch" name="stopped" aria-label="Saving stopped alert" checked></li>
    </ul>
    ${btn('Save alert settings', 'soft small', 'type="submit"')}
  </form>
</section>`;

const dangerCard = (companion) => `<section class="danger-zone">
  <h2>Delete account</h2>
  <p><strong>Deleting your Everkeep account does not cancel billing. Cancel in Ring My Apps.</strong></p>
  <p>Removes your Everkeep account, clip index, incident notes, and tokens immediately. Clips already saved in ${companion ? 'your Google Drive and on your PC' : 'your Google Drive'} stay yours.</p>
  <div><a class="btn danger small" href="/settings/delete"><span>Delete Everkeep account</span></a></div>
</section>`;

const settingsBody = (companion) => `<div class="row-between">
  <div><h1>Settings</h1><p class="sub">Signed in as alex@example.com · Time zone: America/New_York</p></div>
  <a class="txt" href="/support">Support &amp; FAQ</a>
</div>
<div class="settings-grid">
  <div class="stack-md">
    ${camerasCard}
    ${storageSection(companion)}
  </div>
  <div class="stack-md">
    ${planCard}
    ${alertsCard}
    ${dangerCard(companion)}
  </div>
</div>`;

const deleteConfirmPhone = `<a class="crumb" href="/settings">${ico('back')}Settings</a>
<h1>Delete account</h1>
<div class="banner stop">
  <span class="art ember">${ico('card')}</span>
  <div><h2>Billing is separate</h2><p>Deleting your Everkeep account does not cancel billing. Cancel in Ring My Apps.</p></div>
</div>
<section class="delete-box">
  <h2>What is deleted now</h2>
  <ul class="keep-list">
    <li>${tick('failed')}<span>Your Everkeep account, camera list, clip index, gap history, and incident notes.</span></li>
    <li>${tick('failed')}<span>Encrypted Ring and Google Drive access tokens.</span></li>
  </ul>
  <hr class="divider">
  <h2>What stays yours</h2>
  <ul class="keep-list">
    <li>${tick('saved')}<span>Every plain MP4 clip already saved in your Google Drive (Everkeep folder).</span></li>
  </ul>
  <form class="stack-sm" method="post" action="/account/delete">
    ${btn(`${ico('bin')}Delete my Everkeep account`, 'danger wide', 'type="submit"')}
    <a class="btn soft wide" href="/settings"><span>Keep my account</span></a>
  </form>
</section>`;

const deleteDonePhone = `<section class="set-card">
  <div class="row-inline">${tick('saved')}<h1>Account deleted</h1></div>
  <p class="sub">Your Everkeep account, clip index, incident notes, and access tokens have been erased from our servers.</p>
  <div class="banner stop">
    <span class="art ember">${ico('card')}</span>
    <div><h2>One last step for billing</h2><p>Deleting your Everkeep account does not cancel billing. Cancel in Ring My Apps.</p></div>
  </div>
  <ul class="set-list">
    <li><div class="set-item">${tick('saved')}<div><b>Google Drive · Everkeep folder</b><small>Your saved MP4 files were left untouched.</small></div></div></li>
  </ul>
  <a class="btn wide" href="/ring/my-apps"><span>Open Ring My Apps</span></a>
</section>`;

export const SETTINGS = {
  'settings-desktop': page('Settings', frame('Settings', settingsBody(false))),
  'settings-companion-desktop': page('Settings (PC & NAS enabled)', frame('Settings', settingsBody(true))),
  'settings-phone-main': page('Settings', frame('Settings', `<div class="stack-md"><h1>Settings</h1>${storageSection(false)}${alertsCard}</div>`)),
  'settings-phone-plan': page('Plan & billing', frame('Settings', `<div class="stack-md"><a class="crumb" href="/settings">${ico('back')}Settings</a>${planCard}${camerasCard}</div>`)),
  'settings-phone-delete': page('Delete account', frame('Settings', deleteConfirmPhone)),
  'settings-phone-deleted': page('Account deleted', `<main class="auth-wrap">${deleteDonePhone}</main>`),
};
