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
  const footerLinks = [
    options.footer.emailsUrl
      ? `<a href="${escapeHtml(options.footer.emailsUrl)}" style="color:#1B6B4F;text-decoration:underline;">Change emails</a>`
      : '',
    options.footer.stopUrl
      ? `<a href="${escapeHtml(options.footer.stopUrl)}" style="color:#1B6B4F;text-decoration:underline;">${escapeHtml(options.footer.stopLabel ?? 'Stop these emails')}</a>`
      : '',
  ]
    .filter(Boolean)
    .join(' &middot; ');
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
</td></tr>
<tr><td style="padding:18px 28px;background:#F9F7F1;border-top:1px solid #EAE5D5;font-size:12px;line-height:1.6;color:#55665E;">
${options.footer.note ? `<p style="margin:0 0 6px 0;">${escapeHtml(options.footer.note)}</p>` : ''}
${footerLinks ? `<p style="margin:0 0 6px 0;">${footerLinks}</p>` : ''}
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
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  return `<p style="margin:0 0 18px 0;padding:16px 20px;background:#F4F1E8;border-radius:10px;text-align:center;font-size:30px;letter-spacing:6px;font-weight:700;color:#0B1F17;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">${escapeHtml(spaced)}</p>`;
}

export function renderSignInEmail(input: {
  code: string;
  magicUrl: string;
  expiresMinutes: number;
  companyName: string;
  postalAddress: string;
}): RenderedEmail {
  const subject = `Your Everkeep sign-in code: ${input.code}`;
  const bodyHtml = `<p style="margin:0 0 16px 0;">Enter this 6-digit code in Everkeep, or tap the button below to sign in right away.</p>
${codeBlock(input.code)}
<p style="margin:0;color:#55665E;font-size:14px;">This code and link expire in ${input.expiresMinutes} minutes and can only be used once. If you did not ask to sign in, you can safely ignore this email.</p>`;

  const html = wrapHtml({
    title: subject,
    preview: `Your Everkeep code is ${input.code}. Expires in ${input.expiresMinutes} minutes.`,
    bannerTone: 'live',
    headline: 'Sign in to Everkeep',
    subline: `Expires in ${input.expiresMinutes} minutes.`,
    bodyHtml,
    cta: { label: 'Sign in to Everkeep', url: input.magicUrl },
    footer: { companyName: input.companyName, postalAddress: input.postalAddress },
  });

  const legal = [input.companyName, input.postalAddress].filter(Boolean).join(', ');
  const text = [
    'EVERKEEP',
    '',
    `Your sign-in code: ${input.code}`,
    '',
    `Or open this one-time link: ${input.magicUrl}`,
    '',
    `Expires in ${input.expiresMinutes} minutes and works once.`,
    'If you did not request this, you can safely ignore this email.',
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
  const expires = `Expires in ${minutesLeft(input.expiresMinutes)}`;
  const warning =
    'Entering it links a Ring account to Everkeep under this email address. If you did not ask for it, ignore this email and do not share the code.';
  const html = wrapHtml({
    title: subject,
    preview: `Your Everkeep code is ${input.code}. ${expires}.`,
    bannerTone: 'live',
    headline: 'Finish linking Ring',
    subline: `${expires}.`,
    bodyHtml: `<p style="margin:0 0 16px 0;">Enter this 6-digit code on the Everkeep page you have open.</p>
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
    `Enter it on the Everkeep page you have open. ${expires} and works once.`,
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

  const stepsHtml = `<ol style="margin:12px 0 16px 0;padding-left:20px;">${steps
    .map((s) => `<li style="margin:6px 0;">${escapeHtml(s)}</li>`)
    .join('')}</ol>`;
  const bodyHtml = `<p style="margin:0 0 8px 0;"><strong>What to do next:</strong></p>${stepsHtml}<p style="margin:0;color:#55665E;">${escapeHtml(savedNote)}</p>`;

  const html = wrapHtml({
    title: subject,
    preview: subline,
    bannerTone: 'warn',
    headline,
    subline,
    bodyHtml,
    cta: { label: isFull ? 'Open Everkeep' : 'Reconnect Google Drive', url: input.openUrl },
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
    `Open Everkeep: ${input.openUrl}`,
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
  const steps = [
    'Open Everkeep from the Ring app to link it again.',
    'Do not remove Everkeep in Ring. That deletes your Everkeep account.',
  ];
  const savedNote = input.pc
    ? 'Clips already saved stay in your Google Drive and on your computer.'
    : 'Clips already saved stay in your Google Drive.';

  const html = wrapHtml({
    title: subject,
    preview: subline,
    bannerTone: 'warn',
    headline,
    subline,
    bodyHtml: `<ol style="margin:0 0 16px 0;padding-left:20px;">${steps
      .map((s) => `<li style="margin:6px 0;">${escapeHtml(s)}</li>`)
      .join('')}</ol>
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
    ...steps.map((s, i) => `${i + 1}. ${s}`),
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
  const subline = `${input.camera}, ${input.timeText}`;
  const where = 'It is in the Everkeep folder in your Google Drive.';
  const next = 'New clips from the cameras in your plan now save themselves.';
  const once = 'You get this email once.';

  const html = wrapHtml({
    title: subject,
    preview: `${subline}. ${where}`,
    bannerTone: 'live',
    headline: subject,
    subline,
    bodyHtml: `<p style="margin:0 0 8px 0;">${where}</p>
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
    subline,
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
  const subline = several
    ? 'New clips are being saved again.'
    : `It was offline for ${input.cameras[0]?.duration ?? ''}.`;

  const rowsHtml = input.cameras
    .map(
      (c) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #EAE5D5;"><strong>${escapeHtml(c.camera)}</strong></td><td style="padding:8px 0;border-bottom:1px solid #EAE5D5;text-align:right;color:#55665E;">${escapeHtml(c.times)} (${escapeHtml(c.duration)})</td></tr>`,
    )
    .join('');

  const bodyHtml = `<p style="margin:0 0 14px 0;">New clips are being saved again.</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 14px 0;">${rowsHtml}</table>
<p style="margin:0;color:#55665E;">Anything that happened in that time wasn&#39;t recorded.</p>`;

  const html = wrapHtml({
    title,
    preview: `${title}. New clips are being saved again.`,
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
    'New clips are being saved again.',
    '',
    ...input.cameras.map((c) => `${c.camera} offline, ${c.times} (${c.duration})`),
    "Anything that happened in that time wasn't recorded.",
    '',
    `Open Everkeep: ${input.openUrl}`,
    '',
    `Change emails: ${input.emailsUrl}`,
    `Stop offline alerts: ${input.stopUrl}`,
    ...(legal ? [legal] : []),
  ].join('\n');

  return { subject: title, html, text, headers: unsubscribeHeaders(input.stopUrl) };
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
  openUrl: string;
  failedUrl: string;
  emailsUrl: string;
  stopUrl: string;
  companyName: string;
  postalAddress: string;
  pc: boolean;
}): RenderedEmail {
  const countFmt = input.monthCount.toLocaleString('en-US');
  const countLabel = `${input.monthCount === 1 ? 'clip' : 'clips'} saved in ${input.monthLabel}`;
  const subject = `${countFmt} ${countLabel}`;

  const stats: [string, string][] =
    input.past180Days > 0
      ? [
          [input.totalSaved.toLocaleString('en-US'), 'saved so far'],
          [input.past180Days.toLocaleString('en-US'), 'past 180 days'],
          [input.failedCount.toLocaleString('en-US'), 'not saved'],
        ]
      : [
          [input.totalSaved.toLocaleString('en-US'), 'saved so far'],
          [input.activeCameras.toLocaleString('en-US'), input.activeCameras === 1 ? 'camera saving' : 'cameras saving'],
          [input.failedCount.toLocaleString('en-US'), 'not saved'],
        ];

  const allNotes = [...input.notes];
  if (input.past180Days === 0 && input.first180Date) {
    allNotes.push(
      input.pc
        ? `Your first clips turn 180 days old on ${input.first180Date}. They stay in your Drive and computer.`
        : `Your first clips turn 180 days old on ${input.first180Date}. They stay in your Drive.`,
    );
  }

  const preview =
    input.past180Days > 0
      ? `${input.totalSaved.toLocaleString('en-US')} saved so far. ${input.past180Days.toLocaleString('en-US')} are past 180 days.`
      : `${input.totalSaved.toLocaleString('en-US')} saved so far across ${input.activeCameras} cameras.`;

  const statsHtml = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 18px 0;background:#F9F7F1;border-radius:10px;">
<tr>${stats
    .map(
      ([num, label]) =>
        `<td style="padding:14px 10px;text-align:center;width:${Math.floor(100 / stats.length)}%;"><div style="font-size:20px;font-weight:700;color:#0B1F17;">${escapeHtml(num)}</div><div style="font-size:12px;color:#55665E;margin-top:2px;">${escapeHtml(label)}</div></td>`,
    )
    .join('')}</tr></table>`;

  const failedHtml =
    input.failedCount > 0
      ? `<div style="margin:0 0 18px 0;padding:12px 16px;background:#FDF2EC;border-left:4px solid #C86A35;border-radius:8px;"><strong>${input.failedCount.toLocaleString('en-US')} ${input.failedCount === 1 ? "clip wasn't" : "clips weren't"} saved.</strong>${input.failedNote ? ` ${escapeHtml(input.failedNote)}` : ''} <a href="${escapeHtml(input.failedUrl)}" style="color:#8F3F16;">See which</a></div>`
      : '';

  const maxClips = Math.max(1, ...input.cameraCounts.map((c) => c.clips));
  const camerasHtml =
    input.cameraCounts.length > 0
      ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 16px 0;">${input.cameraCounts
          .map((c) => {
            const pct = Math.max(2, Math.round((c.clips / maxClips) * 100));
            return `<tr><td style="padding:6px 0;font-size:14px;"><strong>${escapeHtml(c.camera)}</strong><div style="height:6px;background:#EAE5D5;border-radius:4px;margin-top:4px;"><div style="height:6px;width:${pct}%;background:#1B6B4F;border-radius:4px;"></div></div></td><td style="padding:6px 0 6px 12px;text-align:right;vertical-align:top;font-size:14px;color:#55665E;white-space:nowrap;">${c.clips.toLocaleString('en-US')}</td></tr>`;
          })
          .join('')}</table>`
      : '';

  const notesHtml = allNotes
    .map((n) => `<p style="margin:6px 0;color:#55665E;font-size:14px;">${escapeHtml(n)}</p>`)
    .join('');

  const html = wrapHtml({
    title: subject,
    preview,
    bannerTone: 'live',
    headline: `${countFmt} ${countLabel}`,
    subline: preview,
    bodyHtml: `${statsHtml}${failedHtml}${camerasHtml}${notesHtml}`,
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
    `${countFmt} ${countLabel}`,
    '',
    ...stats.map(([num, label]) => `${num} ${label}`),
    ...(input.failedCount > 0
      ? [
          '',
          `${input.failedCount.toLocaleString('en-US')} ${input.failedCount === 1 ? "clip wasn't" : "clips weren't"} saved.${input.failedNote ? ` ${input.failedNote}` : ''}`,
          `See which: ${input.failedUrl}`,
        ]
      : []),
    ...(input.cameraCounts.length > 0
      ? ['', ...input.cameraCounts.map((c) => `${c.camera}: ${c.clips.toLocaleString('en-US')}`)]
      : []),
    ...(allNotes.length > 0 ? ['', ...allNotes] : []),
    '',
    `Open Everkeep: ${input.openUrl}`,
    '',
    `Change emails: ${input.emailsUrl}`,
    `Stop monthly emails: ${input.stopUrl}`,
    ...(legal ? [legal] : []),
  ].join('\n');

  return { subject, html, text, headers: unsubscribeHeaders(input.stopUrl) };
}
