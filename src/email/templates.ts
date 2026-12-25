/**
 * Safe HTML + plain-text email templates matching Pine v4 Aurora (Design Board 004 & 005).
 *
 * Every interpolated value is HTML-escaped. When `pc` is false (DEC-005 Drive-only
 * default), zero copy mentions PC, NAS, or a companion program.
 */
import { escapeHtml } from '../html.js';

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
}

export interface EmailFooter {
  /** One line above the links. */
  note?: string;
  emailsUrl?: string;
  stopUrl?: string;
  stopLabel?: string;
  companyName: string;
  postalAddress: string;
}

function wrapHtml(options: {
  title: string;
  preview: string;
  bannerTone: 'live' | 'quiet' | 'warn';
  headline: string;
  subline: string;
  bodyHtml: string;
  cta?: { label: string; url: string };
  /** Small print under the button. */
  afterCtaHtml?: string;
  footer: EmailFooter;
}): string {
  const bannerBg =
    options.bannerTone === 'live'
      ? '#0B1F17'
      : options.bannerTone === 'warn'
        ? '#3B1E12'
        : '#12211B';
  const accentBar =
    options.bannerTone === 'live'
      ? '#34A877'
      : options.bannerTone === 'warn'
        ? '#C86A35'
        : '#748E82';
  // 44 px tall, so a finger hits the right one.
  const footerLink = (url: string, label: string) =>
    `<a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 0;margin-right:20px;font-size:13px;line-height:20px;color:#1B6B4F;text-decoration:underline;">${escapeHtml(label)}</a>`;
  const footerLinks = [
    options.footer.emailsUrl ? footerLink(options.footer.emailsUrl, 'Change emails') : '',
    options.footer.stopUrl
      ? footerLink(options.footer.stopUrl, options.footer.stopLabel ?? 'Stop these emails')
      : '',
  ]
    .filter(Boolean)
    .join(' ');
  const legal = [options.footer.companyName, options.footer.postalAddress]
    .filter(Boolean)
    .map(escapeHtml)
    .join(', ');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${escapeHtml(options.title)}</title>
</head>
<body style="margin:0;padding:0;background:#F4F1E8;color:#14211B;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(options.preview)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F4F1E8;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;table-layout:fixed;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid #E3DEC9;">
<tr><td style="background:${bannerBg};padding:24px 28px;border-bottom:4px solid ${accentBar};overflow-wrap:anywhere;word-break:break-word;">
<p style="margin:0 0 8px 0;font-size:12px;letter-spacing:1.2px;text-transform:uppercase;color:#B8DEC9;font-weight:600;">EVERKEEP</p>
<h1 style="margin:0;font-size:24px;line-height:1.25;color:#F7F5EE;font-weight:700;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(options.headline)}</h1>
${options.subline ? `<p style="margin:8px 0 0 0;font-size:15px;line-height:1.45;color:#D6E5DC;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(options.subline)}</p>` : ''}
</td></tr>
<tr><td style="padding:24px 28px;font-size:15px;line-height:1.55;color:#14211B;overflow-wrap:anywhere;word-break:break-word;">
${options.bodyHtml}
${
  options.cta
    ? `<p style="margin:24px 0 0 0;"><a href="${escapeHtml(options.cta.url)}" style="display:inline-block;background:#1B6B4F;color:#FFFFFF;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:10px;font-size:15px;">${escapeHtml(options.cta.label)}</a></p>`
    : ''
}
${options.afterCtaHtml ?? ''}
</td></tr>
<tr><td style="padding:18px 28px;background:#F9F7F1;border-top:1px solid #EAE5D5;font-size:12px;line-height:1.6;color:#55665E;">
${options.footer.note ? `<p style="margin:0 0 6px 0;">${escapeHtml(options.footer.note)}</p>` : ''}
${footerLinks ? `<p style="margin:0;">${footerLinks}</p>` : ''}
${legal ? `<p style="margin:0;">${legal}</p>` : ''}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

function unsubscribeHeaders(stopUrl?: string): Record<string, string> | undefined {
  if (!stopUrl) return undefined;
  return {
    'List-Unsubscribe': `<${stopUrl}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

export function minutesLeft(minutes: number): string {
  if (minutes < 1) return 'less than a minute';
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

function codeBlock(code: string): string {
  // The gap is not a space, so a copied code is only its digits.
  const digits = `${escapeHtml(code.slice(0, 3))}<span style="padding-left:14px;">${escapeHtml(code.slice(3))}</span>`;
  return `<p style="margin:0 0 18px 0;padding:16px 20px;background:#F4F1E8;border-radius:10px;text-align:center;font-size:30px;letter-spacing:6px;font-weight:700;color:#0B1F17;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">${digits}</p>`;
}

export function renderSignInEmail(input: {
  code: string;
  magicUrl: string;
  expiresMinutes: number;
  companyName: string;
  postalAddress: string;
}): RenderedEmail {
  const subject = `Your Everkeep sign-in code: ${input.code}`;
  const expires = `Expires in ${minutesLeft(input.expiresMinutes)}`;
  const how = 'Enter this code in Everkeep, or use the link below.';
  const once = 'The code and the link work once.';
  const ignore = 'If you did not ask to sign in, ignore this email.';

  const html = wrapHtml({
    title: subject,
    preview: `${expires}. ${ignore}`,
    bannerTone: 'live',
    headline: 'Sign in to Everkeep',
    subline: `${expires}.`,
    bodyHtml: `<p style="margin:0 0 16px 0;">${how}</p>
${codeBlock(input.code)}`,
    cta: { label: 'Sign in', url: input.magicUrl },
    afterCtaHtml: `<p style="margin:20px 0 0 0;color:#55665E;font-size:14px;">${once} ${ignore}</p>`,
    footer: { companyName: input.companyName, postalAddress: input.postalAddress },
  });

  const legal = [input.companyName, input.postalAddress].filter(Boolean).join(', ');
  const text = [
    'EVERKEEP',
    '',
    `Your sign-in code: ${input.code}`,
    '',
    how,
    `Sign in: ${input.magicUrl}`,
    '',
    `${expires}. ${once}`,
    ignore,
    ...(legal ? ['', legal] : []),
  ].join('\n');

  return { subject, html, text };
}

/** Proves an email typed while linking Ring. No link: the code belongs to that open page. */
export function renderLinkCodeEmail(input: {
  code: string;
  expiresMinutes: number;
  companyName: string;
  postalAddress: string;
}): RenderedEmail {
  const subject = `Your Everkeep code: ${input.code}`;
  const expires = `Expires in ${minutesLeft(input.expiresMinutes)} and works once`;
  const how = 'Enter this code on the Everkeep page you have open.';
  const warning =
    'Entering it links a Ring account to Everkeep under this email address. If you did not ask for it, ignore this email and do not share the code.';
  const html = wrapHtml({
    title: subject,
    preview: `${expires}. ${how}`,
    bannerTone: 'live',
    headline: 'Finish linking Ring',
    subline: `${expires}.`,
    bodyHtml: `<p style="margin:0 0 16px 0;">${how}</p>
${codeBlock(input.code)}
<p style="margin:0;color:#55665E;font-size:14px;">${warning}</p>`,
    footer: { companyName: input.companyName, postalAddress: input.postalAddress },
  });
  const legal = [input.companyName, input.postalAddress].filter(Boolean).join(', ');
  const text = [
    'EVERKEEP',
    '',
    `Your code to finish linking Ring: ${input.code}`,
    '',
    `${how} ${expires}.`,
    warning,
    ...(legal ? ['', legal] : []),
  ].join('\n');
  return { subject, html, text };
}

export function renderSavingStoppedEmail(input: {
  reason: 'drive_disconnected' | 'storage_full';
  openUrl: string;
  emailsUrl: string;
  stopUrl: string;
  companyName: string;
  postalAddress: string;
  pc: boolean;
}): RenderedEmail {
  const isFull = input.reason === 'storage_full';
  const subject = isFull
    ? 'Everkeep: Google Drive is full, saving has paused'
    : 'Everkeep: Reconnect Google Drive to keep saving clips';
  const headline = isFull ? 'Google Drive is full' : 'Google Drive was disconnected';
  const subline = 'New Ring clips cannot be saved to Google Drive until this is fixed.';
  const steps = isFull
    ? [
        'Free up space in your Google Drive or expand your Google storage.',
        'Open Everkeep to check waiting clips. Clips still available in Ring will catch up automatically.',
      ]
    : [
        'Open Everkeep and select Connect Google Drive.',
        'Approve access to the Everkeep folder so waiting clips can resume saving.',
      ];
  const savedNote = input.pc
    ? 'Clips already saved in your Google Drive or computer stay safe.'
    : 'Clips already saved in your Google Drive stay safe.';

  const stepsHtml = `<ol style="margin:0 0 16px 0;padding-left:20px;">${steps
    .map((s) => `<li style="margin:6px 0;">${escapeHtml(s)}</li>`)
    .join('')}</ol>`;
  const cta = { label: isFull ? 'Open Everkeep' : 'Reconnect Google Drive', url: input.openUrl };
  const bodyHtml = `${stepsHtml}<p style="margin:0;color:#55665E;">${escapeHtml(savedNote)}</p>`;

  const html = wrapHtml({
    title: subject,
    preview: subline,
    bannerTone: 'warn',
    headline,
    subline,
    bodyHtml,
    cta,
    footer: {
      emailsUrl: input.emailsUrl,
      stopUrl: input.stopUrl,
      stopLabel: 'Stop saving alerts',
      companyName: input.companyName,
      postalAddress: input.postalAddress,
    },
  });

  const legal = [input.companyName, input.postalAddress].filter(Boolean).join(', ');
  const text = [
    'EVERKEEP',
    '',
    headline,
    subline,
    '',
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    savedNote,
    '',
    `${cta.label}: ${cta.url}`,
    '',
    `Change emails: ${input.emailsUrl}`,
    `Stop saving alerts: ${input.stopUrl}`,
    ...(legal ? [legal] : []),
  ].join('\n');

  return { subject, html, text, headers: unsubscribeHeaders(input.stopUrl) };
}

/** Ring no longer accepts our access. Only the Ring app can fix it, so there is no button. */
export function renderRingLinkEndedEmail(input: {
  emailsUrl: string;
  stopUrl: string;
  companyName: string;
  postalAddress: string;
  pc: boolean;
}): RenderedEmail {
  const subject = 'Everkeep: Ring is signed out, saving has stopped';
  const headline = 'Ring is signed out';
  const subline = 'New clips are not saved until you link Ring again.';
  const fix = 'Open Everkeep from the Ring app to link it again.';
  // Removing one of several Ring links keeps the account. See `deleteUnlinkedUser` in the store.
  const warning =
    'Do not remove Everkeep in the Ring app. If this is your last linked Ring account, removal deletes your Everkeep account.';
  const savedNote = input.pc
    ? 'Clips already saved stay in your Google Drive and on your computer.'
    : 'Clips already saved stay in your Google Drive.';

  const html = wrapHtml({
    title: subject,
    preview: subline,
    bannerTone: 'warn',
    headline,
    subline,
    bodyHtml: `<p style="margin:0 0 16px 0;">${fix}</p>
<p style="margin:0 0 16px 0;padding:12px 16px;background:#FDF2EC;border-left:4px solid #C86A35;border-radius:8px;">${warning}</p>
<p style="margin:0;color:#55665E;">${escapeHtml(savedNote)}</p>`,
    footer: {
      emailsUrl: input.emailsUrl,
      stopUrl: input.stopUrl,
      stopLabel: 'Stop saving alerts',
      companyName: input.companyName,
      postalAddress: input.postalAddress,
    },
  });

  const legal = [input.companyName, input.postalAddress].filter(Boolean).join(', ');
  const text = [
    'EVERKEEP',
    '',
    headline,
    subline,
    '',
    fix,
    warning,
    '',
    savedNote,
    '',
    `Change emails: ${input.emailsUrl}`,
    `Stop saving alerts: ${input.stopUrl}`,
    ...(legal ? [legal] : []),
  ].join('\n');

  return { subject, html, text, headers: unsubscribeHeaders(input.stopUrl) };
}

/** Sent once per account, for the first clip in Google Drive. Says what happened, sells nothing. */
export function renderFirstClipSavedEmail(input: {
  camera: string;
  /** Such as "Dec 1, 2026, 9:12 AM". */
  timeText: string;
  openUrl: string;
  emailsUrl: string;
  /** Stops every email: this one never comes again. */
  stopUrl: string;
  companyName: string;
  postalAddress: string;
}): RenderedEmail {
  const subject = 'Your first clip is saved';
  const clip = `${input.camera}, ${input.timeText}`;
  const where = 'It is in the Everkeep folder in your Google Drive.';
  const next = 'Everkeep automatically saves eligible clips from cameras in your plan.';
  const once = 'You get this email once.';

  const html = wrapHtml({
    title: subject,
    preview: `${clip}. ${where}`,
    bannerTone: 'live',
    headline: subject,
    subline: where,
    bodyHtml: `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 18px 0;background:#F9F7F1;border-radius:10px;"><tr>
<td width="28" valign="top" style="padding:16px 0 16px 16px;"><div aria-hidden="true" style="width:28px;height:28px;border-radius:14px;background:#1B6B4F;color:#FFFFFF;font-size:16px;line-height:28px;font-weight:700;text-align:center;">&#10003;</div></td>
<td style="padding:14px 16px 14px 12px;line-height:1.4;"><strong style="font-size:16px;">${escapeHtml(input.camera)}</strong><br><span style="color:#55665E;">${escapeHtml(input.timeText)}</span></td>
</tr></table>
<p style="margin:0;">${next}</p>`,
    cta: { label: 'See it in Everkeep', url: input.openUrl },
    footer: {
      note: once,
      emailsUrl: input.emailsUrl,
      stopUrl: input.stopUrl,
      stopLabel: 'Stop all emails',
      companyName: input.companyName,
      postalAddress: input.postalAddress,
    },
  });

  const legal = [input.companyName, input.postalAddress].filter(Boolean).join(', ');
  const text = [
    'EVERKEEP',
    '',
    subject,
    clip,
    '',
    where,
    next,
    '',
    `See it in Everkeep: ${input.openUrl}`,
    '',
    once,
    `Change emails: ${input.emailsUrl}`,
    `Stop all emails: ${input.stopUrl}`,
    ...(legal ? [legal] : []),
  ].join('\n');

  return { subject, html, text, headers: unsubscribeHeaders(input.stopUrl) };
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export function renderOfflineGapEmail(input: {
  cameras: string[];
  sinceText: string;
  /** For cameras that did not drop together: the time of each one. */
  sinceEach?: string[];
  /** Offline since before an earlier email that named them. */
  stillOffline?: string[];
  activeOthers: string[];
  openUrl: string;
  emailsUrl: string;
  stopUrl: string;
  companyName: string;
  postalAddress: string;
  pc: boolean;
}): RenderedEmail {
  const still = input.stillOffline ?? [];
  const count = input.cameras.length + still.length;
  const several = count > 1;
  const title = several
    ? `${count} cameras are offline`
    : `${input.cameras[0] ?? 'Camera'} is offline`;
  const { sinceEach } = input;
  const newlyOffline = sinceEach
    ? `${sinceEach.map((time, index) => `${input.cameras[index]} since ${time}`).join('; ')}.`
    : several
      ? `${joinList(input.cameras)}, since ${input.sinceText}.`
      : `Since ${input.sinceText}.`;
  const since =
    still.length > 0
      ? `${newlyOffline} ${joinList(still)} ${still.length === 1 ? 'is' : 'are'} still offline.`
      : newlyOffline;
  const effect = `New clips can't be saved until ${several ? 'they reconnect' : 'it reconnects'}.`;
  const steps = several
    ? [
        sinceEach || still.length > 0 ? 'Check your Wi-Fi.' : 'Check your Wi-Fi. They dropped together.',
        'Check their power.',
        'Open the Ring app, then Device Health.',
      ]
    : ['Check its power or battery.', 'Check your Wi-Fi.', 'Open the Ring app, then Device Health.'];
  const others =
    input.activeOthers.length > 0
      ? `${joinList(input.activeOthers)} ${input.activeOthers.length === 1 ? 'is' : 'are'} still saving.`
      : '';
  const safeLine = input.pc
    ? 'Clips already saved are safe in your Drive and computer.'
    : 'Clips already saved are safe in your Drive.';

  const stepsHtml = `<ol style="margin:14px 0 16px 0;padding-left:20px;">${steps
    .map((s) => `<li style="margin:6px 0;">${escapeHtml(s)}</li>`)
    .join('')}</ol>`;
  const showList = Boolean(sinceEach) || still.length > 0;
  const rows = [
    ...input.cameras.map((camera, index) => ({
      name: camera,
      detail: `Since ${sinceEach?.[index] ?? input.sinceText}`,
    })),
    ...still.map((camera) => ({ name: camera, detail: 'Still offline' })),
  ];
  const listHtml = showList
    ? `<ul style="margin:0 0 14px 0;padding:0;list-style:none;">${rows
        .map(
          (row) =>
            `<li style="padding:8px 0;border-bottom:1px solid #EAE5D5;"><strong>${escapeHtml(row.name)}</strong><br><span style="color:#55665E;">${escapeHtml(row.detail)}</span></li>`,
        )
        .join('')}</ul>`
    : `<p style="margin:0 0 8px 0;">${escapeHtml(effect)}</p>`;
  const bodyHtml = `${listHtml}
${stepsHtml}
${others ? `<p style="margin:0 0 6px 0;">${escapeHtml(others)}</p>` : ''}
<p style="margin:0;color:#55665E;">${escapeHtml(safeLine)}</p>`;

  const html = wrapHtml({
    title,
    preview: `${since} ${effect}`,
    bannerTone: 'quiet',
    headline: title,
    subline: showList ? effect : since,
    bodyHtml,
    cta: { label: 'Open Everkeep', url: input.openUrl },
    footer: {
      emailsUrl: input.emailsUrl,
      stopUrl: input.stopUrl,
      stopLabel: 'Stop offline alerts',
      companyName: input.companyName,
      postalAddress: input.postalAddress,
    },
  });

  const legal = [input.companyName, input.postalAddress].filter(Boolean).join(', ');
  const text = [
    'EVERKEEP',
    '',
    title,
    `${since} ${effect}`,
    '',
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    ...(others ? [others] : []),
    safeLine,
    '',
    `Open Everkeep: ${input.openUrl}`,
    '',
    `Change emails: ${input.emailsUrl}`,
    `Stop offline alerts: ${input.stopUrl}`,
    ...(legal ? [legal] : []),
  ].join('\n');

  return { subject: title, html, text, headers: unsubscribeHeaders(input.stopUrl) };
}

export function renderBackOnlineEmail(input: {
  cameras: { camera: string; times: string; duration: string }[];
  openUrl: string;
  emailsUrl: string;
  stopUrl: string;
  companyName: string;
  postalAddress: string;
}): RenderedEmail {
  const several = input.cameras.length > 1;
  const title = several
    ? `${input.cameras.length} cameras are back online`
    : `${input.cameras[0]?.camera ?? 'Camera'} is back online`;
  const subline = 'New clips are being saved again.';
  const missed = "Anything that happened in that time wasn't recorded.";

  // The headline already names a single camera.
  const offline = (c: { times: string; duration: string }) => `Offline ${c.times} (${c.duration})`;
  const listHtml = several
    ? `<ul style="margin:0 0 14px 0;padding:0;list-style:none;">${input.cameras
        .map(
          (c) =>
            `<li style="padding:8px 0;border-bottom:1px solid #EAE5D5;"><strong>${escapeHtml(c.camera)}</strong><br><span style="color:#55665E;">${escapeHtml(offline(c))}</span></li>`,
        )
        .join('')}</ul>`
    : input.cameras.map((c) => `<p style="margin:0 0 8px 0;">${escapeHtml(offline(c))}</p>`).join('');

  const bodyHtml = `${listHtml}
<p style="margin:0;color:#55665E;">${escapeHtml(missed)}</p>`;

  const html = wrapHtml({
    title,
    preview: `${subline} ${missed}`,
    bannerTone: 'live',
    headline: title,
    subline,
    bodyHtml,
    cta: { label: 'Open Everkeep', url: input.openUrl },
    footer: {
      emailsUrl: input.emailsUrl,
      stopUrl: input.stopUrl,
      stopLabel: 'Stop offline alerts',
      companyName: input.companyName,
      postalAddress: input.postalAddress,
    },
  });

  const legal = [input.companyName, input.postalAddress].filter(Boolean).join(', ');
  const text = [
    'EVERKEEP',
    '',
    title,
    subline,
    '',
    ...input.cameras.map((c) => `${c.camera} offline, ${c.times} (${c.duration})`),
    missed,
    '',
    `Open Everkeep: ${input.openUrl}`,
    '',
    `Change emails: ${input.emailsUrl}`,
    `Stop offline alerts: ${input.stopUrl}`,
    ...(legal ? [legal] : []),
  ].join('\n');

  return { subject: title, html, text, headers: unsubscribeHeaders(input.stopUrl) };
}

const NOT_SAVING_WHY = {
  not_in_plan: 'not in your plan',
  encrypted: 'video encryption is on',
};

/** One plain sentence. No price and no offer: this email reports, it does not sell. */
function notSavingLine(
  cameras: { camera: string; why: keyof typeof NOT_SAVING_WHY }[],
  nothingSaves: string | undefined,
  unconfirmed: string[],
): string {
  if (nothingSaves) return `No camera is being saved now: ${nothingSaves}.`;
  const names = (list: string[]) => new Intl.ListFormat('en-US').format(list);
  return [
    cameras.length > 0
      ? `Not being saved now: ${names(cameras.map(({ camera, why }) => `${camera} (${NOT_SAVING_WHY[why]})`))}.`
      : '',
    unconfirmed.length > 0
      ? `Ring did not answer, so your plan is not confirmed for ${names(unconfirmed)}.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function renderMonthlyDigestEmail(input: {
  monthLabel: string;
  monthCount: number;
  totalSaved: number;
  past180Days: number;
  first180Date?: string;
  activeCameras: number;
  failedCount: number;
  failedNote?: string;
  cameraCounts: { camera: string; clips: number }[];
  notes: string[];
  /** Cameras that Everkeep does not save now, so that nobody counts on them. */
  notSaving: { camera: string; why: 'not_in_plan' | 'encrypted' }[];
  /** Why no camera at all is saved now, such as "Google Drive is not connected". */
  nothingSaves?: string;
  /** Cameras that may be in the plan by now: Ring did not answer. Never called "not in your plan". */
  unconfirmed?: string[];
  camerasUrl: string;
  openUrl: string;
  failedUrl: string;
  emailsUrl: string;
  stopUrl: string;
  companyName: string;
  postalAddress: string;
  pc: boolean;
}): RenderedEmail {
  const number = (n: number) => n.toLocaleString('en-US');
  const subject = `${input.monthCount === 0 ? 'No' : number(input.monthCount)} ${input.monthCount === 1 ? 'clip' : 'clips'} saved in ${input.monthLabel}`;

  // Each fact is said once: here, in the numbers, or in the notes.
  const subline =
    input.past180Days > 0
      ? `${number(input.past180Days)} ${input.past180Days === 1 ? 'clip' : 'clips'} kept past 180 days.`
      : input.monthCount > 0
        ? input.pc
          ? 'Safe in your Google Drive or computer.'
          : 'Safe in your Google Drive.'
        : '';
  const failed =
    input.failedCount > 0
      ? `${number(input.failedCount)} ${input.failedCount === 1 ? "clip wasn't" : "clips weren't"} saved.`
      : '';

  // In the first month the total is the number in the headline.
  const hasTotal = input.totalSaved > input.monthCount;
  const stats: [string, string][] = [];
  if (hasTotal) stats.push([number(input.totalSaved), 'saved so far']);
  if (input.activeCameras > 0) {
    stats.push([
      number(input.activeCameras),
      input.activeCameras === 1 ? 'camera in your plan' : 'cameras in your plan',
    ]);
  }
  // The plain line says which cameras are not saved. A big "0 not saved" would deny it.
  const notSaving = notSavingLine(input.notSaving, input.nothingSaves, input.unconfirmed ?? []);
  if (!failed && !notSaving) stats.push(['0', 'not saved']);
  if (stats.length === 1 && !hasTotal) stats.length = 0;

  const notes = [...input.notes];
  if (input.past180Days === 0 && input.first180Date) {
    notes.unshift(`Your first clips turn 180 days old on ${input.first180Date}. You keep them.`);
  }

  const preview = [
    subline,
    failed,
    hasTotal ? `${number(input.totalSaved)} saved so far.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const statsHtml =
    stats.length > 0
      ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 18px 0;background:#F9F7F1;border-radius:10px;">
<tr>${stats
          .map(
            ([num, label]) =>
              `<td valign="top" style="padding:14px 6px;text-align:center;line-height:1.35;width:${Math.floor(100 / stats.length)}%;"><div style="font-size:20px;font-weight:700;color:#0B1F17;white-space:nowrap;">${num}</div><div style="font-size:12px;color:#55665E;margin-top:2px;">${label}</div></td>`,
          )
          .join('')}</tr></table>`
      : '';

  const failedHtml = failed
    ? `<div style="margin:0 0 18px 0;padding:12px 16px;background:#FDF2EC;border-left:4px solid #C86A35;border-radius:8px;"><strong>${failed}</strong>${input.failedNote ? ` ${escapeHtml(input.failedNote)}` : ''} <a href="${escapeHtml(input.failedUrl)}" style="color:#8F3F16;">See which</a></div>`
    : '';

  // With one camera, its count is the number in the headline.
  const cameraCounts =
    input.cameraCounts.length > 1 || input.activeCameras > 1 ? input.cameraCounts : [];
  const maxClips = Math.max(1, ...cameraCounts.map((c) => c.clips));
  const camerasHtml =
    cameraCounts.length > 0
      ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 16px 0;">${cameraCounts
          .map((c) => {
            const pct = Math.max(2, Math.round((c.clips / maxClips) * 100));
            return `<tr><td style="padding:6px 0;font-size:14px;"><strong>${escapeHtml(c.camera)}</strong><div style="height:6px;background:#EAE5D5;border-radius:4px;margin-top:4px;"><div style="height:6px;width:${pct}%;background:#1B6B4F;border-radius:4px;"></div></div></td><td style="padding:6px 0 6px 12px;text-align:right;vertical-align:top;font-size:14px;color:#55665E;white-space:nowrap;">${number(c.clips)}</td></tr>`;
          })
          .join('')}</table>`
      : '';

  const notesHtml = notes
    .map((n) => `<p style="margin:6px 0;color:#55665E;font-size:14px;">${escapeHtml(n)}</p>`)
    .join('');

  const notSavingHtml = notSaving
    ? `<p style="margin:14px 0 6px 0;font-size:14px;">${escapeHtml(notSaving)} <a href="${escapeHtml(input.camerasUrl)}" style="color:#1B6B4F;">See your cameras</a></p>`
    : '';

  const html = wrapHtml({
    title: subject,
    preview,
    // Ember only when something was missed and nothing was saved.
    bannerTone: input.monthCount > 0 ? 'live' : failed ? 'warn' : 'quiet',
    headline: subject,
    subline,
    bodyHtml: `${statsHtml}${failedHtml}${camerasHtml}${notSavingHtml}${notesHtml}`,
    cta: { label: 'Open Everkeep', url: input.openUrl },
    footer: {
      emailsUrl: input.emailsUrl,
      stopUrl: input.stopUrl,
      stopLabel: 'Stop monthly emails',
      companyName: input.companyName,
      postalAddress: input.postalAddress,
    },
  });

  const legal = [input.companyName, input.postalAddress].filter(Boolean).join(', ');
  const text = [
    'EVERKEEP',
    '',
    subject,
    ...(subline ? [subline] : []),
    ...(stats.length > 0 ? ['', ...stats.map(([num, label]) => `${num} ${label}`)] : []),
    ...(failed
      ? [
          '',
          `${failed}${input.failedNote ? ` ${input.failedNote}` : ''}`,
          `See which: ${input.failedUrl}`,
        ]
      : []),
    ...(cameraCounts.length > 0
      ? ['', ...cameraCounts.map((c) => `${c.camera}: ${number(c.clips)}`)]
      : []),
    ...(notSaving ? ['', notSaving, `See your cameras: ${input.camerasUrl}`] : []),
    ...(notes.length > 0 ? ['', ...notes] : []),
    '',
    `Open Everkeep: ${input.openUrl}`,
    '',
    `Change emails: ${input.emailsUrl}`,
    `Stop monthly emails: ${input.stopUrl}`,
    ...(legal ? [legal] : []),
  ].join('\n');

  return { subject, html, text, headers: unsubscribeHeaders(input.stopUrl) };
}
