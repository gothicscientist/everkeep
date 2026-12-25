/**
 * The public pages that Ring and Google require: /privacy, /terms, /delete-data and /support.
 * The words are Board 004's. `docs/public-pages/*.md` are copies for reading, kept equal by a test.
 * Markup inside the texts: **bold**, `code`, [email:kind], [page:slug|label], [link:url|label].
 */
import type { CompanyDetails } from './config.js';
import { escapeHtml } from './html.js';
import { auroraIconSvg } from './ui/pine.js';

type Block = ['p' | 'callout' | 'callout:warn', string] | ['ul' | 'ol', string[]];
type EmailKind = 'support' | 'privacy' | 'abuse';

export interface PublicPage {
  slug: string;
  title: string;
  lead: string;
  glance?: string[];
  contacts?: [name: string, kind: EmailKind, text: string][];
  faqs?: [question: string, answer: string][];
  sections: { heading: string; blocks: Block[] }[];
}

const NAV = [
  ['privacy', 'Privacy'],
  ['terms', 'Terms'],
  ['delete-data', 'Delete data'],
  ['support', 'Support'],
];

/** `pc`: the PC and NAS program is offered. Without it no page mentions one. */
export function publicPages(pc: boolean): PublicPage[] {
  const where = pc ? 'your Google Drive and your own PC or NAS' : 'your own Google Drive';
  const whereShort = pc ? 'your Google Drive or PC/NAS' : 'your Google Drive';

  const privacy: PublicPage = {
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
          ['p', 'Everkeep is operated by **{{company}}**, {{address}} ("Everkeep", "we", "us"), in business since {{since}}. Everkeep is an independent app built for the Ring Appstore and is not owned by or affiliated with Ring or Amazon.'],
          ['p', 'Everkeep is offered in the United States. It is not directed to children under 13, and we do not knowingly collect personal information from children under 13.'],
        ],
      },
      {
        heading: '2. Information we collect',
        blocks: [
          ['p', 'We collect only the information needed to save new recordings to ' + where + ', show your archive and offline gaps, and run your account:'],
          ['ul', [
            '**From your Ring account (after you link):** your Ring account identifier, the email address returned by Ring, linked camera and doorbell names and identifiers, online/offline status, video-encryption status (`e2e_encryption`), motion and doorbell event timestamps, subscription status and covered devices, and new motion or doorbell MP4 recordings (without audio by default) streamed through memory during backup.',
            '**From your Google account (after you connect Drive):** encrypted Google OAuth tokens and the identifiers of the `Everkeep` folder and files created in your Drive. We request only `https://www.googleapis.com/auth/drive.file`, so Everkeep cannot see or read your other Drive files.',
            ...(pc ? ['**From the optional PC or NAS saver (if you pair it):** a revocable device pairing record, last-seen time, and clip file size and SHA-256 hash reported after each save. The desktop saver never receives your Ring or Google login tokens.'] : []),
            '**From you directly:** incident folder names, short notes you write on clips or cases, any external MP4 files you manually add to an incident (`Added by you`, stored in ' + whereShort + '), your time zone, your email alert choices and the alerts we sent, and messages you send to support or abuse channels.',
            '**Security and service records:** sign-in records (email address, times and one-way hashes of codes), short-lived webhook delivery IDs used to prevent duplicate backups, and server logs. The logs can show your Ring account number, but not your email address, clips, notes or sign-in tokens.',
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
            '**Amazon Web Services (AWS, US):** server hosting, encrypted database storage and backups, the key that protects your sign-in tokens (AWS KMS), and email delivery (Amazon SES).',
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
            '**Encryption:** connections use TLS; Ring and Google sign-in tokens are encrypted with a key protected by AWS KMS; the database disk and database backups are encrypted.',
            '**Retention:** we keep your account index while your account is active. Webhook receipt IDs expire automatically. Encrypted database backups are deleted within 14 days, so deleted accounts age out of backups as well. Server logs are deleted after 14 days. Our record of a deletion does not say whose account it was. For up to 14 days we also keep a coded mark of the deletion, so that restoring a backup cannot bring the account back.',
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

  const terms: PublicPage = {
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
          ['p', 'These Terms are governed by the laws of **{{state}}**, USA, without regard to conflict-of-law rules. Questions? Email [email:support].'],
        ],
      },
    ],
  };

  const deleteData: PublicPage = {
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
            'Choose **Delete my account**, tick the box and confirm.',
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
            '**Encrypted backups and logs:** encrypted database backups and server logs are deleted automatically within 14 days. The log line for your deletion shows when it happened, not whose account it was. If we restore a backup in that time, we repeat your deletion.',
          ]],
        ],
      },
    ],
  };

  const support: PublicPage = {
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

  return [privacy, terms, deleteData, support];
}

/** Puts the company's details into a text. */
export function fill(text: string, company: CompanyDetails): string {
  const values: Record<string, string> = {
    company: company.name,
    address: company.address,
    state: company.state,
    since: company.since,
  };
  return text.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const value = values[key];
    if (!value) throw new Error(`Unknown company detail ${key}`);
    return value;
  });
}

function email(kind: string, company: CompanyDetails): string {
  const address = escapeHtml(`${kind}@${company.emailDomain}`);
  // A long domain breaks after the @, not in the middle of a word.
  return `<a href="mailto:${address}">${address.replace('@', '@<wbr>')}</a>`;
}

function inline(text: string, company: CompanyDetails): string {
  return escapeHtml(fill(text, company))
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[email:(support|privacy|abuse)\]/g, (_, kind: string) => email(kind, company))
    .replace(/\[page:([\w-]+)\|([^\]]+)\]/g, '<a href="/$1">$2</a>')
    .replace(/\[link:([^|]+)\|([^\]]+)\]/g, '<a href="$1" rel="noopener noreferrer">$2</a>');
}

function block([kind, content]: Block, company: CompanyDetails): string {
  const items = (wrap: (html: string) => string) =>
    (content as string[]).map((item) => `<li>${wrap(inline(item, company))}</li>`).join('');
  if (kind === 'ul') return `<ul class="bullets">${items((html) => html)}</ul>`;
  if (kind === 'ol') return `<ol class="steps">${items((html) => `<div>${html}</div>`)}</ol>`;
  const text = `<p>${inline(content as string, company)}</p>`;
  if (kind === 'p') return text;
  return `<div class="callout${kind === 'callout:warn' ? ' warn' : ''}">${text}</div>`;
}

const CHEVRON =
  '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

export function renderPublicPage(page: PublicPage, company: CompanyDetails): string {
  const nav = NAV.map(
    ([slug, label]) =>
      `<a href="/${slug}"${slug === page.slug ? ' aria-current="page"' : ''}>${label}</a>`,
  ).join('');
  const effective = new Date(company.effectiveDate).toLocaleDateString('en-US', {
    dateStyle: 'long',
    timeZone: 'UTC',
  });
  const glance = page.glance
    ? `<section class="glance"><h2>At a glance</h2><ul>${page.glance
        .map((item) => `<li><span>${inline(item, company)}</span></li>`)
        .join('')}</ul></section>`
    : '';
  const contacts = page.contacts
    ? `<section class="cards" aria-label="Contact">${page.contacts
        .map(
          ([name, kind, text]) =>
            `<article class="contact"><h2>${escapeHtml(name)}</h2>${email(kind, company)}<p>${escapeHtml(text)}</p></article>`,
        )
        .join('')}</section>`
    : '';
  const faqs = page.faqs
    ? `<section class="faq"><h2>Frequently asked questions</h2>${page.faqs
        .map(
          ([question, answer], index) =>
            `<details${index === 0 ? ' open' : ''}><summary><span>${escapeHtml(question)}</span>${CHEVRON}</summary><p>${inline(answer, company)}</p></details>`,
        )
        .join('')}</section>`
    : '';
  const sections = page.sections
    .map(
      ({ heading, blocks }) =>
        `<section><h2>${escapeHtml(heading)}</h2>${blocks.map((item) => block(item, company)).join('')}</section>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(page.title)} · Everkeep</title>
<link rel="icon" type="image/svg+xml" href="/assets/icon.svg">
<link rel="stylesheet" href="/assets/pine-v4.css">
<link rel="stylesheet" href="/assets/motion.css">
<link rel="stylesheet" href="/assets/public.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="pub-head"><div class="pub-head-in">
  <a class="brand" href="/">${auroraIconSvg('pb')}<span class="word">Everkeep</span></a>
  <nav class="pub-nav" aria-label="Legal and support">${nav}</nav>
</div></header>
<main class="pub-main" id="main">
<div class="pub-title"><h1>${escapeHtml(page.title)}</h1><p class="lead">${escapeHtml(page.lead)}</p><p class="muted">Effective ${effective}</p></div>
${glance}${contacts}${faqs}<article class="doc">${sections}</article>
</main>
<footer class="pub-foot"><p>${escapeHtml(company.name)}, ${escapeHtml(company.address)}. Independent app for the Ring Appstore.</p></footer>
</body>
</html>`;
}
