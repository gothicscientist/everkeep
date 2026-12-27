import { escapeHtml } from '../html.js';
import type { CameraRecord, ClipRecord } from '../store/types.js';

const kinds = {
  human: 'People',
  vehicle: 'Vehicles',
  package_delivery: 'Packages',
  other_motion: 'Other motion',
};

/** T022 supplies this on each eligible camera. Absent until the actions are wired. */
export interface SaveChoice {
  kinds: 'everything' | readonly (keyof typeof kinds)[];
  labelsMissing?: boolean;
}

type Camera = CameraRecord & { saveChoice?: SaveChoice };

const chosen = ({ kinds: only }: SaveChoice) =>
  Object.entries(kinds).filter(([value]) => only !== 'everything' && only.some((kind) => kind === value));
/** Every type together is the same as Everything. */
const savesAll = (choice: SaveChoice) =>
  choice.kinds === 'everything' || chosen(choice).length === Object.keys(kinds).length;

/** Under the camera's name, only when the owner chose less than Everything. */
export function choiceLine({ saveChoice }: Camera): string {
  if (!saveChoice || savesAll(saveChoice)) return '';
  const names = chosen(saveChoice).map(([, label]) => label).join(', ');
  return `<div class="sub">${names}${saveChoice.labelsMissing ? ' · No labels yet' : ''}</div>`;
}

export function cameraChoice(camera: Camera, row: string): string {
  const choice = camera.saveChoice;
  if (!choice) return `<li>${row}</li>`;
  const all = savesAll(choice);
  const checks = Object.entries(kinds).map(([value, label]) => {
    const checked = all || chosen(choice).some(([kind]) => kind === value);
    return `<label><input type="checkbox" name="kinds" value="${value}"${checked ? ' checked' : ''}>${label}</label>`;
  }).join('');
  const name = escapeHtml(camera.name);
  return `<li class="cam-choice" id="save-${escapeHtml(camera.deviceId)}"><details>
<summary>${row}<span class="sr-only">What to save for ${name}</span></summary>
<form method="post" action="/api/settings/what-to-save">
  <input type="hidden" name="accountId" value="${escapeHtml(camera.accountId)}">
  <input type="hidden" name="deviceId" value="${escapeHtml(camera.deviceId)}">
  <fieldset>
    <legend>What to save<span class="sr-only"> for ${name}</span></legend>
    <div class="save-mode">
      <label><input type="radio" name="mode" value="everything"${all ? ' checked' : ''}>Everything</label>
      <label><input type="radio" name="mode" value="choose"${all ? '' : ' checked'}>Choose types</label>
    </div>
    <div class="save-kinds">${checks}</div>
    ${choice.labelsMissing
      ? '<p class="save-note save-missing"><span>No labels yet, so every clip still saves.</span> <span>Labels need Smart Alerts in the Ring app.</span></p>'
      : '<p class="sub save-note"><span>Doorbell presses and unlabeled clips always save.</span> <span>Labels need Smart Alerts in the Ring app.</span></p>'}
    <p class="sub save-empty">Choose at least one type.</p>
    <button type="submit" class="btn sm"><span>Save changes<span class="sr-only"> for ${name}</span></span></button>
  </fieldset>
</form></details></li>`;
}

/** A historical choice, never inferred from today's settings. */
export const skipped = (clip: ClipRecord) =>
  clip.status === 'not_saved' && (clip.reason as string | undefined) === 'skipped_by_you';

export const skipMark = '<span class="tick muted" aria-hidden="true">–</span>';

/** `where` already contains the escaped camera and module names. */
export function saveAnyway(clip: ClipRecord, where: string, time: string): string {
  return `<form class="save-anyway" method="post" action="/api/clips/save-anyway">
  <input type="hidden" name="clipId" value="${escapeHtml(clip.id)}">
  <button type="submit">Save it anyway<span class="sr-only"> · ${where}, ${time}</span></button>
</form>`;
}
