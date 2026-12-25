// Writes the mockup pages to html/. Run: node build.mjs && node render.mjs
import { URL } from 'node:url';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const out = new URL('./html/', import.meta.url);
mkdirSync(out, { recursive: true });
// Chrome blocks font files on file:// pages, so the font goes into a stylesheet.
const font = readFileSync(new URL('./assets/hanken-grotesk.woff2', import.meta.url)).toString('base64');
writeFileSync(new URL('font.css', out), `@font-face { font-family: "Hanken Grotesk"; src: url("data:font/woff2;base64,${font}") format("woff2"); font-weight: 400 700; }\n`);

// Crops of the source photos, as [file, viewBox]. All 16:9.
const SCENES = {
  porch: ['porch', '330 268 1270 714'],
  porchWide: ['porch-wide', '0 120 1600 900'],
  drive: ['drive', '0 130 1600 900'],
  driveCar: ['drive-car', '420 440 1080 608'],
  patio: ['yard-patio', '0 150 1600 900'],
  lawn: ['yard-lawn', '0 150 1600 900'],
};
// A drawn parcel on the doormat, lit from the right like the photo.
const PARCEL = `<path d="M772 768 L850 790 L806 797 L690 775 L722 757Z" fill="#15130f" opacity=".5" filter="url(#soft)"/>
<g filter="url(#card)"><path d="M772 708 L850 728 L850 790 L772 768Z" fill="#8a6c4b"/><path d="M850 728 L902 711 L902 770 L850 790Z" fill="#c09c72"/>
<path d="M772 708 L826 694 L902 711 L850 728Z" fill="#d3b48c"/><path d="M805 716.500 L858 701 L870 703.700 L817 719.600Z" fill="#e0c9a5"/>
<path d="M805 716.500 L817 719.600 L817 736 L805 733Z" fill="#a08560"/><path d="M864 739 L890 730 L890 750 L864 759.500Z" fill="#ece8df"/>
<path d="M868 744 L880 739.800M868 749 L886 742.700" stroke="#8b867b" stroke-width="1.6"/></g>`;
const scene = (name, { parcel = false, night = false } = {}) => {
  const [file, box] = SCENES[name];
  const extra = parcel ? PARCEL : '';
  return `<svg class="scene${night ? ' night' : ''}" viewBox="${box}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Sample camera view"><defs><filter id="soft"><feGaussianBlur stdDeviation="4"/></filter><filter id="card"><feTurbulence type="fractalNoise" baseFrequency=".5" numOctaves="2" result="n"/><feColorMatrix in="n" values="0 0 0 0 .2  0 0 0 0 .15  0 0 0 0 .1  0 0 0 .35 -.05"/><feComposite in2="SourceGraphic" operator="in" result="g"/><feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="g"/></feMerge><feGaussianBlur stdDeviation=".6"/></filter></defs><image href="../assets/${file}.jpg" width="1600"/>${extra}</svg>`;
};

const doc = (title, body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><link rel="stylesheet" href="font.css"><link rel="stylesheet" href="../app.css"></head><body>${body}</body></html>
`;
const page = (name, title, body) => writeFileSync(new URL(`${name}.html`, out), doc(title, body));
const side = (on) => `<nav class="side"><div class="word">Everkeep</div><ul>${['Clips', 'Incidents', 'Settings']
  .map((item) => `<li${item === on ? ' class="on"' : ''}>${item}</li>`).join('')}</ul></nav>`;

const parcel = { parcel: true };
const phone = (body) => `<div class="ph">${body}</div>`;
const tabs = '<div class="tabs"><span>Clips</span><span>Incidents</span><span class="on">Settings</span></div>';
const back = (to = 'Settings') => `<p class="small sub back">${to}</p>`;
const end = (main, link, note = '') => `<div class="end">${note ? `<p class="small sub">${note}</p>` : ''}<span class="btn main">${main}</span>${link ? `<span class="txt">${link}</span>` : ''}</div>`;
const facts = (rows) => `<ul class="cams" style="margin-top:16px">${rows.map(([k, v, dot]) => `<li><span>${k}</span><b${dot === 'warn' ? ' class="warn"' : ''}>${dot === undefined ? '' : `<span class="dot ${dot}"></span>`}${v}</b></li>`).join('')}</ul>`;
const fix = (steps) => `<ol class="fix">${steps.map((s) => `<li><span>${s}</span></li>`).join('')}</ol>`;

// ---- Settings and email alerts ----
const ALERTS = [
  ['Saving has stopped', 'PC off for a day, Drive disconnected, plan ended', 'Right away'],
  ['Camera offline or encrypted', 'With the times nothing was saved', 'Once a day'],
  ['What was saved', 'Clips, gaps and space left', 'Every week'],
  ['News and tips', 'About Everkeep only', 'Off'],
];
const CAMS = [['Front Door', '', 'Saving'], ['Driveway', '', 'Saving'], ['Backyard', '', 'Saving'], ['Garage', '', 'Saving'], ['Side Gate', 'off', 'Encrypted, not in your plan']];
const links = (...names) => `<div class="links">${names.map((n) => `<span>${n}</span>`).join('')}</div>`;
page('settings-desktop', 'Settings', `<div class="desk">${side('Settings')}<main class="wide"><div class="head"><h1>Settings</h1><span class="btn main">Save changes</span></div>
<div class="cols"><div>
<section class="block"><h2>Where clips go</h2>
<div class="pair"><b>Office PC</b><span><span class="dot"></span>Connected</span></div><p class="sub">D:\\Everkeep</p><p class="sub">11,418 clips, 92 GB used, 1.2 TB free</p>${links('Change folder', 'Disconnect')}
<div class="pair" style="margin-top:24px"><b>Google Drive</b><span><span class="dot"></span>Connected</span></div><p class="sub">Folder “Everkeep”. We can only see files we create.</p><p class="sub">11,417 clips, 1 copying now, 108 GB free</p>${links('Open in Google Drive', 'Disconnect')}</section>
<section class="block"><h2>Cameras</h2>${CAMS.map(([n, d, s]) => `<div class="pair"><b>${n}</b><span class="${d ? 'sub' : ''}"><span class="dot ${d}"></span>${s}</span></div>`).join('')}
<p class="sub" style="margin-top:16px">Add or remove cameras in Ring My Apps, in the Ring app.</p></section></div>
<div><section class="block"><h2>Email alerts</h2>
${ALERTS.map(([n, d, v]) => `<div class="pair" style="margin-top:14px"><div><b>${n}</b><p class="sub">${d}</p></div><span class="chip">${v}</span></div>`).join('')}
<p class="sub" style="margin-top:18px">Sent to sam@example.com. At most one routine email a day.</p></section>
<section class="block"><div class="pair"><h2 style="margin:0">Sound</h2><b>Off</b></div><p class="sub" style="margin-top:8px">Clips are saved without sound. Some states require everyone’s consent before a conversation is recorded.</p></section>
<section class="block"><div class="pair"><h2 style="margin:0">Your plan</h2><b>$11.96 a month</b></div><p class="sub" style="margin-top:8px">4 cameras at $2.99, billed by Ring. Paid through December 12, 2027.</p>${links('Change or cancel in Ring My Apps')}</section>
<section class="block">${links('Activity', 'Help', 'Privacy policy', 'Delete account').replace('margin-top:8px', 'margin:0')}</section></div></div></main></div>`);

const row = (name, value, note, dot) => `<div class="item"><b>${name}</b><span class="${dot === undefined ? 'sub' : ''}">${dot === undefined ? '' : `<span class="dot ${dot}"></span>`}${value}</span>${note ? `<p class="small sub">${note}</p>` : ''}</div>`;
const EVERYDAY = {
  'settings-phone': ['Settings', `<h1 style="margin-bottom:16px">Settings</h1>
${row('Office PC', 'Connected', 'D:\\Everkeep, 1.2 TB free', '')}${row('Google Drive', 'Connected', 'Folder “Everkeep”, 108 GB free', '')}${row('Cameras', '4 saving', 'Side Gate is encrypted and not in your plan')}
${row('Sound', 'Off', 'Clips are saved without sound')}${row('Email alerts', '3 on')}${row('Activity', '2 gaps this week')}${row('Your plan', '$11.96 a month')}${row('Help', '')}${row('Privacy policy', '')}${row('Delete account', '')}${tabs}`],
  'alerts-phone': ['Email alerts', `${back()}<h1>Email alerts</h1><p class="small sub">Sent to sam@example.com. At most one routine email a day.</p>
<div style="margin-top:20px">${ALERTS.map(([n, d, v]) => `<div class="pair" style="padding:16px 0;border-top:1px solid var(--line);margin:0"><div><p><b>${n}</b></p><p class="small sub">${d}</p></div><span class="chip">${v}</span></div>`).join('')}</div>
<p class="small sub" style="margin-top:12px">Each one can be right away, once a day, every week, every month or off. Every email has a one-tap unsubscribe link.</p>${end('Save')}`],
};

// ---- Activity ----
const LOG = [
  ['Friday, November 12', [
    ['2:16 PM', 'Driveway', 'Clip saved, 32 sec', 'On PC, copying to Drive'],
    ['2:14 PM', 'Front Door', 'Clip saved, 42 sec', 'PC and Drive'],
    ['1:55 PM', 'Garage', 'Back online after 15 minutes', 'Saving again'],
    ['1:40 PM', 'Garage', 'Camera went offline', 'Nothing saved until 1:55 PM', 'warn'],
    ['12:38 PM', 'Backyard', 'Clip saved, 18 sec', 'PC and Drive'],
    ['9:02 AM', 'Your account', 'You signed in on Chrome, Windows', ''],
  ]],
  ['Thursday, November 11', [
    ['7:31 PM', 'Office PC', 'Caught up on 23 clips', 'PC and Drive'],
    ['7:28 PM', 'Office PC', 'Back on', ''],
    ['11:04 AM', 'Office PC', 'Turned off or asleep', '23 clips waited for the PC', 'warn'],
  ]],
  ['Wednesday, November 10', [
    ['5:58 PM', 'Your account', 'You downloaded “Missing parcel”', '4 clips and a summary'],
    ['1:55 PM', 'Garage', 'Back online after 15 minutes', 'Saving again'],
    ['1:40 PM', 'Garage', 'Camera went offline', 'Nothing saved until 1:55 PM', 'warn'],
  ]],
];
page('activity-desktop', 'Activity', `<div class="desk">${side('Settings')}<main class="wide"><div class="head"><div><p class="sub back" style="margin-bottom:8px">Settings</p><h1>Activity</h1><p style="margin-top:4px">Last 7 days: 326 clips saved, <span class="warn">2 gaps of 15 minutes</span>.</p></div><span class="btn main">Download log</span></div>
<div class="filters" style="margin:20px 0 0"><span class="chip">Everything</span><span class="chip">All cameras</span><span class="chip">Last 7 days</span></div>
${LOG.map(([day, rows]) => `<p class="day">${day}</p>${rows.map(([t, who, what, res, w]) => `<div class="log"><span class="sub">${t}</span><b>${who}</b><span>${what}</span><span class="res ${w ?? 'sub'}">${res}</span></div>`).join('')}`).join('')}
</main></div>`);
EVERYDAY['activity-phone'] = ['Activity', `${back()}<h1>Activity</h1><p class="small">Last 7 days: 326 clips saved, <span class="warn">2 gaps</span>.</p>
<div class="filters" style="margin:14px 0 0"><span class="chip">Everything</span><span class="chip">All cameras</span></div>
${LOG.slice(0, 2).map(([day, rows], d) => `<p class="day">${day}</p>${rows.filter((_, i) => d || i !== 4).slice(0, d ? 2 : 5).map(([t, who, what, res, w]) => `<div class="item"><b>${who}</b><span class="sub">${t}</span><p class="small ${w ?? 'sub'}">${w ? res : what}</p></div>`).join('')}`).join('')}${tabs}`];

// ---- Help and the replayable tour ----
EVERYDAY['help-phone'] = ['Help', `${back()}<h1 style="margin-bottom:16px">Help</h1>
${row('How Everkeep works', '', 'The one-minute tour, any time')}${row('A camera isn’t saving', '', 'Offline, encrypted, or motion settings')}${row('My PC was off', '', 'What waits, and for how long')}${row('Where are my files?', '', 'Your PC folder and your Google Drive')}${row('Why is there no sound?', '')}${row('Change or cancel my plan', '', 'In Ring My Apps, in the Ring app')}${row('Report misuse', '')}
${end('Email us', '', 'We never ask for your Ring password or a verification code.')}`];
EVERYDAY['how-it-works'] = ['How it works', `${back('Help')}<h1>How Everkeep works</h1>
<ul class="how"><li>${scene('driveCar')}<div><p><b>Ring records a clip</b></p><p class="small sub">When there is motion, or someone rings.</p></div></li>
<li>${scene('porch', parcel)}<div><p><b>Everkeep copies it</b></p><p class="small sub">To your PC, your Google Drive or both, as a normal MP4.</p></div></li>
<li>${scene('patio')}<div><p><b>You use it</b></p><p class="small sub">Find it by camera and time, or put a few in one incident.</p></div></li></ul>
<div class="sec"><h2>Good to know</h2><ul class="small" style="display:grid;gap:10px;margin-top:10px;font-size:15px;line-height:20px"><li>Saving starts the day you link. Older clips can’t be added.</li><li>If a camera is offline, there is no clip to copy. We show you the gap.</li><li>Cameras with Ring video encryption can’t be saved.</li><li>Your files stay with you if you cancel.</li></ul></div>
${end('Go to my clips')}`];

// ---- Empty and problem screens: what is wrong, why it matters, how to fix it ----
const waiting = (n) => `<li><b>${n}</b><span class="small sub"><span class="dot off"></span>Waiting for first clip</span></li>`;
const PROBLEMS = {
  'state-no-clips-yet': ['No clips yet', `<h1>No clips yet</h1><p class="sub">You’re all set. The next time a camera sees motion or someone rings, the clip shows up here.</p>
<ul class="cams" style="margin-top:20px">${['Front Door', 'Driveway', 'Backyard', 'Garage'].map(waiting).join('')}</ul>
<div style="margin-top:24px"><h2>Want to check now?</h2><p class="small" style="margin-top:4px">Ring your doorbell, then come back in a few minutes.</p></div>
<p class="small sub" style="margin-top:20px">Clips from before you linked can’t be added.</p>
<div class="end" style="margin-bottom:20px"><span class="btn main">See how Everkeep works</span></div>${tabs.replace(' class="on"', '').replace('<span>Clips', '<span class="on">Clips').replace('class="tabs"', 'class="tabs" style="margin-top:0"')}`],
  'state-pc-off': ['PC off, will catch up', `${back()}<h1>Office PC is off</h1><p class="sub">23 clips are waiting for it. They are already in your Google Drive.</p>
${facts([['Last seen', 'Today, 11:04 AM'], ['Waiting for the PC', '23 clips', 'warn'], ['Google Drive', 'Saving', '']])}
<div style="margin-top:24px"><h2>Turn the PC on</h2><p style="margin-top:8px">Everkeep copies the waiting clips by itself, oldest first. You don’t have to do anything else.</p></div>
<p class="small sub" style="margin-top:16px">Don’t leave it off for long. We fetch waiting clips from Ring, and Ring keeps them for a limited time, up to 180 days.</p>
${end('Email me when it catches up', 'Set up another computer')}`],
  'state-drive-disconnected': ['Google Drive disconnected', `${back()}<h1>Google Drive is disconnected</h1><p class="sub">Google stopped accepting our copies at 9:20&nbsp;AM. This can happen after a password change.</p>
${facts([['Waiting for Drive', '14 clips', 'warn'], ['Office PC', 'Saving', ''], ['Already in Drive', '11,403 clips']])}
<div style="margin-top:24px"><h2>Connect it again</h2><p style="margin-top:8px">Sign in to the same Google account and leave the Drive permission ticked. The 14 clips copy over by themselves.</p></div>
${end('Reconnect Google Drive', 'Use only my PC')}`],
  'state-encrypted-camera': ['Encryption turned on', `${back('Cameras')}<h1>Backyard has stopped saving</h1><p class="sub">Ring video encryption is on for this camera, so Everkeep can’t read its video.</p>
${facts([['Last saved clip', 'Nov 11, 8:47 PM'], ['Saved so far', '2,106 clips'], ['You still pay', '$2.99 a month', 'warn']])}
<div class="stack" style="margin-top:20px"><div class="opt" style="padding:16px"><h2>Keep encryption on</h2><p class="small sub">Remove Backyard from your Everkeep plan in Ring My Apps. You keep the clips you have.</p></div>
<div class="opt" style="padding:16px"><h2>Save this camera again</h2><p class="small sub">You would turn encryption off in the Ring app. That lowers your privacy protection and can affect other cameras.</p></div></div>
${end('Open Ring My Apps', 'Leave it as it is')}`],
  'state-quiet-camera': ['Camera has gone quiet', `${back('Cameras')}<h1>Nothing from Backyard for 9&nbsp;days</h1><p class="sub">It is online, but Ring has sent us no clips since November 3. If something happens there, it may not be saved.</p>
<div style="margin-top:28px"><h2>Check it in the Ring app</h2>${fix(['Open Backyard, then Device Settings.', 'In Motion Settings, make sure motion recording is on and Smart Alerts isn’t skipping what you want.', 'In Motion Zones, make sure the zone covers the area.'])}</div>
<p class="small sub" style="margin-top:20px">If nothing has moved there, all is well. Everkeep can’t change these settings for you.</p>
${end('Open the Ring app', 'Stop reminding me about Backyard')}`],
  'state-link-failed': ['Linking didn’t finish', `<div class="word" style="margin-bottom:32px">Everkeep</div><h1>We couldn’t finish linking</h1><p class="sub">The link from Ring has expired. Your cameras are not connected yet, so nothing is being saved.</p>
<div style="margin-top:28px"><h2>Start again from the Ring app</h2>${fix(['Open the Ring app and go to Ring My Apps.', 'Choose Everkeep.', 'Open it again to link your cameras.'])}</div>
<p class="small sub" style="margin-top:20px">Linking again is not a new purchase.</p>
${end('Open the Ring app', 'Email us')}`],
};

// ---- Plan and account ----
const ACCOUNT = {
  'plan-paid-through': ['Plan active', `${back()}<h1>Your plan</h1>${facts([['Status', 'Active', ''], ['4 cameras at $2.99', '$11.96 a month'], ['Paid through', 'December 12, 2027']])}
<div style="margin-top:28px"><h2>Change or cancel</h2><p style="margin-top:8px">Ring handles billing. In the Ring app, open Ring My Apps and choose Everkeep.</p></div>
<div style="margin-top:24px"><h2>Already cancelled?</h2><p style="margin-top:8px">Everkeep keeps saving until December 12. Your files stay with you after that.</p></div>
${end('Open Ring My Apps', '', 'Without a new payment, saving stops on December&nbsp;12.')}`],
  'plan-ended': ['Plan ended, saving paused', `${back()}<h1>Saving is paused</h1><p class="sub">Ring told us your Everkeep plan ended today, so new clips are not being saved.</p>
${facts([['New clips', 'Not saved', 'warn'], ['On your PC', '11,418 clips, still yours'], ['In Google Drive', '11,418 clips, still yours']])}
<div style="margin-top:24px"><h2>Why this happens</h2><ul class="small" style="display:grid;gap:8px;margin-top:8px;font-size:15px;line-height:20px"><li>You cancelled Everkeep in Ring My Apps.</li><li>A payment to Ring didn’t go through.</li><li>Your Ring plan was cancelled. That ends Everkeep too, so turn it back on in the Ring app first.</li></ul></div>
${end('Subscribe in the Ring Appstore', 'Open my files in Google Drive', 'Clips recorded while saving is paused may not be added later.')}`],
  'delete-account': ['Delete account', `${back()}<h1>Delete your Everkeep account?</h1>
<div style="margin-top:24px"><h2>Deleted for good</h2><p style="margin-top:6px">Your sign-in, camera list, activity, incident notes and Google Drive connection.</p></div>
<div class="sec"><h2>Not touched</h2><p style="margin-top:6px">Every clip on your PC and in your Google Drive. We leave them alone, and you don’t need us to play them.</p></div>
<div class="sec"><h2 class="warn">Ring keeps charging you</h2><p style="margin-top:6px">Deleting this account doesn’t stop the $11.96 a month. Cancel Everkeep in Ring My Apps first.</p></div>
${end('Open Ring My Apps', 'Delete my account')}`],
  'delete-done': ['Account deleted', `<div class="word" style="margin-bottom:32px">Everkeep</div><h1>Your account is deleted</h1><p class="sub">We removed your account and everything we held about your cameras. We keep only a record that this was done.</p>
${facts([['On your PC', 'D:\\Everkeep'], ['In Google Drive', 'Folder “Everkeep”']])}
<p style="margin-top:20px">Those files are yours, and we no longer have any access to them.</p>
<div style="margin-top:28px"><h2>One thing to check</h2><p style="margin-top:8px">Make sure Everkeep is gone from Ring My Apps, so Ring doesn’t charge you again.</p></div>
${end('Open Ring My Apps', '', 'We sent this confirmation to sam@example.com.')}`],
};
const SHEETS = { 'sheet-everyday': EVERYDAY, 'sheet-problems': PROBLEMS, 'sheet-plan-and-account': ACCOUNT };
for (const [name, set] of Object.entries(SHEETS)) {
  for (const [file, [title, body]] of Object.entries(set)) page(file, title, phone(body));
  page(name, name, `<div class="sheet">${Object.values(set).map(([title, body]) => `<figure><figcaption>${title}</figcaption>${phone(body)}</figure>`).join('')}</div>`);
}

// ---- Icon: a clip resting in an open box. Flat, no text, readable at 50 px. ----
const mark = (bg = '#1b6b48', fg = '#fff', size = 1024) => `<svg class="icon" style="width:${size}px;height:${size}px" viewBox="0 0 1024 1024" role="img" aria-label="Everkeep icon"><rect width="1024" height="1024" fill="${bg}"/><path d="M262 470V694a72 72 0 0 0 72 72H690a72 72 0 0 0 72-72V470" fill="none" stroke="${fg}" stroke-width="88" stroke-linecap="round"/><path d="M422 268 L626 402 L422 536Z" fill="${fg}" stroke="${fg}" stroke-width="56" stroke-linejoin="round"/></svg>`;
page('app-icon', 'App icon', mark());
const icon = (px, extra = '') => `<div style="width:${px}px;height:${px}px;border-radius:${Math.round(px * 0.28)}px;overflow:hidden;flex:none;${extra}">${mark(undefined, undefined, px)}</div>`;

const COVER = `<div class="fr" style="padding:0;background:#fff"><div style="height:600px">${scene('porch', parcel).replace('class="scene"', 'class="scene" style="height:100%;aspect-ratio:auto;border-radius:0"')}</div>
<div style="padding:52px 64px 0"><div style="display:flex;align-items:center;gap:36px">${icon(132)}<p style="font-size:140px;line-height:132px;font-weight:600;letter-spacing:-.045em">Everkeep</p></div>
<p style="font-size:62px;line-height:70px;font-weight:600;letter-spacing:-.035em;margin-top:36px">Your Ring clips, saved<br>to storage you own.</p></div></div>`;
page('cover-image', 'Main image', COVER);

const SHORT = 'Own your Ring footage. New clips save themselves to your PC, NAS or Google Drive as normal MP4 files.';
const card = (cls, px) => `<div class="store ${cls}">${icon(px)}<div><b style="font-size:16px">Everkeep</b><p>${SHORT}</p><span class="cost">$2.99 / mo.</span></div></div>`;
const small = (body) => `<div style="width:171px;height:171px;overflow:hidden;border-radius:12px;flex:none;box-shadow:0 0 0 1px var(--line)"><div style="zoom:.167">${body}</div></div>`;
page('store-size-check', 'Store size check', `<div class="check"><h1 style="margin-bottom:32px">Icon and main image at Ring Appstore sizes</h1>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:40px">
<section><h2>Icon at 50, 54 and 56 px</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:16px"><div class="plate">${icon(50)}${icon(54)}${icon(56)}</div><div class="plate dark">${icon(50)}${icon(54)}${icon(56)}</div></div></section>
<section><h2>Smaller than Ring shows it: 32, 24 and 16 px</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:16px"><div class="plate" style="height:122px">${icon(32)}${icon(24)}${icon(16)}</div><div class="plate dark" style="height:122px">${icon(32)}${icon(24)}${icon(16)}</div></div></section>
<section><h2>Store card, featured and list widths</h2><div class="plate" style="align-items:flex-start;gap:48px;height:236px">${card('', 54)}${card('big', 50)}</div></section>
<section><h2>Main image at 171 px</h2><div class="plate" style="height:236px">${small(COVER)}<p style="max-width:300px" class="sub">Ring’s app page shows gallery images at this size and opens them full screen on a click.</p></div></section></div>
<h2 style="margin:36px 0 20px">Icon, large</h2><div style="display:flex;gap:32px;align-items:center">${icon(220)}${icon(120)}<div style="background:#111;padding:32px;border-radius:12px">${icon(156)}</div></div></div>`);

// ---- Video frames ----
const badge = '<img class="badge" src="../assets/ring-appstore-badge.svg" alt="Available in the Ring Appstore">';
const fill = (img) => img.replace('class="scene"', 'class="scene" style="width:100%;height:100%;aspect-ratio:auto;border-radius:0"');
const say = (h, p = '', foot = '<p class="samp">Sample data</p>') => `<div class="say"><h1>${h}</h1>${p ? `<p>${p}</p>` : ''}${foot}</div>`;
const clip = (img, name, note, cls = 'sub') => `<div class="clip">${img}<div><b>${name}</b><p class="${cls}">${note}</p></div></div>`;
const saved = '<span class="dot"></span>Saved';
const VIDEO = [
  ['video-1-own', `<div class="sb dark">${say('Own your Ring footage.', '', `<div style="margin-top:auto">${badge}</div>`)}<div>${fill(scene('porch', parcel))}</div></div>`,
    '0:00 to 0:05', 'A gloved hand sets down a parcel and presses a real Ring doorbell. No faces.', 'This is your Ring footage. Now you can own it.'],
  ['video-2-saves', `<div class="sb">${say('New clips save themselves.', 'To your PC or NAS, and your Google Drive.')}<div class="show"><p style="font-weight:600;margin-bottom:24px"><span class="dot"></span>Saving normally</p>${clip(scene('porch', parcel), 'Front Door, 2:14 PM', saved, '')}${clip(scene('patio'), 'Backyard, 12:38 PM', saved, '')}${clip(scene('driveCar'), 'Driveway, 11:52 AM', saved, '')}${clip(scene('lawn'), 'Backyard, 10:07 AM', saved, '')}</div></div>`,
    '0:05 to 0:13', 'The clip from shot 1 appears at the top of the list. Its dot turns green.', 'Everkeep saves new motion and doorbell clips by itself, to your own computer and your Google Drive.'],
  ['video-3-mp4', `<div class="sb">${say('Normal MP4 files.', 'In folders you can open yourself.')}<div class="show"><p class="sub">Everkeep / Front Door</p><p style="font-weight:600;font-size:52px;line-height:64px;margin:4px 0 20px">2027-11-12</p>${clip(scene('porch', parcel), '14-14-05 Doorbell.mp4', '8.1 MB')}${clip(scene('porchWide'), '09-26-48 Motion.mp4', '5.4 MB')}${clip(scene('porchWide', { night: true }), '06-21-30 Motion.mp4', '3.2 MB')}</div></div>`,
    '0:13 to 0:19', 'Open the folder. Double-click the file. It plays.', 'They’re normal MP4 files, in folders you can open yourself.'],
  ['video-4-no-expiry', `<div class="sb">${say('Your copies don’t expire.')}<div class="show">${clip(scene('porch', parcel), 'Today', 'Front Door')}${clip(scene('patio'), '96 days ago', 'Backyard')}<p style="display:flex;align-items:center;gap:32px;margin:36px 0;font-weight:600">Ring keeps clips for up to 180 days<span style="flex:1;border-top:4px dashed #8b9690"></span></p>${clip(scene('driveCar'), '245 days ago', 'Driveway. Still yours.')}</div></div>`,
    '0:19 to 0:26', 'Scroll back through the dates, past the 180-day line. Open the old clip.', 'Ring keeps clips for up to 180 days. Your copies don’t expire.'],
  ['video-5-incident', `<div class="sb">${say('The whole incident in one download.')}<div class="show" style="padding-top:64px"><p style="font-weight:600;font-size:52px;line-height:64px;margin-bottom:24px">Missing parcel</p><div style="display:grid;grid-template-columns:1fr 1fr;gap:28px 40px">${[[scene('porch', parcel), '1:52 PM', 'Parcel arrives'], ['<div class="gap" style="height:auto;aspect-ratio:16/9"></div>', '1:40 PM', 'Garage offline', 'warn'], [scene('driveCar'), '2:18 PM', 'White car'], [scene('porch'), '2:21 PM', 'Parcel gone']].sort((a, b) => a[1].localeCompare(b[1])).map(([img, t, n, w]) => `<div>${img}<p style="margin-top:14px"><b>${t}</b> <span class="${w ?? 'sub'}">${n}</span></p></div>`).join('')}</div>
<span class="btn main" style="height:96px;font-size:40px;padding:0 48px;border-radius:20px;margin-top:36px">Download case</span></div></div>`,
    '0:26 to 0:35', 'Pick clips, type a note, press Download case. Hold on the amber gap for one second.', 'When something happens, pick the clips, add a note and download them together. Gaps are shown too.'],
  ['video-6-price', `<div class="sb dark" style="grid-template-columns:1fr 860px"><div class="say"><p style="font-size:260px;line-height:220px;font-weight:600;letter-spacing:-.04em;margin-left:-8px">$2.99</p><p style="font-size:60px;line-height:68px;font-weight:600;letter-spacing:-.035em;margin-top:36px">per camera, per month</p><p style="color:var(--brand-2);margin-top:28px">Cancel any time in Ring.<br>Keep your files.</p></div><div class="show" style="padding-top:112px"><p style="font-size:56px;line-height:64px;font-weight:600;letter-spacing:-.03em;margin-bottom:44px">Before you subscribe</p><ul style="display:grid;gap:36px;font-size:44px;line-height:56px;letter-spacing:-.015em"><li>Ring bills you from day one. There is no free trial.</li><li>Cameras with Ring video encryption can’t be saved.</li><li>Saving starts the day you link. Older clips can’t be added.</li><li>Clips are saved without sound.</li></ul></div></div>`,
    '0:35 to 0:43', 'Still frame. The four limits stay up for the full eight seconds.', 'It’s two ninety-nine per camera, per month, billed by Ring. Cancel any time and keep your files.'],
  ['video-7-close', `<div class="sb" style="grid-template-columns:1fr;background:#fff"><div style="display:flex;flex-direction:column;justify-content:center;padding:0 160px"><div style="display:flex;align-items:center;gap:56px">${icon(220)}<p style="font-size:200px;line-height:220px;font-weight:600;letter-spacing:-.045em">Everkeep</p></div><p style="font-size:64px;line-height:76px;font-weight:600;letter-spacing:-.03em;margin:56px 0 72px">Your Ring clips, saved to storage you own.</p>${badge}</div></div>`,
    '0:43 to 0:48', 'Still frame with the Ring Appstore badge, unmodified and not animated.', 'Everkeep. Available in the Ring Appstore.'],
];
for (const [name, body] of VIDEO) page(name, 'Video frame', body);
page('video-storyboard', 'Video storyboard', `<div class="board"><h1 style="font-size:48px;line-height:56px">Everkeep video, 48 seconds</h1><div class="grid">${VIDEO.map(([, body, time, action, voice], i) => `<div><div class="mini">${body}</div><h2>${i + 1}. ${time}</h2><p class="sub">${action}</p><p>“${voice}”</p></div>`).join('')}
<div><h2>How to film it</h2><p>1920 × 1080, 30 frames a second. Calm voice, captions always on, in the left panel under the headline.</p><p>Record the screens from the working app with our own test cameras. Straight cuts only.</p><p>No faces, house numbers, number plates or other companies’ logos.</p></div></div></div>`);

// Captions for the finished video, from the same script.
const stamp = (t) => `00:0${t.replace(/^(\d):/, '$1:')},000`;
writeFileSync(new URL('everkeep-video.srt', import.meta.url), VIDEO.map(([, , time, , voice], i) => {
  const [from, to] = time.split(' to ');
  return `${i + 1}\n${stamp(from)} --> ${stamp(to)}\n${voice}\n`;
}).join('\n'));
