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

// ---- Clips ----
const CLIPS = [
  ['2:16 PM', 'Driveway', 'Motion, 32 sec', 'On PC, copying to Drive', scene('driveCar')],
  ['2:14 PM', 'Front Door', 'Doorbell, 42 sec', 'PC and Drive', scene('porch', { parcel: true })],
  ['1:40 PM', 'Garage', 'Camera offline until 1:55 PM', 'Not saved', null],
  ['12:38 PM', 'Backyard', 'Motion, 18 sec', 'PC and Drive', scene('patio')],
  ['11:52 AM', 'Driveway', 'Motion, 25 sec', 'PC and Drive', scene('driveCar')],
  ['10:07 AM', 'Backyard', 'Motion, 21 sec', 'PC and Drive', scene('lawn')],
  ['6:21 AM', 'Front Door', 'Motion, 16 sec', 'PC and Drive', scene('porchWide', { night: true })],
];
const thumb = (img) => img ?? '<div class="gap"></div>';
page('clips-desktop', 'Clips', `<div class="desk">${side('Clips')}<main class="clips">
<section class="col"><h1>Clips</h1><p style="margin-top:4px"><span class="dot"></span>Saving normally. Last clip 4 minutes ago.</p>
<div class="dest"><div><h3>This PC</h3><p class="sub">11,418 clips in D:\\Everkeep</p><p class="sub">1.2 TB free</p></div>
<div><h3>Google Drive</h3><p class="sub">11,417 clips, 1 copying now</p><p class="sub">108 GB free</p></div></div>
<div class="filters"><span class="chip">All cameras</span><span class="chip">Any event</span><span class="chip">Any time</span><span class="chip" style="margin-left:auto">Nov 12, 2027</span></div>
${CLIPS.map(([time, cam, event, where, img], i) => `<div class="row${i === 1 ? ' on' : ''}">${thumb(img)}<b>${time}</b><div><b>${cam}</b><p class="sub">${event}</p></div><span class="where${img ? '' : ' warn'}">${where}</span></div>`).join('')}
</section>
<aside class="view"><div class="shot">${scene('porch', { parcel: true })}<span class="play"></span></div>
<h2>Front Door, 2:14 PM</h2><p class="sub">Friday, November 12, 2027</p>
<dl class="facts"><dt>File</dt><dd>14-14-05 Doorbell.mp4</dd><dt>On this PC</dt><dd>D:\\Everkeep\\Front Door\\2027-11-12</dd><dt>In Drive</dt><dd>Everkeep / Front Door / 2027-11-12</dd><dt>Size</dt><dd>8.1 MB, no sound</dd><dt>Kept</dt><dd>Until you delete it</dd></dl>
<div class="acts"><span class="btn main">Download MP4</span><span class="btn">Add to incident</span></div></aside>
</main></div>`);

const clipsPhone = `<div class="ph"><h1>Clips</h1><p class="small" style="margin-top:4px"><span class="dot"></span>Saving normally. Last clip 4 minutes ago.</p>
<div class="dest" style="margin:16px 0;padding:14px 0;gap:16px"><div><h3>PC</h3><p class="small sub">11,418 clips</p></div><div><h3>Google Drive</h3><p class="small sub">11,417 clips, 1 copying</p></div></div>
<div class="filters" style="margin-bottom:12px"><span class="chip">All cameras</span><span class="chip">Any event</span><span class="chip">Nov 12</span></div>
${CLIPS.map(([time, cam, event, , img]) => `<div class="row">${thumb(img)}<div><b>${cam}</b><p class="small ${img ? 'sub' : 'warn'}">${img ? event : 'Not saved, offline'}</p></div><span class="sub">${time}</span></div>`).join('')}
<div class="tabs"><span class="on">Clips</span><span>Incidents</span><span>Settings</span></div></div>`;
page('clips-phone', 'Clips', clipsPhone);

// ---- Incident. Timeline runs 1:30 to 2:30 PM. ----
const at = (min) => `${((min - 90) / 60) * 100}%`;
const lane = (cam, clips, gap) => `<div class="lane"><span>${cam}</span>${clips.map((m) => `<i style="left:${at(m)};width:14px"></i>`).join('')}${gap ? `<i class="no" style="left:${at(gap[0])};width:calc(${at(gap[1])} - ${at(gap[0])})"></i><em style="left:calc(${at(gap[1])} + 12px)">Offline 1:40 to 1:55 PM, nothing saved</em>` : ''}</div>`;
const lanes = (cls = '') => `<div class="lanes ${cls}">${lane('Front Door', [112, 126, 141])}${lane('Driveway', [138])}${lane('Garage', [], [100, 115])}
<div class="axis">${[['1:30 PM', 90], ['1:45', 105], ['2:00', 120], ['2:15', 135], ['2:30', 150]].map(([t, m]) => `<span style="left:${at(m)}">${t}</span>`).join('')}</div></div>`;
const STORY = [
  ['1:52 PM', 'Front Door', 'Parcel arrives.', scene('porch', { parcel: true })],
  ['2:06 PM', 'Front Door', 'Still there.', scene('porch', { parcel: true })],
  ['2:18 PM', 'Driveway', 'White car in the drive.', scene('driveCar')],
  ['2:21 PM', 'Front Door', 'Parcel gone.', scene('porch')],
];
page('incident-desktop', 'Missing parcel', `<div class="desk">${side('Incidents')}<main class="case">
<div class="head"><div><h1>Missing parcel</h1><p class="sub" style="margin-top:4px">Wednesday, November 10, 2027, 1:30 to 2:30 PM</p></div><span class="btn main">Download case</span></div>
${lanes()}
<div class="story">${STORY.map(([t, cam, note, img]) => `<div>${img}<b>${t}, ${cam}</b><p class="sub">${note}</p></div>`).join('')}</div>
<div class="foot"><div><h2>Your note</h2><p>Small brown box, order placed Nov 6. Delivery email says 1:52 PM. I got home at 5:40 PM and it was gone.</p></div>
<div><h2>What you download</h2><div class="files"><span>4 clips as MP4 files</span><span class="sub">31 MB</span><span>One-page summary with times, your notes and the gap</span><span class="sub">PDF</span></div><p class="sub" style="margin-top:16px">You choose who gets it. Everkeep never sends it to anyone.</p></div></div>
</main></div>`);

page('incident-phone', 'Missing parcel', `<div class="ph"><p class="small sub" style="margin-bottom:16px">Incidents</p><h1>Missing parcel</h1><p class="small sub" style="margin-top:4px">Wed, November 10, 2027, 1:30 to 2:30 PM</p>
<div style="margin-top:20px"><div class="row"><div class="gap"></div><div><b>Garage</b><p class="small warn">Offline, nothing saved</p></div><span class="sub">1:40 PM</span></div>${STORY.map(([t, cam, note, img]) => `<div class="row">${img}<div><b>${cam}</b><p class="small sub">${note}</p></div><span class="sub">${t}</span></div>`).join('')}</div>
<div class="sec"><h2>Your note</h2><p class="small" style="margin-top:4px">Delivery email says 1:52 PM. I got home at 5:40 PM and it was gone.</p></div>
<div class="end"><p class="small sub">4 clips and a one-page summary, 31 MB. You choose who gets it.</p><span class="btn main">Download case</span></div></div>`);

// ---- First run ----
const step = (n) => `<div class="step"><span>Step ${n} of 3</span><span>Skip the tour</span></div>`;
const cam = (name, dot, state, cls = '') => `<li><b>${name}</b><span class="small ${cls}"><span class="dot ${dot}"></span>${state}</span></li>`;
const RUN = {
  'first-run-1-linked': ['Linked', `${step(1)}<h1>Your cameras are linked</h1><p class="sub">Everkeep saves new motion and doorbell clips from today on, without sound.</p>
<ul class="cams" style="margin-top:20px">${cam('Front Door', '', 'Online')}${cam('Driveway', '', 'Online')}${cam('Backyard', '', 'Online')}${cam('Garage', 'off', 'Offline')}${cam('Side Gate', 'warn', 'Can’t be saved', 'warn')}</ul>
<p class="small sub" style="margin-top:16px">Garage will start saving when it is back online in the Ring app.</p>
<div class="end"><span class="btn main">Next: check Side Gate</span><span class="txt">Go to dashboard</span></div>`],
  'first-run-2-encryption': ['Encrypted camera', `${step(1)}<h1>Side Gate can’t be saved</h1><p class="sub">Ring video encryption is on, so Everkeep can’t read this camera’s video.</p>
<div class="stack"><div class="opt"><h2>Keep encryption on</h2><p class="small sub">Remove Side Gate from your Everkeep plan in Ring My Apps, so you don’t pay $2.99 a month for it.</p></div>
<div class="opt"><h2>Save this camera instead</h2><p class="small sub">You would have to change encryption in the Ring app. That lowers your privacy protection and can affect your other cameras.</p></div></div>
<p class="small sub" style="margin-top:20px">Either choice is fine, and you can change it later. Everkeep can save your other 4 cameras.</p>
<div class="end"><span class="btn main">Continue with 4 cameras</span><span class="txt">Open Ring My Apps</span></div>`],
  'first-run-3-destination': ['Destination', `${step(2)}<h1>Where should clips go?</h1><p class="sub">Pick one to start. Add the other any time.</p>
<div class="stack"><div class="opt on"><h2>Google Drive</h2><p class="small sub">Set up on this phone. Everkeep can only see the files it creates.</p></div>
<div class="opt"><h2>Windows PC or NAS</h2><p class="small sub">We email you a link to open on that computer. It must be on to receive clips.</p></div></div>
<p class="small sub" style="margin-top:20px">An average home may use about 11 GB a month. A free Google account holds 15 GB in total.</p>
<div class="end"><span class="btn main">Connect Google Drive</span></div>`],
  'first-run-4-first-clip': ['First clip', `${step(3)}<h1>Your first clip is saved</h1><p class="sub">It is a normal MP4 in your Google Drive. It stays there even if you cancel.</p>
<div style="position:relative;margin:24px 0 16px">${scene('porch', { parcel: true })}<span class="play"></span></div>
<b>Front Door, 2:14 PM</b><p class="small sub">Everkeep / Front Door / 2027-03-12</p><p class="small sub">14-14-05 Doorbell.mp4</p>
<div class="end"><span class="btn main">Open in Google Drive</span><span class="txt">See all clips</span></div>`],
  'plan-and-cancel': ['Plan', `<p class="small sub" style="margin-bottom:16px">Settings</p><h1>Your plan</h1>
<ul class="cams" style="margin-top:12px"><li><span>Status</span><b><span class="dot"></span>Active</b></li><li><span>4 cameras at $2.99</span><b>$11.96 a month</b></li><li><span>Renews</span><b>December 12, 2027</b></li></ul>
<div style="margin-top:28px"><h2>Cancel any time</h2><p class="small" style="margin-top:8px">Ring handles billing. Open Ring My Apps in the Ring app and choose Everkeep to change or cancel.</p></div>
<ul class="small" style="display:grid;gap:12px;margin-top:20px;font-size:15px;line-height:20px"><li><b>Your files stay.</b> Everything already on your PC and Drive is yours.</li><li><b>Saving continues</b> until the end of the month you paid for.</li><li><b>Your Ring plan matters.</b> If you cancel it, Ring ends Everkeep too.</li><li><b>Deleting your Everkeep account</b> does not stop Ring’s charge. Cancel in Ring first.</li></ul>
<div class="end"><span class="btn main">Open Ring My Apps</span><span class="txt">Delete Everkeep account</span></div>`],
};
for (const [name, [title, body]] of Object.entries(RUN)) page(name, title, `<div class="ph">${body}</div>`);
page('first-run-sheet', 'First run', `<div class="sheet">${Object.values(RUN).map(([title, body]) => `<figure><figcaption>${title}</figcaption><div class="ph">${body}</div></figure>`).join('')}</div>`);

// ---- Ring Appstore frames ----
const file = (img, name) => `<div style="display:grid;grid-template-columns:208px 1fr;gap:32px;align-items:center">${img}<b style="font-size:42px;line-height:50px;letter-spacing:-.02em">${name}</b></div>`;
const place = (name) => `<p style="font-size:42px;line-height:50px;font-weight:600;letter-spacing:-.03em"><span class="dot"></span>${name}</p>`;
const past = (img, ago, date) => `<div style="display:grid;grid-template-columns:288px 1fr;gap:36px;align-items:center">${img}<div><p style="font-size:46px;line-height:52px;font-weight:600;letter-spacing:-.03em">${ago}</p><p class="sub" style="font-size:30px;line-height:40px">${date}</p></div></div>`;
const samp = '<p class="samp">Sample data</p>';
const FRAMES = {
  'listing-1-own-your-footage': `<div class="fr dark"><h1>Own your<br>Ring footage.</h1>
<div style="position:absolute;left:64px;right:0;top:356px;bottom:0">${scene('porch', { parcel: true }).replace('class="scene"', 'class="scene" style="height:100%;aspect-ratio:auto;border-radius:24px 0 0 0"')}</div>
<div style="position:absolute;left:0;bottom:0;background:#fff;color:var(--ink);padding:30px 44px 34px 64px;border-radius:0 24px 0 0"><p style="font-size:44px;line-height:54px;font-weight:600;letter-spacing:-.03em"><span class="dot"></span>Saved to your PC and Drive</p></div></div>`,
  'listing-2-saves-itself': `<div class="fr"><h1>New clips save themselves.</h1><p>Normal MP4 files, in folders you own.</p>
<div style="background:#fff;border-radius:24px;padding:32px 36px 36px;margin-top:40px"><div style="display:flex;gap:56px;margin-bottom:28px">${place('PC or NAS')}${place('Google Drive')}</div>
<div style="display:grid;gap:20px">${file(scene('porch', { parcel: true }), '14-14-05 Doorbell.mp4')}${file(scene('patio'), '12-38-40 Motion.mp4')}${file(scene('drive'), '11-52-17 Motion.mp4')}</div></div>${samp}</div>`,
  'listing-3-no-expiry': `<div class="fr"><h1>Your copies<br>don’t expire.</h1>
<div style="display:grid;gap:28px;margin-top:52px">${past(scene('porch', { parcel: true }), 'Today', 'Front Door')}${past(scene('patio'), '96 days ago', 'Backyard')}
<p style="display:flex;align-items:center;gap:24px;font-size:28px;line-height:36px;font-weight:600">Ring keeps clips for up to 180 days<span style="flex:1;border-top:3px dashed #8b9690"></span></p>
${past(scene('drive'), '245 days ago', 'Driveway. Still yours.')}</div>${samp}</div>`,
  'listing-4-one-download': `<div class="fr"><h1>The whole incident in one download.</h1>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:44px">${[[scene('porch', { parcel: true }), '1:52 PM'], [scene('porch'), '2:21 PM']].map(([img, t]) => `<div>${img.replace('class="scene"', 'class="scene" style="border-radius:16px;aspect-ratio:11/10"')}<p style="font-size:38px;line-height:44px;font-weight:600;letter-spacing:-.02em;margin-top:16px">${t}</p></div>`).join('')}</div>
<ul style="margin-top:28px;font-size:38px;line-height:52px;letter-spacing:-.02em"><li><span class="dot"></span>Every clip you pick, plus a one-page summary</li><li class="warn"><span class="dot warn"></span>Gaps shown: Garage offline, 1:40 to 1:55 PM</li></ul>${samp}</div>`,
  'listing-5-price-and-limits': `<div class="fr dark"><p style="font-size:220px;line-height:190px;font-weight:600;letter-spacing:-.035em;margin-left:-6px">$2.99</p><p style="font-size:60px;line-height:68px;font-weight:600;letter-spacing:-.035em;margin-top:28px">per camera, per month</p>
<p style="font-size:36px;line-height:48px;color:var(--brand-2);margin-top:20px">Billed by Ring from day one. No free trial.<br>Cancel any time in Ring My Apps and keep your files.</p>
<div style="position:absolute;left:0;right:0;bottom:0;background:#fff;color:var(--ink);padding:44px 64px 52px"><p style="font-size:44px;line-height:52px;font-weight:600;letter-spacing:-.03em;margin-bottom:20px">Before you subscribe</p>
<ul style="display:grid;gap:14px;font-size:34px;line-height:44px;letter-spacing:-.01em"><li>Cameras with Ring video encryption (TAKE or end-to-end) can’t be saved.</li><li>Saving starts the day you link. Older clips can’t be added.</li><li>Clips are saved without sound.</li></ul></div></div>`,
};
for (const [name, body] of Object.entries(FRAMES)) page(name, 'Ring Appstore frame', body);
page('listing-sheet', 'Ring Appstore frames', `<div class="sheetrow">${Object.values(FRAMES).join('')}</div>`);
page('listing-thumbnails', 'Frames at store size', `<div class="sheetrow" style="gap:12px;padding:24px">${Object.values(FRAMES).map((f) => `<div style="width:171px;height:171px;overflow:hidden;border-radius:12px"><div style="zoom:.167">${f}</div></div>`).join('')}</div>`);
