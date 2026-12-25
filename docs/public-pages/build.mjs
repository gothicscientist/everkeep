// Generates the four Ring-required public pages as Markdown drafts (here) and static Pine v4 HTML (site/).
// Default build is Google Drive only (per DEC-005). Pass --companion to preview the PC/NAS variant, or --check to verify both.
import { log } from 'node:console';
import { mkdirSync, writeFileSync } from 'node:fs';
import { argv } from 'node:process';
import { URL } from 'node:url';

export const DEFAULTS = {
  company: '[Company legal name]',
  address: '[Postal address]',
  state: '[State, USA]',
  domain: '[domain]',
  supportEmail: 'support@[domain]',
  privacyEmail: 'privacy@[domain]',
  abuseEmail: 'abuse@[domain]',
  effectiveDate: '[Effective date]',
  snapshotWindow: '[7 to 14 days]',
  companion: false,
};

const NAV = [
  ['privacy', 'Privacy'],
  ['terms', 'Terms'],
  ['delete-data', 'Delete data'],
  ['support', 'Support'],
];

const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const addrHtml = (email) => (email.includes('[') ? `<span class="addr">${esc(email)}</span>` : `<a href="mailto:${esc(email)}">${esc(email)}</a>`);
const addrMd = (email) => (email.includes('[') ? `\`${email}\`` : `[${email}](mailto:${email})`);

const formatInline = (text, mode, cfg) => {
  const vars = {
    company: cfg.company,
    address: cfg.address,
    state: cfg.state,
    domain: cfg.domain,
    effectiveDate: cfg.effectiveDate,
    snapshotWindow: cfg.snapshotWindow,
  };
  let out = text.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? '');
  if (mode === 'md') {
    return out
      .replace(/\[email:(support|privacy|abuse)\]/g, (_, kind) => addrMd(cfg[`${kind}Email`]))
      .replace(/\[page:([\w-]+)\|([^\]]+)\]/g, (_, slug, label) => `[${label}](./${slug}.md)`)
      .replace(/\[link:([^|]+)\|([^\]]+)\]/g, (_, url, label) => `[${label}](${url})`);
  }
  out = esc(out);
  return out
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[email:(support|privacy|abuse)\]/g, (_, kind) => addrHtml(cfg[`${kind}Email`]))
    .replace(/\[page:([\w-]+)\|([^\]]+)\]/g, (_, slug, label) => `<a href="/${slug}">${label}</a>`)
    .replace(/\[link:([^|]+)\|([^\]]+)\]/g, (_, url, label) => `<a href="${url}" rel="noopener noreferrer">${label}</a>`);
};

export function pagesFor(options = {}) {
  const cfg = { ...DEFAULTS, ...options };
  const pc = Boolean(cfg.companion);
  const where = pc ? 'your Google Drive and your own PC or NAS' : 'your own Google Drive';
  const whereShort = pc ? 'your Google Drive or PC/NAS' : 'your Google Drive';

  const privacy = {
    slug: 'privacy',
    title: 'Privacy Policy',
    lead: 'Plain English about what Everkeep collects, what stays on your side, and how you delete it.',
    glance: [
      '**No video library on our servers.** New clips pass through server memory straight to ' + where + ' and are not stored on our disk.',
      '**No ads, no data sales, no AI training, no biometrics.** We never build profiles, sell data, run facial recognition, or train AI models on your footage.',
      '**Narrow Google Drive access.** We use the `drive.file` permission, so Everkeep can only touch files and folders Everkeep creates.',
      '**Delete anytime.** Remove your Everkeep data in Settings, or revoke access in Ring `My Apps` or Google Account settings.',
    ],
    sections: [
      {
        heading: '1. Who we are',
        blocks: [
          ['p', 'Everkeep is operated by **{{company}}**, {{address}} ("Everkeep", "we", "us"). Everkeep is an independent app built for the Ring Appstore and is not owned by or affiliated with Ring or Amazon.'],
          ['p', 'Everkeep is offered in the United States. It is not directed to children under 13, and we do not knowingly collect personal information from children under 13.'],
        ],
      },
      {
        heading: '2. Information we collect',
        blocks: [
          ['p', 'We collect only the information needed to save new recordings to ' + where + ', show your archive and offline gaps, and run your account:'],
          ['ul', [
            '**From your Ring account (after you link):** your Ring account identifier, the email address returned by Ring, linked camera and doorbell names and identifiers, online/offline status, video-encryption status (`e2e_encryption`), motion and doorbell event timestamps, subscription status and covered devices, and new motion or doorbell MP4 recordings (without audio by default) streamed through memory during backup.',
            '**From your Google account (after you connect Drive):** encrypted Google OAuth tokens and the identifier of the `Everkeep` folder created in your Drive. We request only `https://www.googleapis.com/auth/drive.file`, so Everkeep cannot see or read your other Drive files.',
            ...(pc ? ['**From the optional PC or NAS saver (if you pair it):** a revocable device pairing record, last-seen time, and clip file size and SHA-256 hash reported after each save. The desktop saver never receives your Ring or Google login tokens.'] : []),
            '**From you directly:** incident folder names, short notes you write on clips or cases, any external MP4 files you manually add to an incident (`Added by you`, stored in ' + whereShort + '), your email alert choices, and messages you send to support or abuse channels.',
            '**Security and operational logs:** sign-in records, short-lived webhook delivery IDs used to prevent duplicate backups, and minimal de-identified deletion audit records.',
          ]],
        ],
      },
      {
        heading: '3. How we use your information',
        blocks: [
          ['ul', [
            'Transfer new motion and doorbell clips to ' + where + ' as plain MP4 files.',
            'Show your searchable clip index, camera online/offline gaps, and subscription status. The small pictures next to your clips come from Ring when you open the page; our servers do not store them.',
            'Group clips into incidents and generate downloadable case exports and clear summaries when you ask.',
            'Send sign-in codes, offline-camera alerts, and monthly backup summaries according to your preferences.',
            'Protect accounts against unauthorized access, troubleshoot issues you report, and meet legal obligations.',
          ]],
          ['p', '**What we never do:** we do not sell your personal information, use your Ring or Google data for advertising or marketing profiles, train AI or machine-learning models on your footage or notes, collect biometric identifiers (such as facial geometry or voiceprints), or share clips with law enforcement on your behalf. Only you decide whether to download and share a file.'],
        ],
      },
      {
        heading: '4. Google API Services User Data Policy (Limited Use)',
        blocks: [
          ['callout', 'Everkeep\'s use and transfer of information received from Google APIs to any other app will adhere to the [link:https://developers.google.com/terms/api-services-user-data-policy|Google API Services User Data Policy], including the Limited Use requirements.'],
          ['p', 'No human at Everkeep reads your Google Drive files or recordings unless you give explicit agreement for a specific support request, or it is required for security or to comply with applicable law.'],
        ],
      },
      {
        heading: '5. Service providers and sharing',
        blocks: [
          ['p', 'We share data only with the infrastructure providers required to deliver Everkeep:'],
          ['ul', [
            '**Amazon Web Services (AWS, US):** server hosting, encrypted database storage and snapshots, KMS key encryption for tokens, and Amazon SES for transactional emails.',
            '**Google LLC (Google Drive API):** uploads clips and incident files directly into your own Drive at your direction.',
            '**Ring / Amazon:** handles account linking, device/event APIs, and Native Ring Billing. Everkeep never receives or stores your payment card.',
          ]],
          ['p', 'We do not embed third-party ad trackers inside the Everkeep app. We may disclose information if required by valid legal process or to protect against fraud or harm.'],
        ],
      },
      {
        heading: '6. Security and retention',
        blocks: [
          ['ul', [
            '**No server-side video archive:** clips stream through memory directly to ' + where + ' and are not written to an Everkeep video library.',
            '**Encryption:** connections use TLS; Ring and Google OAuth tokens are encrypted using AWS KMS; database disks and rolling snapshots are encrypted at rest.',
            '**Retention:** we keep your account index while your account is active. Webhook receipt IDs expire automatically. Encrypted server snapshots roll off within {{snapshotWindow}}, so deleted accounts age out of backups as well. We keep a de-identified deletion audit record (no personal data) to demonstrate compliance with Ring rules.',
          ]],
        ],
      },
      {
        heading: '7. Your choices, consent withdrawal, and deletion',
        blocks: [
          ['p', 'You can withdraw consent or delete your Everkeep server data at any time: delete your account in Everkeep (**Settings → Delete account**), remove Everkeep in the Ring app (**My Apps → Everkeep**), revoke Drive access in your Google Account permissions, or email [email:privacy]. See our [page:delete-data|Data Deletion Instructions] for step-by-step details.'],
          ['p', 'Questions or privacy requests: email [email:privacy] or write to {{company}}, {{address}}.'],
        ],
      },
    ],
  };

  const terms = {
    slug: 'terms',
    title: 'Terms of Service',
    lead: 'Clear rules for using Everkeep, what it can and cannot save, and how Ring billing works.',
    glance: [
      '**$2.99 per camera, per month.** Billed monthly by Ring with **no free trial**. Manage or cancel anytime in Ring `My Apps`.',
      '**Starts with new clips.** Everkeep saves new motion and doorbell clips recorded after you link, without audio by default.',
      '**Your files stay yours.** Clips saved to ' + where + ' are plain MP4 files that remain yours even if you cancel.',
      '**Not an emergency service.** Everkeep is a backup and documentation tool, not a monitored alarm or safety system.',
    ],
    sections: [
      {
        heading: '1. What Everkeep does and key limits',
        blocks: [
          ['p', 'These Terms govern your use of Everkeep, provided by **{{company}}**, {{address}}. By linking your Ring account or using Everkeep, you agree to these Terms and our [page:privacy|Privacy Policy].'],
          ['ul', [
            '**Forward-only backup:** Everkeep saves new motion and doorbell recordings created after you link and subscribe. It cannot fetch older clips recorded before linking or clips already deleted by Ring.',
            '**Depends on Ring recording:** Everkeep does not perform continuous 24/7 recording. Availability depends on your cameras being online, motion/doorbell events occurring, and your active Ring Protect plan.',
            '**Encrypted cameras excluded:** cameras with Ring end-to-end encryption (E2EE) or TAKE encryption enabled cannot be backed up by Everkeep.',
            '**No audio by default:** backed-up clips are saved without sound by default.',
            '**Ring watermark & clear records:** Ring places a standard watermark on all partner clips that Everkeep cannot remove. Everkeep\'s case export and summary PDF provide a **clear record** for your own reference or sharing; Everkeep does not give legal advice and does not guarantee admissibility in any proceeding.',
          ]],
        ],
      },
      {
        heading: '2. Pricing, Ring billing, and cancellation',
        blocks: [
          ['ul', [
            '**Price:** Everkeep costs **$2.99 per covered camera or doorbell, per month**, with **no free trial**. Billing begins when you subscribe.',
            '**Native Ring Billing:** Ring processes your subscription and payment method directly. Everkeep never sees your card details.',
            '**Manage or cancel:** add cameras, remove cameras, or cancel anytime in the Ring app under **My Apps → Everkeep**. Everkeep cannot cancel or change your Ring subscription on your behalf.',
            '**Access after cancellation:** if you cancel, Everkeep continues working through your **Paid through** date shown in Settings. Files already saved to ' + where + ' remain yours.',
            '**Encrypted cameras and billing:** skipping an encrypted camera inside Everkeep does not cancel its billing in Ring. Remove the camera from your plan in Ring `My Apps` to stop charges for it.',
            '**Refunds:** billing disputes and refunds are governed by Ring Appstore billing policies.',
          ]],
        ],
      },
      {
        heading: '3. Your files and your responsibilities',
        blocks: [
          ['ul', [
            '**You own your footage:** you keep full ownership of clips stored in ' + where + '. You grant us only the limited permission needed to copy, index, and export clips at your direction.',
            '**Storage space:** you are responsible for keeping enough free space and an active connection in ' + whereShort + '.',
            '**Lawful use and notice:** you must own or have authorization for every camera you link. If you use cameras in a workplace, rental, or shared space, you are responsible for giving any notices and obtaining any consents required by local, state, or federal law.',
            '**Acceptable use:** you may not use Everkeep for unlawful surveillance, harassment, fraud, or any illegal activity, or attempt to disrupt Everkeep or Ring services. We may suspend or terminate accounts that violate these rules. Anyone may report abuse at [email:abuse].',
          ]],
        ],
      },
      {
        heading: '4. Not a safety or alarm service',
        blocks: [
          ['callout:warn', 'Everkeep is a backup and organization tool only. It is **not** a life-safety, emergency-dispatch, or monitored security system. Do not use or rely on Everkeep where failure or delay could lead to death, personal injury, or property damage.'],
        ],
      },
      {
        heading: '5. Independent service, disclaimers, and liability',
        blocks: [
          ['p', 'Everkeep is an independent service and is not affiliated with, sponsored by, or endorsed by Ring or Amazon.'],
          ['p', 'Everkeep is provided "as is" and "as available." While we work hard to keep backups running reliably, outages at Ring, Google Drive, your internet connection, or our hosting provider can interrupt saving. To the fullest extent permitted by law, {{company}} disclaims implied warranties and is not liable for indirect, incidental, special, or consequential damages, or for total liability exceeding the fees paid for Everkeep in the 12 months before a claim.'],
        ],
      },
      {
        heading: '6. Changes, governing law, and contact',
        blocks: [
          ['p', 'We may update these Terms or Everkeep features from time to time. For material changes to pricing or active subscription features, we will provide advance notice consistent with Ring Appstore rules.'],
          ['p', 'These Terms are governed by the laws of **{{state}}**, without regard to conflict-of-law rules. Questions? Email [email:support].'],
        ],
      },
    ],
  };

  const deleteData = {
    slug: 'delete-data',
    title: 'Data Deletion Instructions',
    lead: 'How to delete your Everkeep account and server data, stop Ring billing, and decide what to do with your saved MP4 files.',
    glance: [
      '**Fastest way:** open Everkeep → **Settings → Delete account**. Deletion from our servers is immediate.',
      '**Also cancel billing in Ring:** deleting your Everkeep account does **not** cancel your Ring subscription. Cancel in Ring `My Apps`.',
      '**Your MP4 files stay safe:** clips already saved in ' + where + ' remain under your control unless you delete that folder yourself.',
    ],
    sections: [
      {
        heading: '1. Delete your account inside Everkeep',
        blocks: [
          ['ol', [
            'Sign in to Everkeep and open **Settings**.',
            'Choose **Delete account** and confirm.',
            'Everkeep immediately stops all backup jobs, deletes your account record, camera list, clip index, offline gap history, incident notes, and encrypted Ring and Google tokens from our servers, and displays a confirmation screen.',
          ]],
          ['callout:warn', '**Deleting your Everkeep account does not cancel billing.** Ring controls your subscription and one-way app link. To stop future $2.99/camera/month charges and unlink Everkeep, open the Ring app → **My Apps** → **Everkeep** → cancel and remove the app.'],
        ],
      },
      {
        heading: '2. Remove Everkeep from the Ring app',
        blocks: [
          ['p', 'If you remove Everkeep in Ring **My Apps** first, Ring revokes our access tokens and sends Everkeep an automatic removal notice. When we receive that notice, Everkeep deletes your server data automatically as well.'],
        ],
      },
      {
        heading: '3. Request deletion by email (if you cannot sign in)',
        blocks: [
          ['p', 'Email [email:privacy] from the email address linked to your Ring account with the subject **Delete my Everkeep data**. After verifying ownership, we delete all server data and send confirmation within 5 business days.'],
        ],
      },
      {
        heading: '4. What happens to your saved clips and Google access',
        blocks: [
          ['ul', [
            '**Saved MP4 files:** clips already written to ' + (pc ? 'your Google Drive (`Everkeep` folder) or your PC/NAS folder' : 'your Google Drive (`Everkeep` folder)') + ' are **not** deleted when you delete your Everkeep account, so you never lose your archive by mistake. Delete that folder anytime if you want the video files gone too.',
            '**Google Drive permission:** Everkeep revokes its stored Google token on deletion. You can also confirm removal under your Google Account → **Security → Third-party apps with account access**.',
            '**Encrypted server backups and audit log:** encrypted database snapshots roll off automatically within {{snapshotWindow}}. We retain only a minimal de-identified deletion record (timestamp and completion status, no personal data) as required for Ring Appstore compliance.',
          ]],
        ],
      },
    ],
  };

  const support = {
    slug: 'support',
    title: 'Support & FAQ',
    lead: 'Answers to the most common questions, plus direct contacts for help, privacy requests, and abuse reports.',
    contacts: [
      ['Customer Support', 'support', 'Help with setup, Drive connection, missing clips, or billing questions. Reply within 1 to 5 business days (within 24 hours for urgent issues).'],
      ['Privacy & Deletion', 'privacy', 'Questions about your data, consent withdrawal, or deleting an account when you cannot sign in.'],
      ['Report Abuse', 'abuse', 'Public channel for customers or anyone in the general public to report misuse or abuse of Everkeep.'],
    ],
    faqs: [
      ['Does Everkeep save older clips from before I signed up?', 'No. Ring only allows partner apps to download new motion and doorbell clips recorded after you link your account. Everkeep cannot recover older history or deleted clips.'],
      ['Why is one of my cameras not saving clips?', 'Check two things: first, confirm the camera is included in your $2.99/camera/month plan in the Ring app under My Apps → Everkeep. Second, check whether the camera uses Ring end-to-end encryption (E2EE) or TAKE encryption. Partner apps cannot read encrypted Ring video, and Ring does not list cameras with end-to-end encryption in Everkeep at all; pausing TAKE during linking or turning off E2EE lets new clips save.'],
      ['How do I add another camera or cancel my subscription?', 'Open the Ring app → My Apps → Everkeep. You can add or remove cameras or cancel anytime. After cancelling, Everkeep keeps working through your Paid through date, and files already in ' + whereShort + ' stay yours.'],
      ['Do saved clips include audio?', 'No. Everkeep saves clips without sound by default.'],
      ['Why is there a Ring watermark on my saved clips?', 'Ring applies a server-side watermark (Ring logo, device ID, app name, and timestamp) to every clip downloaded through the Ring Partner API. Everkeep cannot remove it.'],
      ['What happens if Google Drive is full or disconnected?', 'Everkeep pauses saving, turns off the live glow in the app, shows a clear banner so you know right away, and can email you if you have alerts enabled. Once you free up space or reconnect Drive, new clips start saving again.'],
      ['Where do my videos live?', 'Directly in ' + where + ' as plain playable MP4 files. Everkeep does not keep a video library on our servers.'],
      ['How do I delete my Everkeep account and data?', 'Go to Settings → Delete account inside Everkeep, then cancel billing in Ring My Apps. Full steps are on our [page:delete-data|Data Deletion Instructions] page.'],
    ],
    sections: [
      {
        heading: 'Before you email support',
        blocks: [
          ['p', 'Never email passwords or security codes. Include the email address linked to your Ring account, the camera name, and the approximate time of the issue so we can help faster.'],
          ['p', 'Everkeep is operated by **{{company}}**, {{address}}.'],
        ],
      },
    ],
  };

  return { cfg, pages: [privacy, terms, deleteData, support] };
}

function renderBlockHtml(block, cfg) {
  const [kind, content] = block;
  if (kind === 'p') return `<p>${formatInline(content, 'html', cfg)}</p>`;
  if (kind === 'ul') return `<ul class="bullets">${content.map((item) => `<li>${formatInline(item, 'html', cfg)}</li>`).join('')}</ul>`;
  if (kind === 'ol') return `<ol class="steps">${content.map((item) => `<li><div>${formatInline(item, 'html', cfg)}</div></li>`).join('')}</ol>`;
  if (kind === 'callout' || kind === 'callout:warn') {
    const cls = kind === 'callout:warn' ? 'callout warn' : 'callout';
    return `<div class="${cls}"><p>${formatInline(content, 'html', cfg)}</p></div>`;
  }
  throw new Error(`Unknown block kind: ${kind}`);
}

function renderHtml(page, cfg) {
  const nav = NAV.map(([slug, label]) => `<a href="/${slug}"${slug === page.slug ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  const footLinks = NAV.map(([slug, label]) => `<a href="/${slug}">${label}</a>`).join('');
  const glance = page.glance ? `<section class="glance" aria-label="At a glance"><h2>At a glance</h2><ul>${page.glance.map((item) => `<li><span>${formatInline(item, 'html', cfg)}</span></li>`).join('')}</ul></section>` : '';
  const contacts = page.contacts ? `<section class="cards" aria-label="Contact channels">${page.contacts.map(([name, kind, text]) => `<article class="contact"><h2>${esc(name)}</h2>${addrHtml(cfg[`${kind}Email`])}<p>${esc(text)}</p></article>`).join('')}</section>` : '';
  const faqs = page.faqs ? `<section class="faq" aria-label="Frequently asked questions"><h2>Frequently asked questions</h2>${page.faqs.map(([q, a], i) => `<details${i === 0 ? ' open' : ''}><summary><span>${esc(q)}</span><svg class="ico" aria-hidden="true"><use href="/assets/icons.svg#chevron"/></svg></summary><p>${formatInline(a, 'html', cfg)}</p></details>`).join('')}</section>` : '';
  const doc = page.sections?.length ? `<article class="doc">${page.sections.map((sec) => `<section><h2>${esc(sec.heading)}</h2>${sec.blocks.map((b) => renderBlockHtml(b, cfg)).join('')}</section>`).join('')}</article>` : '';
  const modeLabel = cfg.companion ? 'Google Drive + PC/NAS variant' : 'Google Drive edition';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(page.title)} — Everkeep</title><link rel="icon" href="/assets/icon.png">
<link rel="stylesheet" href="/assets/tokens.css"><link rel="stylesheet" href="/assets/components.css"><link rel="stylesheet" href="/assets/public.css"></head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="pub-head"><div class="pub-head-in"><a class="brand" href="/support"><img src="/assets/icon.png" alt="" width="40" height="40">Everkeep</a><nav class="pub-nav" aria-label="Legal and support">${nav}</nav></div></header>
<main class="pub-main" id="main">
<div class="pub-title"><span class="pub-draft">Draft for launch review · ${esc(modeLabel)} · Effective ${esc(cfg.effectiveDate)}</span><h1>${esc(page.title)}</h1><p class="sub">${esc(page.lead)}</p></div>
${glance}${contacts}${faqs}${doc}
</main>
<footer class="pub-foot"><div class="pub-foot-in"><p>${esc(cfg.company)}, ${esc(cfg.address)}. Independent app for the Ring Appstore.</p><nav class="pub-foot-links" aria-label="Footer">${footLinks}</nav></div></footer>
</body></html>
`;
}

function renderMd(page, cfg) {
  const lines = [`# Everkeep — ${page.title}`, '', `> **Draft for launch review** (${cfg.companion ? 'Google Drive + PC/NAS variant' : 'Google Drive only — active default per DEC-005'}). Effective: ${cfg.effectiveDate}. Fill bracketed placeholders before publishing.`, '', page.lead, ''];
  if (page.glance) {
    lines.push('## At a glance', '');
    for (const item of page.glance) lines.push(`- ${formatInline(item, 'md', cfg)}`);
    lines.push('');
  }
  if (page.contacts) {
    lines.push('## Contact channels', '');
    for (const [name, kind, text] of page.contacts) lines.push(`- **${name}:** ${addrMd(cfg[`${kind}Email`])} — ${text}`);
    lines.push('');
  }
  if (page.faqs) {
    lines.push('## Frequently asked questions', '');
    for (const [q, a] of page.faqs) lines.push(`### ${q}`, '', formatInline(a, 'md', cfg), '');
  }
  for (const sec of page.sections ?? []) {
    lines.push(`## ${sec.heading}`, '');
    for (const [kind, content] of sec.blocks) {
      if (kind === 'p') lines.push(formatInline(content, 'md', cfg), '');
      else if (kind === 'ul') { for (const item of content) lines.push(`- ${formatInline(item, 'md', cfg)}`); lines.push(''); }
      else if (kind === 'ol') { content.forEach((item, i) => lines.push(`${i + 1}. ${formatInline(item, 'md', cfg)}`)); lines.push(''); }
      else if (kind.startsWith('callout')) lines.push(`> ${formatInline(content, 'md', cfg)}`, '');
    }
  }
  return lines.join('\n');
}

function verify(outputs, companion) {
  for (const [name, text] of Object.entries(outputs)) {
    if (!companion) {
      const leak = text.match(/\bPC\b|\bNAS\b|\bcompanion\b|D:\\/i);
      if (leak) throw new Error(`Drive-only guard failed in ${name}: found "${leak[0]}"`);
    }
    if (name.endsWith('.html')) {
      if (/<script\b|\bstyle\s*=/i.test(text)) throw new Error(`CSP violation in ${name}: inline style or script found`);
    }
  }
  const privacy = outputs['site/privacy.html'];
  if (!privacy.includes('Google API Services User Data Policy') || !privacy.includes('https://developers.google.com/terms/api-services-user-data-policy') || !privacy.includes('Limited Use')) {
    throw new Error('Privacy Policy is missing the required Google Limited Use disclosure');
  }
  const terms = outputs['site/terms.html'];
  if (!terms.includes('$2.99') || !terms.includes('no free trial') || !terms.includes('Paid through') || !terms.includes('My Apps')) {
    throw new Error('Terms of Service is missing required pricing/billing disclosures');
  }
  const del = outputs['site/delete-data.html'];
  if (!del.includes('Deleting your Everkeep account does not cancel billing')) {
    throw new Error('Delete Data page is missing required billing cancellation warning');
  }
  const sup = outputs['site/support.html'];
  if (!sup.includes('abuse@') || !sup.includes('24 hours') || !sup.includes('5 business days')) {
    throw new Error('Support page is missing abuse channel or Ring SLA response times');
  }
}

function build(companion, write) {
  const { cfg, pages } = pagesFor({ companion });
  const outputs = {};
  for (const page of pages) {
    outputs[`${page.slug}.md`] = renderMd(page, cfg);
    outputs[`site/${page.slug}.html`] = renderHtml(page, cfg);
  }
  verify(outputs, companion);
  if (write) {
    mkdirSync(new URL('site/', import.meta.url), { recursive: true });
    for (const [file, text] of Object.entries(outputs)) writeFileSync(new URL(file, import.meta.url), text);
  }
  return Object.keys(outputs).length;
}

const args = new Set(argv.slice(2));
if (args.has('--check')) {
  const driveCount = build(false, false);
  const pcCount = build(true, false);
  log(`Verified Drive-only (${driveCount} files) and PC/NAS (${pcCount} files) public-page builds.`);
} else {
  const companion = args.has('--companion');
  const count = build(companion, true);
  log(`Wrote ${count} public-page files (${companion ? 'PC/NAS + Google Drive' : 'Google Drive only'}).`);
}
