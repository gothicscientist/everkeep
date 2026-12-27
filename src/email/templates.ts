/**
 * Safe HTML + plain-text email templates matching Pine v4 Aurora (Design Board 004 & 005).
 *
 * Every interpolated value is HTML-escaped. When `pc` is false (DEC-005 Drive-only
 * default), zero copy mentions PC, NAS, or a companion program.
 */
import type { PcProblem } from '../companion/status.js';
import { escapeHtml } from '../html.js';
import { GOOGLE_STORAGE } from '../ui/nextStep.js';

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
  const glow = options.bannerTone === 'warn' ? '#7A3A1C' : '#215A47';
  const accentBar =
    options.bannerTone === 'live'
      ? '#34A877'
      : options.bannerTone === 'warn'
        ? '#C86A35'
        : '#748E82';
  // 44 px tall, so a finger hits the right one.
  const footerLink = (url: string, label: string) =>
    `<a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 12px 12px 0;font-size:13px;line-height:20px;color:#1B6B4F;text-decoration:underline;">${escapeHtml(label)}</a>`;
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
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F4F1E8;padding:16px 8px;">
<tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;table-layout:fixed;background:#FFFFFF;border-radius:16px;overflow:hidden;">
<tr><td style="background:${bannerBg};background-image:radial-gradient(ellipse at top right,${glow},transparent 75%);padding:24px 20px;border-bottom:4px solid ${accentBar};overflow-wrap:anywhere;word-break:break-word;">
<p style="margin:0 0 20px;font-size:16px;color:#BFEED3;font-weight:700;">Everkeep</p>
<h1 style="margin:0;font-size:24px;line-height:1.2;letter-spacing:-0.5px;text-wrap:balance;color:#F7F5EE;font-weight:700;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(options.headline)}</h1>
${options.subline ? `<p style="margin:8px 0 0 0;font-size:15px;line-height:1.45;color:#D6E5DC;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(options.subline)}</p>` : ''}
</td></tr>
<tr><td style="padding:20px;font-size:15px;line-height:1.55;color:#14211B;overflow-wrap:anywhere;word-break:break-word;">
${options.bodyHtml}
${
  options.cta
    ? `<p style="margin:24px 0 0 0;"><a href="${escapeHtml(options.cta.url)}" style="display:block;text-align:center;line-height:24px;background:#146445;color:#FFFFFF;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:10px;font-size:15px;">${escapeHtml(options.cta.label)}</a></p>`
    : ''
}
${options.afterCtaHtml ?? ''}
</td></tr>
<tr><td style="padding:8px 20px 16px;background:#FAF9F4;font-size:12px;line-height:1.5;color:#506059;overflow-wrap:anywhere;word-break:break-word;">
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

/** For emails that say one thing, above one button. */
function oneLine(words: string): string {
  return `<p style="margin:0;font-size:17px;">${escapeHtml(words)}</p>`;
}

function codeBlock(code: string): string {
  // The gap is not a space, so a copied code is only its digits.
  const digits = `${escapeHtml(code.slice(0, 3))}<span style="padding-left:14px;">${escapeHtml(code.slice(3))}</span>`;
  return `<p style="margin:0 0 18px 0;padding:12px 0;text-align:center;font-size:32px;letter-spacing:4px;font-weight:700;color:#0B1F17;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">${digits}</p>`;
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
  const how = 'Enter this code in Everkeep.';
  const once = 'The code and the link work once.';
  const ignore = "Didn't request this? Ignore this email.";

  const html = wrapHtml({
    title: subject,
    preview: `${how} ${once}`,
    bannerTone: 'live',
    headline: 'Sign in to Everkeep',
    subline: `${expires}.`,
    bodyHtml: codeBlock(input.code),
    cta: { label: 'Sign in with link', url: input.magicUrl },
    afterCtaHtml: `<p style="margin:16px 0 0;color:#55665E;text-align:center;font-size:14px;">${escapeHtml(ignore)}</p>`,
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
  const how = 'Enter this code in Everkeep.';
  // Someone else could be trying to link their Ring account to this address.
  const warning = "Didn't request this? Don't share this code.";
  const html = wrapHtml({
    title: subject,
    preview: `${expires}. ${how}`,
    bannerTone: 'live',
    headline: 'Finish linking Ring',
    subline: `${expires}.`,
    bodyHtml: `${codeBlock(input.code)}
<p style="margin:0;color:#55665E;text-align:center;font-size:14px;">${escapeHtml(warning)}</p>`,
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

export type StoppedReason =
  | 'drive_disconnected'
  | 'no_destination'
  | 'storage_full'
  | `pc_${PcProblem}`;

const PC_BUTTON = 'Check PC or NAS';

/** `{computer}` is what the customer called their PC or NAS. */
const STOPPED: Record<
  StoppedReason,
  { subject: string; headline: string; fix: string; button: string }
> = {
  pc_off: {
    subject: 'Everkeep: Your PC or NAS is off, saving has stopped',
    headline: '{computer} is off',
    fix: 'Check that it is on and Everkeep is running, before Ring deletes your clips.',
    button: PC_BUTTON,
  },
  pc_folder_missing: {
    subject: 'Everkeep: Folder missing on your PC or NAS, saving has stopped',
    headline: 'Folder missing on {computer}',
    fix: 'Connect its drive or share again, before Ring deletes your clips.',
    button: PC_BUTTON,
  },
  pc_disk_full: {
    subject: 'Everkeep: Disk full on your PC or NAS, saving has stopped',
    headline: 'Disk full on {computer}',
    fix: 'Free up space there, before Ring deletes your clips.',
    button: PC_BUTTON,
  },
  pc_read_only: {
    subject: "Everkeep: Your PC or NAS can't save clips, saving has stopped",
    headline: "{computer} can't save to its folder",
    fix: 'Let Everkeep write in that folder again, before Ring deletes your clips.',
    button: PC_BUTTON,
  },
  pc_drive_failing: {
    subject: "Everkeep: Your PC or NAS can't save clips, saving has stopped",
    headline: "{computer} can't save to its drive",
    fix: 'Check the drive or choose another folder, before Ring deletes your clips.',
    button: PC_BUTTON,
  },
  drive_disconnected: {
    subject: 'Everkeep: Reconnect Google Drive to keep saving clips',
    headline: 'Google Drive disconnected',
    fix: 'Reconnect to keep saving to Drive.',
    button: 'Reconnect Drive',
  },
  no_destination: {
    subject: 'Everkeep: Connect Google Drive to save clips',
    headline: 'Clips are not being saved',
    fix: 'Connect Google Drive to save them.',
    button: 'Connect Drive',
  },
  storage_full: {
    subject: 'Everkeep: Google Drive is full, saving has paused',
    headline: 'Google Drive is full',
    fix: 'Free up space to keep saving to Drive.',
    button: 'Manage storage',
  },
};

export function renderSavingStoppedEmail(input: {
  reason: StoppedReason;
  /** Only for a PC or NAS. */
  computer?: string;
  openUrl: string;
  emailsUrl: string;
  stopUrl: string;
  companyName: string;
  postalAddress: string;
}): RenderedEmail {
  const { subject, fix, button, ...about } = STOPPED[input.reason];
  const headline = about.headline.replace('{computer}', () => input.computer ?? 'Your PC or NAS');
  // Only Google can make space, so that button goes straight there.
  const cta = {
    label: button,
    url: input.reason === 'storage_full' ? GOOGLE_STORAGE : input.openUrl,
  };

  const html = wrapHtml({
    title: subject,
    preview: fix,
    bannerTone: 'warn',
    headline,
    subline: '',
    bodyHtml: oneLine(fix),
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
    fix,
    '',
    `${cta.label}: ${cta.url}`,
    '',
    `Change emails: ${input.emailsUrl}`,
    `Stop saving alerts: ${input.stopUrl}`,
    ...(legal ? [legal] : []),
  ].join('\n');

  return { subject, html, text, headers: unsubscribeHeaders(input.stopUrl) };
}

interface CloudEmail {
  openUrl: string;
  emailsUrl: string;
  companyName: string;
  postalAddress: string;
}

function renderCloudEmail(
  words: { subject: string; tone: 'quiet' | 'warn'; headline: string; lines: string[]; button: string },
  input: CloudEmail,
): RenderedEmail {
  const { subject, tone, headline, lines, button } = words;
  const html = wrapHtml({
    title: subject,
    preview: lines[0]!,
    bannerTone: tone,
    headline,
    subline: '',
    bodyHtml: lines
      .map((line, i) => `<p style="margin:${i ? 12 : 0}px 0 0;font-size:17px;">${escapeHtml(line)}</p>`)
      .join(''),
    cta: { label: button, url: input.openUrl },
    // About video that would be lost, so it cannot be switched off.
    footer: {
      emailsUrl: input.emailsUrl,
      companyName: input.companyName,
      postalAddress: input.postalAddress,
    },
  });
  const legal = [input.companyName, input.postalAddress].filter(Boolean).join(', ');
  const text = [
    'EVERKEEP',
    '',
    headline,
    ...lines,
    '',
    `${button}: ${input.openUrl}`,
    '',
    `Change emails: ${input.emailsUrl}`,
    ...(legal ? [legal] : []),
  ].join('\n');
  return { subject, html, text };
}

/** Once a month, from 80% of the month's space on. */
export function renderCloudSpaceEmail(
  input: CloudEmail & { percent: number; full: boolean; resetsOn: string },
): RenderedEmail {
  const { full, resetsOn } = input;
  return renderCloudEmail(
    {
      subject: full
        ? 'Everkeep: Monthly space used, only doorbell presses are saved'
        : `Everkeep: ${input.percent}% of your monthly space is used`,
      tone: 'warn',
      headline: full ? 'Monthly space used' : `${input.percent}% of your monthly space is used`,
      lines: [
        full
          ? `Until ${resetsOn}, Everkeep cloud saves doorbell presses only.`
          : `When it is full, Everkeep cloud saves doorbell presses only, until ${resetsOn}.`,
        'You can still save other clips yourself while Ring has them. Saved clips stay.',
      ],
      button: 'See your clips',
    },
    input,
  );
}

/** Once, when the plan ended and there are clips in Everkeep cloud. */
export function renderCloudPlanEndedEmail(input: CloudEmail & { deletedOn: string }): RenderedEmail {
  return renderCloudEmail(
    {
      subject: `Everkeep: Download your clips before ${input.deletedOn}`,
      tone: 'warn',
      headline: 'Your plan ended',
      lines: [
        `Download the clips you want to keep. On ${input.deletedOn} we delete all clips in Everkeep cloud, and nobody can bring them back.`,
        'If your plan starts again before then, they stay.',
      ],
      button: 'See your clips',
    },
    input,
  );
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
  const subline = 'Saving paused.';
  const fix = 'Reopen Everkeep in the Ring app to reconnect.';
  // Removing one of several Ring links keeps the account. See `deleteUnlinkedUser` in the store.
  const warning = 'Removing your last Ring link deletes your Everkeep account.';
  const savedNote = input.pc
    ? 'Saved clips stay in Drive and on your computer.'
    : 'Saved clips stay in Google Drive.';

  const html = wrapHtml({
    title: subject,
    preview: subline,
    bannerTone: 'warn',
    headline,
    subline,
    bodyHtml: `<p style="margin:0 0 16px;font-size:17px;"><strong>${fix}</strong></p>
<p style="margin:0;color:#55665E;font-size:14px;">${warning} ${savedNote}</p>`,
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
  const where = 'Google Drive / Everkeep';
  const next = 'Everkeep automatically saves eligible clips from cameras in your plan.';
  const once = 'You get this email once.';

  const html = wrapHtml({
    title: subject,
    preview: `${clip}. ${next}`,
    bannerTone: 'live',
    headline: subject,
    subline: where,
    bodyHtml: `<p style="margin:0;font-size:18px;"><strong>${escapeHtml(input.camera)}</strong></p>
<p style="margin:4px 0 0;color:#55665E;">${escapeHtml(input.timeText)}</p>`,
    cta: { label: 'View clips', url: input.openUrl },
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
    `View clips: ${input.openUrl}`,
    '',
    once,
    `Change emails: ${input.emailsUrl}`,
    `Stop all emails: ${input.stopUrl}`,
    ...(legal ? [legal] : []),
  ].join('\n');

  return { subject, html, text, headers: unsubscribeHeaders(input.stopUrl) };
}

/** Sent once per camera added after the plan began. No price: the page it opens shows that. */
export function renderCameraNotSavedEmail(input: {
  cameras: string[];
  addUrl: string;
  emailsUrl: string;
  stopUrl: string;
  companyName: string;
  postalAddress: string;
}): RenderedEmail {
  const several = input.cameras.length > 1;
  const subject = several
    ? `${input.cameras.length} cameras are not being saved`
    : `${input.cameras[0] ?? 'Camera'} is not being saved`;
  const why = several
    ? `${joinList(input.cameras)} are not in your plan.`
    : 'It is not in your plan.';
  const cta = { label: several ? 'How to add them' : 'How to add it', url: input.addUrl };

  const html = wrapHtml({
    title: subject,
    preview: why,
    bannerTone: 'quiet',
    headline: subject,
    subline: '',
    bodyHtml: oneLine(why),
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
    subject,
    why,
    '',
    `${cta.label}: ${cta.url}`,
    '',
    `Change emails: ${input.emailsUrl}`,
    `Stop saving alerts: ${input.stopUrl}`,
    ...(legal ? [legal] : []),
  ].join('\n');

  return { subject, html, text, headers: unsubscribeHeaders(input.stopUrl) };
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** On a narrow phone a line never breaks inside "Dec 25, 2026" or "2:20 PM". For HTML only. */
const wholeTimes = (words: string) =>
  words
    .replace(/\b[A-Z][a-z]{2} \d{1,2}, \d{4}\b/g, (date) => date.replaceAll(' ', '\u00a0'))
    .replace(/\s(?=[AP]M\b)/g, '\u00a0');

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
  const step = several && !sinceEach && !still.length
    ? 'They dropped together. Check Wi-Fi and power.'
    : 'Check power and Wi-Fi.';
  const others =
    input.activeOthers.length > 0
      ? `${joinList(input.activeOthers)} ${input.activeOthers.length === 1 ? 'is' : 'are'} still saving.`
      : '';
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
            `<li style="padding:8px 0;border-bottom:1px solid #EAE5D5;"><strong>${escapeHtml(row.name)}</strong><br><span style="color:#55665E;">${escapeHtml(wholeTimes(row.detail))}</span></li>`,
        )
        .join('')}</ul>`
    : `<p style="margin:0 0 8px 0;">${escapeHtml(effect)}</p>`;
  const bodyHtml = `${listHtml}
${others ? `<p style="margin:0 0 8px;color:#146445;">${escapeHtml(others)}</p>` : ''}
<p style="margin:0;color:#55665E;">${step}</p>`;

  const html = wrapHtml({
    title,
    preview: `${since} ${effect}`,
    bannerTone: 'quiet',
    headline: title,
    subline: showList ? effect : wholeTimes(since),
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
    ...(others ? [others] : []),
    step,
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
  const saving = 'Saving again.';

  // The headline already names a single camera.
  const offline = (c: { times: string; duration: string }) => `Offline ${c.times} (${c.duration})`;
  // The line breaks between these parts, never inside "(1 hr 25 min)".
  const offlineHtml = (c: { times: string; duration: string }) =>
    escapeHtml(`Offline ${wholeTimes(c.times)} (${c.duration.replaceAll(' ', '\u00a0')})`);
  const bodyHtml = several
    ? `<ul style="margin:0;padding:0;list-style:none;">${input.cameras
        .map(
          (c) =>
            `<li style="padding:8px 0;border-bottom:1px solid #EAE5D5;"><strong>${escapeHtml(c.camera)}</strong><br><span style="color:#55665E;">${offlineHtml(c)}</span></li>`,
        )
        .join('')}</ul>`
    : input.cameras.map((c) => `<p style="margin:0;font-size:17px;">${offlineHtml(c)}</p>`).join('');

  const html = wrapHtml({
    title,
    preview: [saving, ...(several ? [] : input.cameras.map(offline))].join(' '),
    bannerTone: 'live',
    headline: title,
    subline: saving,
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
    saving,
    '',
    ...input.cameras.map((c) => `${c.camera} offline, ${c.times} (${c.duration})`),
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
  /** The page shows the price and how to start the plan again. */
  planEnded?: { on: string; restartUrl: string };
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
  /** Where the clips of this month are. */
  savedIn: 'drive' | 'pc' | 'either' | 'cloud' | 'several';
  /** The plan was on and Ring told us of nothing, so a zero is not a fault. */
  quiet?: boolean;
}): RenderedEmail {
  const number = (n: number) => n.toLocaleString('en-US');
  const subject = input.quiet
    ? `No new clips in ${input.monthLabel}`
    : `${input.monthCount === 0 ? 'No' : number(input.monthCount)} ${input.monthCount === 1 ? 'clip' : 'clips'} saved in ${input.monthLabel}`;

  // Each fact is said once: here, in the numbers, or in the notes.
  const subline =
    input.past180Days > 0
      ? `${number(input.past180Days)} ${input.past180Days === 1 ? 'clip' : 'clips'} kept past 180 days.`
      : input.monthCount > 0
        ? {
            drive: 'Safe in your Google Drive.',
            pc: 'Safe on your PC or NAS.',
            either: 'Safe in your Google Drive, PC or NAS.',
            cloud: 'Saved in Everkeep cloud.',
            several: 'Saved in the places you chose.',
          }[input.savedIn]
        : input.quiet
          ? 'Ring reported no activity.'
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

  const ended = input.planEnded
    ? `Plan ended ${input.planEnded.on}. New clips aren't saved.`
    : '';
  const cta = input.planEnded
    ? { label: 'Restart plan', url: input.planEnded.restartUrl }
    : { label: 'Open Everkeep', url: input.openUrl };
  const notes = [...input.notes];
  if (input.past180Days === 0 && input.first180Date) {
    notes.unshift(`First clips reach 180 days on ${input.first180Date}.`);
  }

  const preview = [
    ended,
    subline,
    failed,
    hasTotal ? `${number(input.totalSaved)} saved so far.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const statsHtml =
    stats.length > 0
      ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 16px;background:#F4F7F3;border-radius:12px;">
<tr>${stats
          .map(
            ([num, label]) =>
              `<td valign="top" style="padding:14px 6px;text-align:center;line-height:1.35;width:${Math.floor(100 / stats.length)}%;"><div style="font-size:20px;font-weight:700;color:#0B1F17;white-space:nowrap;">${num}</div><div style="font-size:12px;color:#55665E;margin-top:2px;">${label}</div></td>`,
          )
          .join('')}</tr></table>`
      : '';

  const failedHtml = failed
    ? `<a href="${escapeHtml(input.failedUrl)}" style="display:block;margin:0 0 16px;padding:12px;line-height:20px;background:#FFF2E9;border-radius:10px;color:#86380F;text-decoration:none;"><strong style="text-decoration:underline;">${failed}</strong>${input.failedNote ? ` ${escapeHtml(input.failedNote)}` : ''}</a>`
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

  const html = wrapHtml({
    title: subject,
    preview,
    // Ember only when something was missed and nothing was saved.
    bannerTone: input.monthCount > 0 ? 'live' : failed ? 'warn' : 'quiet',
    headline: subject,
    subline,
    bodyHtml: `${ended ? `<p style="margin:0 0 16px;font-weight:700;color:#86380F;">${escapeHtml(ended)}</p>` : ''}${statsHtml}${camerasHtml}${failedHtml}${notesHtml}`,
    cta,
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
    ...(ended ? [ended] : []),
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
    ...(notes.length > 0 ? ['', ...notes] : []),
    '',
    `${cta.label}: ${cta.url}`,
    '',
    `Change emails: ${input.emailsUrl}`,
    `Stop monthly emails: ${input.stopUrl}`,
    ...(legal ? [legal] : []),
  ].join('\n');

  return { subject, html, text, headers: unsubscribeHeaders(input.stopUrl) };
}
