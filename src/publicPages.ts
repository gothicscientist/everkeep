/**
 * The public pages that Ring and Google require: /privacy, /terms, /delete-data and /support.
 * The words are Board 004's. `docs/public-pages/*.md` are copies for reading, kept equal by a test.
 * Markup inside the texts: **bold**, `code`, [email:kind], [page:slug|label], [link:url|label] and
 * [app:path|label], a page of the app itself.
 */
import type { CloudLimits } from './cloud/state.js';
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

/**
 * `pc`: the PC and NAS program is offered. Without it no page mentions one. The same for `cloud`,
 * Everkeep cloud: there we hold the video, so with it these pages must not say that we never do.
 */
export function publicPages(pc: boolean, cloud?: CloudLimits): PublicPage[] {
  /** Places of the customer's own. */
  const own = pc ? 'your Google Drive and your own PC or NAS' : 'your own Google Drive';
  const ownShort = pc ? 'your Google Drive or PC/NAS' : 'your Google Drive';
  const all = pc
    ? 'your Google Drive, your own PC or NAS, or Everkeep cloud'
    : 'your Google Drive or Everkeep cloud';
  const where = cloud ? `the places you choose (${all})` : own;
  const whereShort = cloud ? all : ownShort;
  const days = cloud?.daysAfterPlan;
  const only = <T>(...items: T[]): T[] => (cloud ? items : []);
  /** Said wherever a page tells where the video is. */
  const held =
    'If you choose **Everkeep cloud**, we store your video for you at Amazon Web Services in the United States. It is encrypted there, but it is **not end-to-end encrypted**: our systems can read it, because they save it, play it and put it in your downloads.';
  const straight = `If you choose ${ownShort}, new clips pass through server memory straight there and are not stored on our disk.`;
  const afterPlan = `When your plan ends, Everkeep cloud saves nothing new. We email you the date on which your clips there are deleted, at least ${days} days later, and until then you can download them.`;
  const linkedApps = '[link:https://myaccount.google.com/connections|linked apps page]';
  const logs = 'Encrypted database backups are deleted within 14 days, and server logs after about 14 days.';
  const mark =
    'For up to 14 days we also keep a coded mark of the deletion, so that if we restore a backup, we can delete the account again.';

  const privacy: PublicPage = {
    slug: 'privacy',
    title: 'Privacy Policy',
    lead: 'Plain English about what Everkeep collects, what stays on your side, and how you delete it.',
    glance: [
      cloud
        ? `**You choose where your video is.** ${straight} ${held}`
        : '**No video library on our servers.** New clips pass through server memory straight to ' + where + ' and are not stored on our disk.',
      '**No ads, no data sales, no AI training, no biometrics.** We never build profiles, sell data, run facial recognition, or train AI models on your footage.',
      '**Narrow Google Drive access.** We ask Google only for the files and folders that Everkeep creates, so we cannot see the rest of your Drive.',
      '**Delete anytime.** Delete your account in Settings. If you have one linked Ring account, removing Everkeep in the Ring app under **My Apps** also deletes your Everkeep account.',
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
          ['p', 'We collect only the information needed to save new recordings to ' + where + ', show your archive and offline gaps, and run your account.'],
          ['p', '**From your Ring account, after you link it:**'],
          ['ul', [
            '**Account:** your Ring account identifier, the email address returned by Ring, and the encrypted keys that let Everkeep reach your Ring account (never your Ring password).',
            '**Plan:** your subscription status, and the cameras and locations it covers.',
            '**Each camera and doorbell:** its name and identifier, the identifier of the Ring location it is at (not the address), and the names and identifiers of its camera modules if it has more than one.',
            '**Camera status:** whether it is online, and when it went offline or came back. Also whether motion detection is turned off, and whether its video encryption is on.',
            '**Motion and doorbell events:** the time and identifier, and what Ring says caused it, such as a person, a vehicle or a package.',
            '**New clips:** MP4 files, with sound if your camera records it and **Save sound** is on in Settings. ' + (cloud ? 'They pass through our server memory while they are being saved. We store them only if you choose Everkeep cloud.' : 'They only pass through our server memory while they are being saved.'),
          ]],
          ['p', '**From other places:**'],
          ['ul', [
            '**Google Drive (after you connect it):** the encrypted keys that let Everkeep save to your Drive (never your Google password).',
            '**Files in your Drive:** the names, identifiers, sizes and fingerprints (SHA-256) of files Everkeep creates. We only request `https://www.googleapis.com/auth/drive.file`, so we cannot see or read your other Drive files.',
            ...(pc ? ['**Optional PC or NAS saver (if paired):** a record of the computer (which you can remove), when we last heard from it, whether it can save, and the size and SHA-256 fingerprint of each saved file. It never receives Ring or Google keys.'] : []),
            ...only('**Everkeep cloud (if you choose it):** your clips and the MP4 files you add, their sizes and SHA-256 fingerprints, and how much space you use each month.'),
            '**Incidents you create:** folder names, notes you write on incidents, and external MP4 files you manually add (`Added by you`, stored in ' + whereShort + ') with the camera name, date and time you enter.',
            '**Your settings and messages:** your time zone, your sound choice, how long to keep clips, your email alert choices and the alerts we sent, and messages you send to support or abuse channels.',
            '**Your email (if Ring does not share it):** if we don\'t have your email and Ring doesn\'t share it, we ask for it and confirm it with a code before linking.',
            '**Sign-in records:** your email address, sign-in times, and codes stored in a scrambled form that cannot be read back. We also use your internet (IP) address briefly to limit repeated sign-in requests.',
            '**Service records and logs:** recent Ring message numbers kept briefly so no clip saves twice, plus server logs with your Ring account number and failed-request IP addresses (never your email, clips, notes or sign-in codes).',
            '**On your device:** one cookie keeps you signed in for up to 30 days, and your browser remembers which notices you closed. We use no advertising or tracking cookies.',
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
            'Send sign-in codes, and the emails you can turn off in Settings: once when your first clip is saved, when saving stops, once when a camera you add is not in your plan, when a camera goes offline or comes back, and a monthly summary.' + (cloud ? ' If you use Everkeep cloud, we also email you when most of the month\'s space is used, and when your plan has ended and your clips there will be deleted.' : ''),
            'Count totals, such as how many customers saved a clip, to improve Everkeep. The totals name nobody.',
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
            '**Amazon Web Services (AWS, US):** server hosting, encrypted database storage and backups, the key that locks our access to your Ring and Google accounts, and email delivery.' + (cloud ? ' If you choose Everkeep cloud, also the storage of your video.' : ''),
            '**Google LLC (Google Drive API):** uploads clips and incident files directly into your own Drive at your direction.',
            '**Cloudflare, Inc. and Google LLC (Gmail):** when you email us, Cloudflare forwards your message and Gmail holds it.',
            '**Ring / Amazon:** handles account linking, sends us camera and event information, and bills you. Everkeep never receives or stores your payment card.',
          ]],
          ['p', 'We do not embed third-party ad trackers inside the Everkeep app. We may disclose information if required by valid legal process or to protect against fraud or harm.'],
        ],
      },
      {
        heading: '6. Security and retention',
        blocks: [
          ['ul', [
            cloud
              ? `**Where your video is:** ${straight} ${held}`
              : '**No video library on our servers:** clips pass through memory straight to ' + where + ' and are not stored on our disk.',
            ...only(
              '**Who can open video in Everkeep cloud:** only you, signed in. A link to a clip works for a few minutes. Nobody at Everkeep watches your clips unless you give explicit agreement for a specific support request, or it is required for security or by law.',
              `**How long Everkeep cloud keeps video:** while your plan runs, or for the time you choose under **Keep clips**. ${afterPlan} When you delete a clip, everything in Everkeep cloud or your account, we delete the video with every copy and show you a page that confirms it. We keep a record that a deletion was asked for and done. It does not say whose it was.`,
            ),
            '**Encryption:** connections are encrypted (HTTPS). The keys to your Ring and Google accounts are stored encrypted, and the database and its backups are encrypted too.',
            '**How long we keep it:** we keep your account information while your account is active. When you delete it, it is gone from our database at once. ' + logs + ' ' + mark,
            '**Messages you send us:** we delete support messages within 12 months after your case is closed.',
          ]],
        ],
      },
      {
        heading: '7. Your choices, consent withdrawal, and deletion',
        blocks: [
          ['p', 'You can withdraw consent or delete your Everkeep server data at any time: delete your account in Everkeep (**Settings → Delete my account**), remove Everkeep in the Ring app (**My Apps → Everkeep**; this deletes the data for that Ring account, and your Everkeep account if it was your last linked Ring account), end Drive access on your Google Account\'s ' + linkedApps + ', or email [email:privacy]. See our [page:delete-data|Data Deletion Instructions] for step-by-step details.'],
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
      '**Starts with new clips.** Everkeep saves new motion and doorbell clips recorded after you link, with sound if your camera records it.',
      '**Your files stay yours.** Clips saved to ' + own + ' are plain MP4 files that remain yours even if you cancel.' + (cloud ? ` Clips in Everkeep cloud can be downloaded for at least ${days} days after your plan ends, and are then deleted.` : ''),
      '**Not an emergency service.** Everkeep is a backup and documentation tool, not a monitored alarm or safety system.',
    ],
    sections: [
      {
        heading: '1. What Everkeep does and key limits',
        blocks: [
          ['p', 'These Terms govern your use of Everkeep, provided by **{{company}}**, {{address}}. By linking your Ring account or using Everkeep, you agree to these Terms and our [page:privacy|Privacy Policy].'],
          ['ul', [
            '**New clips only:** Everkeep saves new motion and doorbell recordings created after you link and subscribe. It cannot fetch older clips recorded before linking or clips already deleted by Ring.',
            '**Depends on Ring recording:** Everkeep does not perform continuous 24/7 recording. Availability depends on your cameras being online, motion/doorbell events occurring, and your active Ring Protect plan.',
            '**Encrypted cameras excluded:** Everkeep cannot save a camera while Ring end-to-end encryption or TAKE ("Throw Away the Key Encryption") is on for it. Both are settings in the Ring app that stop other apps from reading the video.',
            '**Sound:** clips include sound only if your camera records it and Ring provides it. You can turn sound off in Settings, for clips saved from then on.',
            '**Ring watermark and clear records:** Ring puts its watermark on every clip it gives to apps like Everkeep, and we cannot remove it. Everkeep\'s case export and summary PDF provide a **clear record** for your own reference or sharing; Everkeep does not give legal advice and does not guarantee admissibility in any proceeding.',
          ]],
        ],
      },
      {
        heading: '2. Pricing, Ring billing, and cancellation',
        blocks: [
          ['ul', [
            '**Price:** Everkeep costs **$2.99 per covered camera or doorbell, per month**, with **no free trial**. Billing begins when you subscribe.',
            '**Billed by Ring:** Ring handles your subscription and your payment method. Everkeep never sees your card details.',
            '**Manage or cancel:** add cameras, remove cameras, or cancel anytime in the Ring app under **My Apps → Everkeep**. Everkeep cannot cancel or change your Ring subscription on your behalf.',
            '**Access after cancellation:** if you cancel, Everkeep continues working through your **Paid through** date shown in Settings. Files already saved to ' + own + ' remain yours.' + (cloud ? ` ${afterPlan}` : ''),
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
            '**Storage space:** you are responsible for keeping enough free space and an active connection in ' + ownShort + '.',
            ...only(`**Space in Everkeep cloud:** up to ${(cloud?.bytesPerCamera ?? 0) / 1e9} GB of new video a month for each camera in your plan, shared by all your cameras. We email you when most of it is used. Over the limit, doorbell presses are still saved. Other clips are listed as **Monthly space used**, and you can save them yourself while Ring still has them. Nothing that is saved is deleted because of this limit.`),
            '**Keep clips:** Everkeep keeps your saved clips unless you choose a shorter time under **Keep clips** in Settings. Then it moves older clips to the trash in your Google Drive' + (pc ? ' and deletes them from your PC or NAS' : '') + (cloud ? ', and deletes them from Everkeep cloud' : '') + '. Clips in an incident, and files that you moved, renamed or changed, stay.',
            '**Lawful use and notice:** you must own or have authorization for every camera you link. If you use cameras in a workplace, rental, or shared space, you are responsible for giving any notices and obtaining any consents required by local, state, or federal law. This includes laws on recording sound.',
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
      '**Fastest way:** open Everkeep → **Settings → Delete my account**. Your account is deleted from our database at once.',
      '**Also cancel billing in Ring:** deleting your Everkeep account does **not** cancel your Ring subscription. Cancel in Ring `My Apps`.',
      '**Your MP4 files stay safe:** clips already saved in ' + own + ' stay there unless you also choose to move the `Everkeep` folder in your Drive to the trash.',
      ...only('**Except in Everkeep cloud:** clips there are deleted with your account. Download the ones you want to keep first.'),
    ],
    sections: [
      {
        heading: '1. Delete your account inside Everkeep',
        blocks: [
          ['ol', [
            'Sign in to Everkeep and open **Settings**.',
            'Choose **[app:/account/delete|Delete my account]**, tick **Delete my Everkeep account**, then press **Delete my account**.',
            'Everkeep stops saving at once and deletes your account, camera list, clip list, offline history, incident notes, and the keys to your Ring and Google accounts from our database. Then you see a confirmation.' + (cloud ? ' If you had video in Everkeep cloud, it has a link to a page that shows when that video is deleted.' : ''),
          ]],
          ...only<Block>(['p', 'You can also delete video from Everkeep cloud and keep your account: one clip, or everything there at once. Either way you get a page that shows when it is done.']),
          ['callout:warn', '**Deleting your Everkeep account does not cancel billing.** Only Ring can stop your subscription and remove the app from your Ring account. To stop future $2.99/camera/month charges, open the Ring app → **My Apps** → **Everkeep** → cancel and remove the app.'],
        ],
      },
      {
        heading: '2. Remove Everkeep from the Ring app',
        blocks: [
          ['p', 'If you remove Everkeep in Ring **My Apps** first, Ring ends our access to that Ring account and tells Everkeep automatically. When we get that message, we delete the data for that Ring account. If it was your last linked Ring account, we delete your Everkeep account too.' + (cloud ? ' Video of that Ring account in Everkeep cloud is deleted as well.' : '')],
        ],
      },
      {
        heading: '3. Request deletion by email (if you cannot sign in)',
        blocks: [
          ['p', 'Email [email:privacy] from the email address linked to your Ring account with the subject **Delete my Everkeep data**. After verifying ownership, we delete your account data and send confirmation within 5 business days.'],
        ],
      },
      {
        heading: '4. What happens to your saved clips and Google access',
        blocks: [
          ['ul', [
            '**Saved clips:** your clips stay in your Google Drive unless you also tick the box that moves the `Everkeep` folder to the trash. Google empties the trash after 30 days.' + (pc ? ' Clips on your PC or NAS stay there.' : ''),
            ...only('**Everkeep cloud:** we delete the video there with every copy and every unfinished upload. This starts at once and goes on until nothing is left, also if our server restarts.'),
            '**Google Drive access:** we ask Google to end our access. Other Ring accounts using the same Google login also lose Drive access. To check, open your Google Account\'s ' + linkedApps + '. If Everkeep is still there, choose it, then **See details** and **Remove access**.',
            '**Backups and logs:** ' + logs + ' ' + mark + ' The log line for your deletion shows when it happened, not whose account it was.',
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
      ['Customer Support', 'support', 'Help with setup, Drive connection, missing clips, or billing questions. We reply within 1 to 5 business days, or within 24 hours if no clips are being saved or someone else may be using your account.'],
      ['Privacy & Deletion', 'privacy', 'Questions about your data, consent withdrawal, or deleting an account when you cannot sign in.'],
      ['Report Abuse', 'abuse', 'Public channel for customers or anyone in the general public to report misuse or abuse of Everkeep.'],
    ],
    faqs: [
      ['Does Everkeep save older clips from before I signed up?', 'No. Ring only lets apps like Everkeep download new motion and doorbell clips recorded after you link your account. Everkeep cannot recover older history or deleted clips.'],
      ['Why is one of my cameras not saving clips?', 'Check two things: first, confirm the camera is included in your $2.99/camera/month plan in the Ring app under My Apps → Everkeep. Second, check in the Ring app whether end-to-end encryption or TAKE ("Throw Away the Key Encryption") is on for that camera. Everkeep cannot read encrypted video, and a camera with end-to-end encryption does not appear in Everkeep at all. Turn off end-to-end encryption or pause TAKE, and new clips can be saved.'],
      ['How do I add another camera or cancel my subscription?', 'Open the Ring app → My Apps → Everkeep. You can add or remove cameras or cancel anytime. After cancelling, Everkeep keeps working through your Paid through date, and files already in ' + ownShort + ' stay yours.' + (cloud ? ` ${afterPlan}` : '')],
      ['Do saved clips include audio?', 'Yes, if your camera records it, which you choose in the Ring app. To save new clips without sound, turn off Save sound in Settings.'],
      ['Why is there a Ring watermark on my saved clips?', 'Ring adds it (its logo, the camera\'s ID, the app\'s name and the time) to every clip it gives to apps like Everkeep. We cannot remove it.'],
      ['What happens if Google Drive is full or disconnected?', 'Everkeep pauses saving, shows a notice in the app, and emails you unless you turned that email off. Once you free up space or reconnect Drive, new clips start saving again.'],
      ['Can Everkeep remove old clips for me?', 'Yes. Choose 1 year, 6 months or 3 months under Keep clips in Settings. Older clips then go to the trash in Google Drive' + (pc ? ' and are deleted from your PC or NAS, if the program there is up to date' : '') + (cloud ? ', and are deleted from Everkeep cloud' : '') + '. Clips in an incident stay. Google empties the trash after 30 days, and only then is the space free. To free it sooner, empty the trash in Google Drive.'],
      ['Where do my videos live?', cloud ? `In ${where}, as plain playable MP4 files. ${straight} ${held}` : 'Directly in ' + where + ' as plain playable MP4 files. Everkeep does not keep a video library on our servers.'],
      ['How do I delete my Everkeep account and data?', 'Go to Settings → Delete my account in Everkeep, then cancel billing in Ring My Apps. Full steps are on our [page:delete-data|Data Deletion Instructions] page.'],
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

/** `app`: the app itself is running. Without it, links to its pages are plain words. */
export function renderPublicPage(page: PublicPage, company: CompanyDetails, app: boolean): string {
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

  const html = `<!doctype html>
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
  return html.replace(/\[app:([^|]+)\|([^\]]+)\]/g, app ? '<a href="$1">$2</a>' : '$2');
}
