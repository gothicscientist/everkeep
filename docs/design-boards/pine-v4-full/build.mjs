// Writes the everyday screens, store pictures and video frames to html/. Run: node build.mjs && node render.mjs
import { URL } from 'node:url';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { icon, pineFlat } from '../pine-v4/pine.mjs';
import { land } from '../pine-v4/land.mjs';
import { clip, ico, live, scene, tick } from '../pine-v4/parts.mjs';
import { btn, card, clipsDesktop, clipsPhone, fonts, GAP, lane, parcel, phone, pickHome, pill, savesItself, side, STORY, tabs } from '../pine-v4/build.mjs';

const out = new URL('./html/', import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL('font.css', out), fonts);
const page = (name, title, body) => writeFileSync(new URL(`${name}.html`, out), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><link rel="stylesheet" href="font.css"><link rel="stylesheet" href="../../pine-v4/app.css"><link rel="stylesheet" href="../extra.css"></head><body>${body.replaceAll('href="../assets/', 'href="../../pine-v4/assets/')}</body></html>
`);

const art = (name, tone = '', size = 44) => `<span class="art ${tone}" style="width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.29)}px">${ico(name, `width:${Math.round(size * 0.54)}px;height:${Math.round(size * 0.54)}px`)}</span>`;
const next = `<span class="sub">${ico('next')}</span>`;
const back = (to) => `<span class="back">${ico('back')}${to}</span>`;
const rows = (...items) => `<ul class="rows">${items.join('')}</ul>`;
/** A line in a list: icon, name, small print, value, and a check or cross. */
const row = (name, { pic, tone, note, value = '', bad = false, mark, end = '' } = {}) => `<li>${pic ? art(pic, tone, 38) : ''}<div><b>${name}</b>${note ? `<p class="${bad ? 'bad' : 'sub'}">${note}</p>` : ''}</div>${value ? `<span class="${bad ? 'bad' : 'sub'}">${value}</span>` : ''}${mark === undefined ? '' : tick(mark)}${end}</li>`;
// FROM picks a stretch of hills that stays behind the small pines.
const FROM = 1140;
// The aurora means "saving". Pass saving: false and it goes dark.
const sky = (h, { saving = true, kind = 'night', x = 195, scale = h / 300, moonX = x + 58 } = {}) => land({ w: 390, h, sky: kind, moon: [moonX, h * 0.34, h * 0.145], horizon: h * 0.8, grovesize: 38, from: FROM, tree: { x, y: h * 0.93, scale }, ...(saving ? {} : { glow: [x, 0] }) });
const top = (h, options = {}) => `<div class="top" style="height:${h}px">${sky(h, options)}${options.back ? back(options.back) : ''}${options.inside ?? ''}</div>`;
const state = ({ h = 236, title, line, body = '', main, link, linkBad = false, ...options }) => `${top(h, options)}<div class="pad" style="padding-top:24px"><h1>${title}</h1>${line ? `<p class="sub" style="margin-top:6px">${line}</p>` : ''}<div style="margin-top:20px">${body}</div></div>
<div class="end">${main ? btn(main) : ''}${link ? `<span class="txt"${linkBad ? ' style="color:var(--ember)"' : ''}>${link}</span>` : ''}</div>`;

// Screens marked (pc) are drawn twice: with a PC or NAS, and for Google Drive alone. Google Drive alone is what ships until Ring approves the PC program.

// ---- Settings ----
const ALERTS = [
  ['Saving stopped', 'bell', 'Right away', 'Sent the moment it happens'],
  ['Camera offline', 'camera', 'Daily', 'With the times it missed'],
  ['Your week', 'activity', 'Fridays', 'Clips saved and space left'],
  ['Tips', 'mail', 'Off', 'News about Everkeep'],
];
const chip = (value) => `<span class="chip${value === 'Off' ? ' off' : ''}">${value}</span>`;
const home = (pic, tone, name, where, full, free, mark) => `<div class="panel"><div style="display:flex;align-items:center;gap:16px">${art(pic, tone, 60)}<div style="flex:1"><h2>${name}</h2><p class="sub">${where}</p></div>${tick(mark)}</div><div class="space" style="margin:20px 0 10px"><i style="width:${full}%"></i></div><div class="head"><b>${free}</b><span class="link">Change</span></div></div>`;
const LOCKED = `<div style="width:100%;aspect-ratio:16/9;display:grid;place-items:center;background:linear-gradient(#f3bd7c,#c9773a);color:#4c230d">${ico('lock', 'width:40px;height:40px')}</div>`;
const locked = (name) => clip(LOCKED, name, 'Encrypted').replace(tick(''), '');
const settingsDesktop = (pc) => `<div class="desk">${side('Settings')}<main class="main" style="padding:30px 40px 0"><h1>Settings</h1>
<div style="display:grid;grid-template-columns:1fr 372px;gap:32px;margin-top:20px"><div>
<div style="display:grid;grid-template-columns:${pc ? '1fr 1fr' : '1fr'};gap:18px">${pc ? home('pc', 'gold', 'Office PC', 'D:\\Everkeep', 12, '1.2 TB free', '') : ''}${home('cloud', '', 'Google Drive', '1 clip copying', 46, '108 GB free', 'busy')}</div>
<h2 style="margin:26px 0 14px">Cameras</h2><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px">${clip(parcel(), 'Front Door', 'Saving')}${clip(scene('driveCar'), 'Driveway', 'Saving')}${clip(scene('patio'), 'Backyard', 'Saving')}${clip(scene('drive'), 'Garage', 'Saving')}${locked('Side Gate')}
<div style="border-radius:16px;border:2.5px dashed #a9cdb4;display:grid;place-content:center;justify-items:center;gap:8px;color:#147a4c;font-weight:700">${ico('plus', 'width:32px;height:32px')}<span>Add in Ring My Apps</span></div></div>
<ul class="rows" style="margin-top:20px">${row('Sound', { pic: 'mute', value: 'Clips are saved without sound' })}</ul></div>
<div style="display:grid;gap:22px;align-content:start"><section class="vault" style="height:236px;padding:24px 26px;display:flex;flex-direction:column;justify-content:space-between">${land({ w: 372, h: 236, moon: [326, 76, 28], horizon: 196, grovesize: 36, tree: { x: 288, y: 226, scale: 0.72 } })}<div><p class="what" style="font-size:18px;color:#a9ffd8">Automatic backup</p><p class="num" style="font-size:46px;line-height:50px">$11.96</p><p style="font-size:16px;font-weight:600">4 cameras, each month</p></div><div><p style="font-size:16px;font-weight:600;margin-bottom:4px">Paid through Dec 12, 2027</p><b style="font-size:16px;color:#a9ffd8">Open Ring My Apps</b></div></section>
<section><h2 style="margin-bottom:12px">Emails</h2>${rows(...ALERTS.map(([name, pic, when]) => row(name, { pic, end: chip(when) })))}</section>
${rows(row('Activity', { pic: 'activity', end: next }), row('Help', { pic: 'help', end: next }), row('Privacy and account', { pic: 'shield', end: next }))}</div></div></main></div>`;
page('settings-desktop', 'Settings', settingsDesktop(true));

const everyday = (pc) => ({
  'settings-phone': ['Settings', `<div class="top" style="height:150px">${land({ w: 390, h: 150, moon: [348, 48, 22], horizon: 122, grovesize: 30, tree: { x: 312, y: 144, scale: 0.5 } })}<div style="position:absolute;left:20px;bottom:18px;color:#fff"><h1 style="margin-bottom:10px">Settings</h1>${live('Saving')}</div></div>
<div class="pad" style="padding-top:18px;display:grid;gap:16px">${rows(pc ? row('Office PC', { pic: 'pc', tone: 'gold', note: '1.2 TB free', mark: '' }) : '', row('Google Drive', { pic: 'cloud', note: '108 GB free', mark: '' }))}
${rows(row('Cameras', { pic: 'camera', value: '4 saving', end: next }), row('Plan', { pic: 'card', value: '$11.96 a month', end: next }), row('Emails', { pic: 'bell', value: '3 on', end: next }), row('Activity', { pic: 'activity', value: '2 gaps', end: next }))}
${rows(row('Help', { pic: 'help', end: next }), row('Privacy and account', { pic: 'shield', end: next }))}</div>${tabs('Settings')}`],
  'alerts-phone': ['Emails', `<div class="pad" style="padding-top:22px">${back('Settings')}<h1 style="margin-top:12px">Emails</h1><p class="sub" style="margin-top:4px">One routine email a day, at most.</p>
<div style="margin-top:18px">${rows(...ALERTS.map(([name, pic, when, note]) => row(name, { pic, note, end: chip(when) }).replace('<li>', '<li style="min-height:74px">')))}</div>
<h2 style="margin:26px 0 12px">Friday’s email</h2><div class="vault" style="height:190px;padding:20px;border-radius:20px">${land({ w: 350, h: 190, moon: [308, 62, 24], horizon: 156, grovesize: 32, tree: { x: 270, y: 182, scale: 0.6 } })}<p class="num" style="font-size:58px;line-height:54px">326</p><p class="what" style="font-size:19px">clips saved this week</p><div style="position:absolute;left:14px;bottom:16px">${pill('2 gaps, 15 min each', 'gap')}</div></div></div><div class="end">${btn('Save')}</div>`],
  'activity-phone': ['Activity', activityPhone(pc)],
  'help-phone': ['Help', help(pc)],
  'how-it-works': ['How it works', tour(pc)],
});

// ---- Activity. The bars add up to 326. ----
const WEEK = [['Sat', 41], ['Sun', 52], ['Mon', 47], ['Tue', 39], ['Wed', 55, 1], ['Thu', 49], ['Fri', 43, 1]];
const bars = (scale, style) => `<div class="bars" style="${style}">${WEEK.map(([day, count, miss]) => `<div>${miss ? '<i class="miss"></i>' : ''}<i style="height:${count * scale}px"></i>${day}</div>`).join('')}</div>`;
const plain = (name) => `<span class="plain">${ico(name)}</span>`;
const log = (pc) => [
  ['Today', [
    ['2:16 PM', 'Driveway', pc ? 'Clip saved' : 'Saving clip', pc ? 'Copying to Drive' : 'Copying to Google Drive', tick('busy')],
    ['2:14 PM', 'Front Door', 'Clip saved', pc ? 'PC and Drive' : 'In Google Drive', tick()],
    ['1:40 PM', 'Garage', 'Offline for 15 minutes', 'Nothing saved', tick('gap'), 1],
    ['12:38 PM', 'Backyard', 'Clip saved', pc ? 'PC and Drive' : 'In Google Drive', tick()],
    ['9:02 AM', 'You', 'Signed in on Windows', '', plain('shield')],
  ]],
  ['Yesterday', pc ? [
    ['7:28 PM', 'Office PC', 'Back on, 23 clips caught up', 'PC and Drive', tick()],
    ['11:04 AM', 'Office PC', 'Turned off', 'Drive kept saving', plain('pc')],
  ] : [
    ['7:28 PM', 'Front Door', 'Clip saved', 'In Google Drive', tick()],
    ['11:04 AM', 'You', 'Downloaded 1 clip', 'Front Door, 2:21 PM', plain('down')],
  ]],
];
const activityDesktop = (pc) => `<div class="desk">${side('Settings')}<main class="main" style="padding:26px 40px 0"><div class="head"><div style="display:flex;align-items:center;gap:18px">${back('Settings')}<h1>Activity</h1></div>${btn(`${ico('down')}Download log`, 'soft')}</div>
<section class="vault" style="height:232px;margin-top:14px;padding:32px 36px">${land({ w: 1144, h: 232, moon: [560, 74, 42], horizon: 192, grovesize: 42, tree: { x: 508, y: 222, scale: 0.84 } })}<p class="num">326</p><p class="what" style="margin-top:4px">clips saved this week</p><div style="position:absolute;left:32px;bottom:26px">${pill('2 gaps, 15 min each', 'gap')}</div>${bars(2.5, 'position:absolute;right:36px;bottom:22px;width:430px')}</section>
${log(pc).map(([day, items]) => `<h2 style="margin:20px 0 10px">${day}</h2><div class="panel" style="padding:2px 20px">${items.map(([time, who, what, result, mark, bad]) => `<div class="log">${mark}<span class="sub">${time}</span><b>${who}</b><span>${what}</span><span class="${bad ? 'bad' : 'sub'}">${result}</span></div>`).join('')}</div>`).join('')}</main></div>`;
page('activity-desktop', 'Activity', activityDesktop(true));
const activityPhone = (pc) => `<div class="top" style="height:276px;color:#fff">${land({ w: 390, h: 276, moon: [348, 66, 26], horizon: 232, grovesize: 34, tree: { x: 312, y: 262, scale: 0.7 } })}${back('Settings')}<div style="position:absolute;left:20px;top:56px"><p class="num" style="font-size:58px;line-height:54px;font-weight:800;letter-spacing:-.03em">326</p><p class="num" style="font-size:19px;font-weight:700">saved this week</p></div>${bars(1.35, 'position:absolute;left:20px;bottom:16px;width:236px;gap:8px;font-size:13px')}</div>
<div class="pad" style="padding-top:18px"><h2 style="margin-bottom:10px">Today</h2><ul class="rows">${log(pc)[0][1].slice(0, 4).map(([time, who, what,, mark, bad]) => `<li>${mark}<div><b>${who}</b><p class="${bad ? 'bad' : 'sub'}">${what}</p></div><span class="sub">${time}</span></li>`).join('')}</ul><h2 style="margin:18px 0 10px">Yesterday</h2>${rows(`<li>${tick()}<div><b>${pc ? 'Office PC' : 'Front Door'}</b><p class="sub">${pc ? '23 clips caught up' : 'Clip saved'}</p></div><span class="sub">7:28 PM</span></li>`)}</div>${tabs('Settings')}`;

// ---- Help and the one-minute tour ----
const help = (pc) => `<div class="pad" style="padding-top:22px">${back('Settings')}<h1 style="margin:12px 0 18px">Help</h1>
<div class="vault" style="height:196px;border-radius:20px;padding:20px">${land({ w: 350, h: 196, moon: [288, 60, 28], horizon: 160, grovesize: 34, tree: { x: 238, y: 186, scale: 0.66 } })}<p class="what">How it works</p><p style="font-weight:600;margin-top:2px;font-size:16px">One minute</p><span class="play" style="left:52px;top:142px"></span></div>
<div style="margin-top:18px">${rows(row('A camera isn’t saving', { pic: 'camera', end: next }), pc ? row('My PC was off', { pic: 'pc', tone: 'gold', end: next }) : row('Reconnect Google Drive', { pic: 'cloud', end: next }), row('Encrypted cameras', { pic: 'lock', tone: 'cedar', end: next }), row('Where are my files?', { pic: 'clips', end: next }), row('Why no sound?', { pic: 'mute', end: next }), row('Change or cancel', { pic: 'card', end: next }))}</div></div>
<div class="end"><p class="sub" style="text-align:center;font-size:15px;line-height:20px">We never ask for your password.</p>${btn(`${ico('mail')}Email us`)}</div>`;
const stepRow = (n, title, line) => `<div style="display:flex;gap:14px;align-items:center"><span class="num" style="display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:#7dffc4;color:var(--pine-950);font-size:21px;font-weight:800;flex:none">${n}</span><div><p class="what" style="font:700 22px/26px var(--display)">${title}</p><p style="color:#cfe6d7;font-size:16px;line-height:21px">${line}</p></div></div>`;
const tour = (pc) => `<div class="top" style="height:844px;color:#fff">${land({ w: 390, h: 844, moon: [286, 330, 44], horizon: 552, grovesize: 46, tree: { x: 195, y: 586, scale: 1.02 }, glow: [195, 260] })}${back('Help')}
<div style="position:absolute;left:20px;right:20px;top:60px">${stepRow(1, 'Your camera records', 'Motion, or a ring at the door')}<div style="width:230px;margin:16px 0 0 54px;transform:rotate(-2deg)">${clip(parcel(), 'Front Door', '2:14')}</div></div>
<div style="position:absolute;left:20px;right:20px;top:606px;display:grid;gap:18px">${stepRow(2, 'Everkeep copies it', pc ? 'To your PC and Google Drive' : 'To your own Google Drive')}${stepRow(3, 'It stays yours', 'Even if you cancel')}</div>
<div class="end" style="position:absolute;left:0;right:0;bottom:0">${btn('See my clips', 'gold')}</div></div>`;

// ---- Empty and problem screens: what happened, what is safe, one thing to do ----
const numbered = (...items) => `<ul class="rows">${items.map((text, i) => `<li><span class="num" style="display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:#d5f2de;color:#14694a;font-size:18px;font-weight:800;flex:none">${i + 1}</span><b>${text}</b></li>`).join('')}</ul>`;
const choice = (title, line) => `<div class="panel"><h2>${title}</h2><p class="sub" style="margin-top:4px">${line}</p></div>`;
// With Google Drive alone, a signed-out Drive means nothing is being saved, so the aurora is off.
const driveOut = (pc) => state({
  back: 'Settings', saving: pc, title: 'Reconnect Google Drive', line: pc ? 'Google signed Everkeep out at 9:20 AM.' : 'Google signed Everkeep out at 9:20 AM. New clips aren’t being saved.',
  body: pc
    ? rows(row('Office PC', { pic: 'pc', tone: 'gold', note: 'Still saving', mark: '' }), row('Google Drive', { pic: 'cloud', note: '14 clips waiting', mark: 'busy' }))
    : rows(row('New clips', { pic: 'camera', tone: 'ember', note: 'Not being saved', bad: true, mark: 'gap' }), row('14 clips waiting', { pic: 'clips', tone: 'gold', note: 'Reconnect today to save them' }), row('Earlier clips', { pic: 'cloud', note: 'Still in your Google Drive', mark: '' })),
  main: 'Reconnect', link: pc ? 'Use only my PC' : 'Email us',
});
const PROBLEMS = {
  'state-no-clips-yet': ['No clips yet', `${top(300, { inside: `<div style="position:absolute;left:20px;bottom:18px">${live('Ready')}</div>` })}<div class="pad" style="padding-top:24px"><h1>Ready to save</h1><p class="sub" style="margin-top:6px">Ring your doorbell to try it.</p>
<ul class="rows" style="margin-top:20px">${['Front Door', 'Driveway', 'Backyard', 'Garage'].map((name) => row(name, { mark: '' }).replace('<li>', '<li style="min-height:52px">')).join('')}</ul><span class="txt" style="margin-top:24px">See how it works</span></div>${tabs('Clips')}`],
  'state-pc-off': ['PC is off', state({ back: 'Settings', title: 'Office PC is off', line: 'Turn it on. The rest happens by itself.', body: rows(row('Google Drive', { pic: 'cloud', note: 'Still saving', mark: '' }), row('Office PC', { pic: 'pc', tone: 'gold', note: '23 clips waiting', mark: 'busy' })), main: 'Email when done', link: 'Use another PC' })],
  'state-drive-disconnected': ['Drive signed out', driveOut(true)],
  'state-encrypted-camera': ['Encryption turned on', `<div class="pad" style="padding-top:22px">${back('Cameras')}<div style="margin-top:26px">${art('lock', 'cedar', 92)}</div><h1 style="margin-top:24px">Backyard is encrypted</h1><p class="sub" style="margin-top:6px">New clips stopped on Nov 11. The 2,106 you have are safe.</p>
<div style="display:grid;gap:14px;margin-top:24px">${choice('Keep encryption', 'Remove Backyard in Ring My Apps to stop its $2.99.')}${choice('Save this camera', 'Change encryption in the Ring app. It’s less private.')}</div></div><div class="end">${btn('Open Ring My Apps')}<span class="txt">Leave it as is</span></div>`],
  'state-quiet-camera': ['A quiet camera', `<div class="pad" style="padding-top:22px">${back('Cameras')}<div style="margin-top:18px">${clip(scene('patio'), 'Backyard', 'Last clip Nov 3').replace(tick(''), '')}</div><h1 style="margin-top:24px">Quiet for 9 days</h1><p class="sub" style="margin-top:6px">Backyard is online. Check two things in the Ring app.</p><div style="margin-top:20px">${numbered('Motion Settings are on', 'Motion Zones cover the yard')}</div></div><div class="end">${btn('Open Ring app')}<span class="txt">It’s fine</span></div>`],
  'state-link-failed': ['Link expired', state({ saving: false, title: 'That link expired', line: 'Nothing is being saved yet. Start again in the Ring app.', body: numbered('Open Ring My Apps', 'Choose Everkeep', 'Link your cameras'), main: 'Open Ring app', link: 'Email us' })],
};

// ---- Plan and account ----
const STILL = 'Deleting Everkeep doesn’t cancel billing. Cancel in Ring My Apps.';
const named = (body) => body.replace('<h1>', '<h2 style="color:#147a4c;margin-bottom:6px">Automatic backup</h2><h1>');
const account = (pc) => ({
  'plan-paid-through': ['Plan', named(state({ back: 'Settings', h: 252, title: '$11.96 a month', line: '4 cameras at $2.99', body: `<div class="panel" style="padding:18px 20px"><div class="head"><b style="font-size:17px">Active</b>${tick()}</div><div class="space" style="margin:16px 0 10px"><i style="width:4%"></i></div><div class="head" style="font-size:16px"><span class="sub">Today</span><b>Paid through Dec 12, 2027</b></div></div><p class="sub" style="margin-top:22px">Cancel in Ring My Apps and saving goes on through Dec 12, 2027. Your files stay yours.</p>`, main: 'Open Ring My Apps' }))],
  'plan-ended': ['Plan ended', named(state({ back: 'Settings', h: 252, saving: false, title: 'Saving is paused', line: 'Your plan ended on Dec 12, 2027. Your clips are still yours.', body: `${rows(row('New clips', { pic: 'camera', tone: 'ember', note: 'Not being saved', bad: true, mark: 'gap' }), pc ? row('Office PC', { pic: 'pc', tone: 'gold', note: '12,806 clips', mark: '' }) : '', row('Google Drive', { pic: 'cloud', note: '12,806 clips', mark: '' }))}<p class="sub" style="margin-top:18px">Didn’t cancel? Check your Ring plan and payment in the Ring app.</p>`, main: 'Start saving again', link: 'Open my files' }))],
  'delete-account': ['Delete account', `<div class="pad" style="padding-top:22px">${back('Settings')}<h1 style="margin-top:14px">Delete your account?</h1><div style="margin-top:20px;display:grid;gap:14px">
<div class="nudge" style="align-items:flex-start;padding:18px 20px">${art('card', 'gold')}<div><h2>Cancel first</h2><p style="margin-top:4px">${STILL}</p></div></div>
${rows(`<li style="min-height:92px">${art('trash', 'ember')}<div><b>Deleted</b><p class="sub">Sign-in, activity, notes and your Google Drive link</p></div></li>`, `<li style="min-height:92px">${art('clips')}<div><b>Kept</b><p class="sub">${pc ? 'Every clip on your PC and in your Drive' : 'Every clip in your Google Drive'}</p></div>${tick()}</li>`)}</div></div>
<div class="top" style="flex:1;margin-top:20px">${land({ w: 390, h: 330, sky: 'day', horizon: 226, grovesize: 44, from: FROM, tree: { x: 195, y: 262, scale: 0.84 } }).replace('class="land', 'style="-webkit-mask:linear-gradient(transparent,#000 24%)" class="land')}</div><div class="end" style="margin:0;padding-top:20px;background:#187650">${btn('Open Ring My Apps', 'gold')}<span class="txt" style="color:#fff">Delete my account</span></div>`],
  'delete-done': ['Account deleted', state({ h: 268, kind: 'dawn', title: 'Account deleted', line: 'Your clips are right where you left them.', body: `${rows(pc ? row('Office PC', { pic: 'pc', tone: 'gold', note: 'D:\\Everkeep', mark: '' }) : '', row('Google Drive', { pic: 'cloud', note: 'Everkeep folder', mark: '' }))}<p style="margin-top:18px;font-weight:700">${STILL}</p>`, main: 'Open Ring My Apps' })],
});

// ---- Cameras linked to Everkeep but not in the plan ----
const nudgeText = (size) => `<p style="font:700 ${size}px/1.2 var(--display);letter-spacing:-.015em">2 cameras not backed up yet</p>`;
const coverageDesktop = (pc) => clipsDesktop(`<section class="nudge" style="margin-top:20px">${art('camera', 'gold', 56)}<div style="flex:1">${nudgeText(22)}<p class="sub" style="font-size:16px;margin-top:2px">Back Door and Shed. $2.99 each per month.</p></div>${btn('Open Ring My Apps')}<span class="close">${ico('close')}</span></section>`, pc);
page('coverage-desktop', 'Clips', coverageDesktop(true));
const camera = (name, pic, note, mark, tone) => `<li style="min-height:58px">${pic}<div><b>${name}</b></div><span class="sub">${note}</span>${mark === undefined ? (tone ? art('lock', 'cedar', 26) : `<span class="plain">${ico('plus')}</span>`) : tick(mark)}</li>`;
const still = (img) => `<span style="width:58px;border-radius:9px;overflow:hidden;flex:none">${img}</span>`;
const coveragePhone = (pc) => clipsPhone('', `<div class="pad" style="padding-top:18px"><section class="nudge" style="display:block;padding:16px"><div style="display:flex;gap:14px;align-items:center">${art('camera', 'gold', 48)}<div style="flex:1">${nudgeText(17)}<p class="sub" style="font-size:15px;line-height:20px;margin-top:2px">Back Door and Shed. $2.99 each per month.</p></div></div><span class="close" style="position:absolute;right:8px;top:8px">${ico('close', 'width:16px;height:16px')}</span><div style="margin-top:18px">${btn('Open Ring My Apps')}</div></section></div>`, pc).replace(/^<div class="ph">|<\/div>$/g, '');
const VALUE = {
  'coverage-phone': ['On Clips', coveragePhone(true)],
  'coverage-cameras-phone': ['In Settings', `<div class="pad" style="padding-top:22px">${back('Settings')}<h1 style="margin:12px 0 16px">Cameras</h1>
${rows(camera('Front Door', still(parcel()), 'Saving', ''), camera('Driveway', still(scene('driveCar')), 'Saving', ''), camera('Backyard', still(scene('patio')), 'Saving', ''), camera('Garage', still(scene('drive')), 'Saving', ''), camera('Side Gate', still(LOCKED.replace('width:40px;height:40px', 'width:18px;height:18px')), 'Encrypted'))}
<section class="nudge" style="display:block;margin-top:20px;padding:18px 16px 16px">${nudgeText(20)}<ul style="margin:12px 0 20px;display:grid;gap:10px;font-size:17px">${['Back Door', 'Shed'].map((name) => `<li style="display:flex;align-items:center;gap:12px">${art('camera', 'gold', 36)}<b style="flex:1">${name}</b><span class="sub">$2.99 a month</span></li>`).join('')}</ul>${btn('Open Ring My Apps')}</section></div><div class="end"><span class="txt">Add another camera</span></div>`],
};

// ---- An encrypted camera's clip, added by hand ----
const GATE = scene('lawn');
const four = (gate) => `<div class="time">${lane('Front Door', [[112, parcel()], [126, parcel()], [141, scene('porch')]])}${lane('Driveway', [[138, scene('driveCar')]])}${gate}${lane('Garage', [], [100, 115])}<div class="axis">${[['1:30 PM', 0], ['1:45', 25], ['2:00', 50], ['2:15', 75], ['2:30', 100]].map(([t, x]) => `<span style="left:${x}%">${t}</span>`).join('')}</div></div>`;
// The words sit beside the clip, so nobody has to know what a gold edge means.
const gateLane = lane('Side Gate', [[139, GATE, 'mine']]).replace('</div>', '<span class="tag">Added by you</span></div>');
const caseHead = (action) => `<div class="head"><div><h1 style="font-size:44px;line-height:48px">Missing parcel</h1><p class="sub" style="font-size:17px;margin-top:4px">November 10, 1:30 to 2:30 PM</p></div><div style="display:flex;gap:14px">${action}</div></div>`;
const notes = (clips, size) => `<div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:22px"><div class="panel"><h2>Your note</h2><p style="font-size:17px;line-height:25px;margin-top:6px">Small brown box. Gone when I got home at 5:40 PM.</p></div><div class="panel" style="display:flex;align-items:center;gap:20px">${art('incidents', '', 72)}<div><h2>${clips} + 1 summary</h2><p class="sub" style="font-size:17px;margin-top:4px">${size}, ready to share</p></div></div></div>`;
const download = btn(`${ico('down')}Download case`, 'gold');
page('incident-add-desktop', 'Missing parcel', `<div class="desk">${side('Incidents', true)}<main class="main" style="padding:32px 40px 0;position:relative">${caseHead(btn(`${ico('plus')}Add a clip`, 'soft') + download)}
<div style="margin:26px 0">${four('<div class="lane"><span>Side Gate</span><div class="hole">Drop it here</div></div>')}</div>
<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:20px">${STORY.map(([t, note, img]) => clip(img, note, t)).join('')}</div>${notes('4 clips', '31 MB')}
<div style="position:absolute;left:640px;top:262px;width:252px;transform:rotate(-4deg);filter:drop-shadow(0 26px 30px rgb(3 27 18 / .5))">${clip(GATE, 'Side gate.mp4', '6.2 MB', '', 'new').replace(tick(''), '')}<svg viewBox="0 0 24 24" width="40" style="position:absolute;right:-14px;bottom:-22px"><path d="M5 2l14 11.500-6.200.6L9.600 20z" fill="#12291e" stroke="#fff" stroke-width="1.600" stroke-linejoin="round"/></svg></div></main></div>`);
const added = (img, note, when) => clip(img, note, when).replace(tick(''), '<span class="tag">Added by you</span>');
page('incident-added-desktop', 'Missing parcel', `<div class="desk">${side('Incidents', true)}<main class="main" style="padding:32px 40px 0">${caseHead(btn(`${ico('plus')}Add a clip`, 'soft') + download)}
<div style="margin:26px 0">${four(gateLane)}</div>
<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:16px">${[...STORY.slice(0, 3), ['2:19 PM', 'Side gate', GATE], STORY[3]].map(([t, note, img]) => (img === GATE ? added : clip)(img, note, t)).join('')}</div>
${notes('5 clips', '37 MB')}</main></div>`);
VALUE['incident-add-phone'] = ['Adding a clip', `<div class="pad" style="padding-top:22px">${back('Missing parcel')}<h1 style="margin:12px 0 16px">When was this?</h1>${clip(GATE, 'Side gate.mp4', '6.2 MB', '', 'new').replace(tick(''), '<span class="play"></span>')}
<div style="display:grid;gap:12px;margin-top:24px">${[['Camera', 'Side Gate'], ['Date', 'Nov 10, 2027'], ['Start time', '2:19 PM']].map(([k, v]) => `<div class="field"><span class="sub">${k}</span><b>${v}</b></div>`).join('')}</div><p style="display:flex;align-items:center;gap:10px;margin-top:20px"><span class="tag">Added by you</span><span class="sub" style="font-size:15px">shows on the clip and summary</span></p></div><div class="end">${btn('Add clip')}<span class="txt">Choose another</span></div>`];

// ---- The one-page summary inside every case ----
const FILES = [
  ['1:52:08 PM', 'Front Door', 'Motion', '31 sec', '8.1 MB', 'Front Door 13-52-08 Motion.mp4'],
  ['2:06:41 PM', 'Front Door', 'Motion', '22 sec', '5.4 MB', 'Front Door 14-06-41 Motion.mp4'],
  ['2:18:13 PM', 'Driveway', 'Motion', '38 sec', '9.7 MB', 'Driveway 14-18-13 Motion.mp4'],
  ['2:21:30 PM', 'Front Door', 'Motion', '30 sec', '7.8 MB', 'Front Door 14-21-30 Motion.mp4'],
];
const MINE = ['2:19 PM', 'Side Gate', 'Added', '24 sec', '6.2 MB', 'Side Gate 14-19-00 Added by owner.mp4'];
// Sample fingerprints, made from the file names. The real ones come from the files.
const hash = (text) => createHash('sha256').update(text).digest('hex');
const table = (items) => `<table><tr><th style="width:92px">Time</th><th style="width:100px">Camera</th><th style="width:74px">Type</th><th style="width:66px">Length</th><th style="width:66px">Size</th><th>File</th></tr>${items.map((f) => `<tr>${f.map((v, i) => `<td>${i ? v : `<b>${v}</b>`}</td>`).join('')}</tr><tr class="hash"><td colspan="6">SHA-256 ${hash(f[5])}</td></tr>`).join('')}</table>`;
const spot = (min) => `${((min - 90) / 60) * 100}%`;
const SUMMARY = `<article class="pdf"><header class="head" style="margin-bottom:16px"><div style="display:flex;align-items:center;gap:10px">${pineFlat('width:24px;color:#0f5139')}<span class="word" style="font-size:20px;line-height:24px">Everkeep</span></div><span class="sub">Case summary, page 1 of 1</span></header>
<h1 style="font-size:32px;line-height:36px;margin-bottom:14px">Missing parcel</h1>
<div class="facts">${[['Date', 'Wednesday, November 10, 2027'], ['Time', '1:30 to 2:30 PM Eastern'], ['Files', '5 clips, 37 MB'], ['Prepared', 'Nov 10, 2027, 5:58 PM']].map(([k, v]) => `<div><p class="sub">${k}</p><b>${v}</b></div>`).join('')}</div>
<section><h2>Timeline</h2><div class="strip"><div><b>Front Door</b><i style="left:${spot(112)}"></i><i style="left:${spot(126.7)}"></i><i style="left:${spot(141.5)}"></i></div><div><b>Driveway</b><i style="left:${spot(138.2)}"></i></div><div><b>Side Gate</b><i class="mine" style="left:${spot(139)}"></i><em style="right:calc(100% - ${spot(139)} + 12px)">Added by the owner</em></div><div><b>Garage</b><i class="no" style="left:${spot(100)};width:25%"></i></div>
<p style="position:absolute;left:92px;right:0;bottom:0;height:14px">${['1:30 PM', '1:45', '2:00', '2:15', '2:30'].map((t, i) => `<span style="left:${i * 25}%;${i === 0 ? 'transform:none' : i === 4 ? 'transform:translateX(-100%)' : ''}">${t}</span>`).join('')}</p></div></section>
<section><h2>Clips saved by Everkeep</h2>${table(FILES)}</section>
<section><h2>Clip added by the owner</h2>${table([MINE])}<p class="sub" style="margin-top:6px">The owner supplied this file and entered its time.</p></section>
<section><h2>Times a camera was offline</h2><table><tr><th style="width:192px">Camera</th><th style="width:210px">Offline</th><th>Result</th></tr><tr><td><b>Garage</b></td><td>1:40 to 1:55 PM, 15 minutes</td><td>No clips from this camera in that time</td></tr></table><p class="sub" style="margin-top:6px">Ring reported no offline time for Front Door or Driveway. Side Gate isn’t tracked.</p></section>
<section><h2>Owner’s note</h2><p style="font-size:15px;line-height:21px">Small brown box. Gone when I got home at 5:40 PM.</p></section>
<footer style="margin-top:auto;padding:12px 0 30px;border-top:1px solid #d9e2dc;color:#3f5548;font-size:12px;line-height:17px"><b>Checking a file.</b> SHA-256 is a file’s fingerprint. If a file’s fingerprint still matches this page, the file hasn’t changed since Everkeep saved it or the owner added it.</footer></article>`;
page('case-summary-page', 'Case summary', SUMMARY);
const inZip = (pic, tone, name, size) => `<li>${art(pic, tone, 38)}<div><b>${name}</b></div><span class="sub">${size}</span></li>`;
page('case-pdf-preview', 'Case summary', `<div style="position:relative;width:1440px;height:1140px;overflow:hidden;isolation:isolate">${land({ w: 1440, h: 1140, moon: [1236, 800, 74], horizon: 1000, grovesize: 76, tree: { x: 1140, y: 1110, scale: 1.7 }, glow: [1140, 420] }).replace('class="land', 'style="position:absolute;inset:0;z-index:-1" class="land')}
<div style="position:absolute;left:56px;top:42px;border-radius:6px;overflow:hidden;box-shadow:0 40px 70px -10px rgb(3 27 18 / .7)">${SUMMARY}</div>
<div style="position:absolute;left:928px;top:56px;width:456px;color:#fff"><h1 style="font-size:60px;line-height:60px;font-weight:800">The whole<br>story, on<br>one page.</h1></div>
<div class="panel" style="position:absolute;left:928px;top:290px;width:456px;padding:24px;color:var(--ink)"><h2 style="margin-bottom:8px">Missing parcel.zip</h2><ul class="rows" style="padding:0;box-shadow:none">${inZip('doc', 'gold', 'Case summary.pdf', '1 page')}${inZip('clips', '', '4 clips Everkeep saved', '31 MB')}${inZip('plus', 'cedar', '1 clip you added', '6 MB')}</ul><div style="margin-top:22px">${btn(`${ico('down')}Download case`, 'gold')}</div></div></div>`);

const sheet = (set) => `<div class="sheet">${Object.values(set).map(([title, body]) => `<figure><h2 style="margin-bottom:24px">${title}</h2><div class="ph">${body}</div></figure>`).join('')}</div>`;
const SHEETS = { 'sheet-everyday': everyday(true), 'sheet-problems': PROBLEMS, 'sheet-plan-and-account': account(true), 'sheet-value': VALUE };
for (const [name, set] of Object.entries(SHEETS)) {
  for (const [file, [title, body]] of Object.entries(set)) page(file, title, `<div class="ph">${body}</div>`);
  page(name, name, sheet(set));
}

// ---- Icon, main image and store sizes ----
page('app-icon', 'App icon', icon('width:1024px;border-radius:0'));
const zoomed = (body, w, style) => `<div style="position:absolute;width:${w}px;${style}"><div style="zoom:${(w / 300).toFixed(3)}">${body}</div></div>`;
const COVER = `<div class="fr">${land({ w: 1024, h: 1024, moon: [652, 430, 122], horizon: 812, grovesize: 100, tree: { x: 512, y: 872, scale: 2.05 }, glow: [512, 560] })}<h1 style="left:0;right:0;top:44px;text-align:center;font-size:190px;line-height:180px">Everkeep</h1>
${zoomed(clip(scene('driveCar'), 'Driveway', '2:18 PM'), 330, 'left:42px;top:640px;transform:rotate(-7deg)')}${zoomed(clip(scene('patio'), 'Backyard', '12:38 PM'), 330, 'right:42px;top:640px;transform:rotate(7deg)')}${zoomed(clip(parcel(), 'Front Door', '2:14 PM', '', 'new'), 440, 'left:292px;top:640px')}</div>`;
page('cover-image', 'Main image', COVER);
const tiny = (body) => `<div style="width:171px;height:171px;overflow:hidden;border-radius:12px;flex:none"><div style="zoom:.167">${body}</div></div>`;
const plate = (dark, body) => `<div style="display:flex;align-items:center;justify-content:center;gap:28px;height:150px;border-radius:20px;background:${dark ? '#1b1d1c' : '#fff'};box-shadow:0 0 0 1px rgb(128 128 128 / .2)">${body}</div>`;
const sizes = (list) => list.map((px) => icon(`width:${px}px;flex:none`)).join('');
page('store-size-check', 'Store sizes', `<div style="width:1600px;height:850px;padding:56px;background:var(--ivory)"><h1>At the sizes people really see</h1><div style="display:grid;grid-template-columns:1fr 1fr;gap:36px;margin-top:32px">
<section><h2 style="margin-bottom:14px">Store card</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">${card(false)}${card(true)}</div></section>
<section><h2 style="margin-bottom:14px">Icon at 56, 54 and 50 px</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">${plate(false, sizes([56, 54, 50]))}${plate(true, sizes([56, 54, 50]))}</div></section>
<section><h2 style="margin-bottom:14px">Main image and icon at 171 px</h2><div style="display:flex;gap:28px;align-items:end">${tiny(COVER)}${icon('width:171px')}${icon('width:120px')}</div></section>
<section><h2 style="margin-bottom:14px">Smaller than the store: 32, 24 and 16 px</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">${plate(false, sizes([32, 24, 16]))}${plate(true, sizes([32, 24, 16]))}</div></section></div>
<div style="position:relative;height:200px;margin-top:40px;border-radius:24px;overflow:hidden">${land({ w: 1488, h: 200, moon: [1290, 70, 38], horizon: 164, grovesize: 44, tree: { x: 1240, y: 190, scale: 0.74 } })}<div style="position:absolute;left:40px;top:52px;display:flex;align-items:center;gap:26px;color:#fff">${icon('width:96px')}<span class="word" style="font-size:70px;line-height:76px">Everkeep</span></div></div></div>`);

// ---- Video, 48 seconds ----
const badge = (style = '') => `<img class="badge" style="${style}" src="../assets/ring-appstore-badge.svg" alt="Available in the Ring Appstore">`;
const wide = (options) => land({ w: 1920, h: 1080, horizon: 900, grovesize: 104, ...options });
const bigPill = (label, kind = '') => `<span style="display:inline-flex;align-items:center;gap:22px;height:108px;padding:0 44px 0 22px;border-radius:54px;background:var(--card);color:var(--ink);font:700 54px/60px var(--display);letter-spacing:-.02em;box-shadow:0 20px 40px -10px rgb(3 27 18 / .5)">${tick(kind, 'width:66px;height:66px')}${label}</span>`;
const file = (img, name, size, on = false) => `<div style="display:flex;align-items:center;gap:28px;padding:18px 24px;border-radius:22px;${on ? 'background:#d5f2de;box-shadow:0 0 0 4px #1f9a62' : ''}"><span style="width:200px;border-radius:14px;overflow:hidden;flex:none">${img}</span><b style="flex:1;font-size:38px;line-height:44px">${name}</b><span class="sub" style="font-size:32px">${size}</span></div>`;
const aged = (img, label, left, w, topPx, lit = false) => `<div style="position:absolute;left:${left}px;top:${topPx}px;width:${w}px;border-radius:28px;overflow:hidden;background:var(--card);color:var(--ink);box-shadow:${lit ? '0 0 0 9px #a9ffd8,0 0 110px 14px rgb(95 239 174 / .6)' : '0 24px 44px -10px rgb(3 27 18 / .6)'}">${img}<p style="padding:14px 28px 20px;font:700 ${lit ? 58 : 44}px/1.1 var(--display);letter-spacing:-.02em">${label}</p></div>`;
const shotTwo = (pc) => `<div class="vf">${wide({ glow: [1350, 1000] })}<h1>Saves<br>itself.</h1><div style="position:absolute;left:110px;top:520px;display:grid;gap:26px;justify-items:start">${pc ? bigPill('Your PC') : ''}${bigPill('Google Drive')}</div>${phone(clipsPhone('', '', pc).replace(clip(GAP, 'Garage', '1:40', 'gap'), clip(scene('drive'), 'Garage', '1:36')), 1.17, 'left:1122px;top:46px')}</div>`;
const VIDEO = [
  ['video-1-own', 5, 'A gloved hand sets down a parcel and presses a real Ring doorbell.', 'It happened at your door. The footage should be yours.',
    `<div class="vf">${parcel()}<div style="position:absolute;inset:0;background:linear-gradient(90deg,rgb(5 42 28 / .94),rgb(5 42 28 / .84) 34%,rgb(5 42 28 / .3) 50%,transparent 64%)"></div><h1>Own your<br>footage.</h1><div style="position:absolute;left:116px;bottom:110px">${badge()}</div></div>`],
  ['video-2-saves', 8, 'That clip lands in Everkeep. Its check draws and the aurora lifts.', 'Everkeep saves new clips by itself. To your own PC, and your Google Drive.', shotTwo(true)],
  ['video-3-files', 6, 'Open the folder. Double-click. It plays.', 'They’re plain video files. Open them anywhere, with or without us.',
    `<div class="vf ink">${wide({ sky: 'day', horizon: 960, trees: [{ x: 170, y: 1070, scale: 1.5 }, { x: 520, y: 1064, scale: 1.05 }] })}<h1>Plain<br>video files.</h1><div style="position:absolute;right:80px;top:150px;width:850px;border-radius:34px;background:var(--card);box-shadow:0 40px 80px -20px rgb(5 42 28 / .55);overflow:hidden"><p style="display:flex;align-items:center;gap:20px;padding:30px 36px;background:linear-gradient(#e2f6e8,#c4ead1);font:700 42px/48px var(--display)">${ico('incidents', 'width:48px;height:48px')}Front Door, Nov 10</p><div style="padding:24px;display:grid;gap:14px">${file(parcel(), '13-52-08 Motion.mp4', '8.1 MB', true)}${file(parcel(), '14-06-41 Motion.mp4', '5.4 MB')}${file(scene('porch'), '14-21-30 Motion.mp4', '7.8 MB')}</div></div></div>`],
  ['video-4-outlives', 7, 'Scroll back past the 180-day line. Open the old clip.', 'Ring keeps clips for up to 180 days. Yours stay as long as you want them.',
    `<div class="vf">${wide({ moon: [1700, 190, 104], horizon: 990, glow: [1370, 760] })}<h1 style="top:80px">Outlives 180 days.</h1>${aged(scene('patio'), '30 days old', 110, 400, 470)}${aged(scene('lawn'), '96 days old', 560, 400, 470)}${aged(parcel(), '245 days old', 1150, 640, 340, true)}
<i style="position:absolute;left:1056px;top:340px;height:470px;border-left:9px dashed #fff"></i><i style="position:absolute;left:110px;top:840px;width:950px;height:18px;border-radius:9px;background:rgb(255 255 255 / .38)"></i><i style="position:absolute;left:1060px;top:835px;width:730px;height:28px;border-radius:14px;background:linear-gradient(90deg,#5fefae,#d9fff0);box-shadow:0 0 50px 14px rgb(95 239 174 / .7)"></i>
<p style="position:absolute;left:810px;width:500px;text-align:center;top:948px;font:700 56px/60px var(--display);letter-spacing:-.02em">180 days</p><p style="position:absolute;right:130px;top:948px;font:700 56px/60px var(--display);letter-spacing:-.02em">Still yours</p></div>`],
  ['video-5-case', 10, 'Tap Download case. Clips hop into the folder and the page slides out.', 'Parcel gone? One tap gives you the clips, the timeline and a one-page summary, ready to share.',
    `<div class="vf">${wide({ sky: 'dawn', horizon: 960, trees: [{ x: 1830, y: 1090, scale: 1.5 }, { x: 90, y: 1090, scale: 1.3 }] })}<h1 style="top:70px;font-size:150px;line-height:140px">One tap. Whole case.</h1>
<div style="position:absolute;right:120px;top:270px;transform:rotate(4deg);border-radius:8px;overflow:hidden;box-shadow:0 40px 80px -10px rgb(3 27 18 / .65)"><div style="zoom:.72">${SUMMARY}</div></div>
<div style="position:absolute;left:110px;top:290px;width:1070px"><div style="zoom:1.3">${four(gateLane)}</div></div><div style="position:absolute;left:110px;top:800px;width:640px"><div style="zoom:2">${download}</div></div></div>`],
  ['video-6-price', 6, 'The price holds. Aurora breathing, nothing else.', 'Two ninety-nine per camera, per month. Cancel any time. Keep your files.',
    `<div class="vf">${wide({ moon: [1600, 330, 150], tree: { x: 1420, y: 1030, scale: 3.1 }, trees: [{ x: 1010, y: 1000, scale: 1.1 }, { x: 1790, y: 1010, scale: 1.3 }], glow: [1420, 800] })}<h1 style="font-size:400px;line-height:360px;left:96px;top:130px">$2.99</h1><p style="position:absolute;left:114px;top:520px;font:700 84px/92px var(--display);letter-spacing:-.03em">per camera, per month</p><p style="position:absolute;left:114px;top:680px;font:700 58px/76px var(--display);color:#a9ffd8;letter-spacing:-.02em">Cancel any time.<br>Keep your files.</p></div>`],
  ['video-7-close', 6, 'Hold on the name and the Ring Appstore badge.', 'Everkeep. Your footage, kept. Available in the Ring Appstore.',
    `<div class="vf">${wide({ moon: [1610, 330, 130], tree: { x: 1460, y: 1030, scale: 2.8 }, trees: [{ x: 1130, y: 1000, scale: 1.1 }, { x: 1780, y: 1010, scale: 1.3 }], glow: [1460, 720] })}<h1 style="font-size:250px;line-height:236px;top:220px">Everkeep</h1><p style="position:absolute;left:120px;top:480px;font:700 76px/84px var(--display);letter-spacing:-.03em">Your footage, kept.</p><div style="position:absolute;left:120px;top:660px">${badge()}</div></div>`],
];
for (const [name,,,, body] of VIDEO) page(name, 'Video frame', body);
const clock = (s) => `0:${String(s).padStart(2, '0')}`;
const timed = (list, length) => { let at = 0; return list.map((shot) => [shot, at, (at += shot[length])]); };
page('video-storyboard', 'Video storyboard', `<div class="board"><h1 style="font-size:52px;line-height:58px">Everkeep in 48 seconds</h1><div class="grid">${timed(VIDEO, 1).map(([[,, action, voice, body], from, to], i) => `<div><div class="mini">${body}</div><h2 style="font-size:26px;line-height:30px;margin:18px 0 6px">${i + 1}. ${clock(from)} to ${clock(to)}</h2><p class="sub">${action}</p><p style="font-weight:700;margin-top:4px">“${voice}”</p></div>`).join('')}
<div class="panel" style="height:307px;display:grid;align-content:center;gap:14px;padding:0 34px"><h2 style="font-size:30px;line-height:34px">Filming it</h2><p>A real Ring doorbell, or Ring’s approved pictures.</p><p>The real app, with our own cameras.</p><p>No faces, house numbers or number plates.</p><p>Straight cuts. Captions always on.</p></div></div></div>`);

// Captions, from the same script.
const LISTING = [
  ['Own your footage.', 4], ['Pick your cameras.', 5], ['Pick a home for your clips.', 5], ['Saves itself.', 6], ['One tap. Whole case.', 5], ['$2.99 per camera, per month.', 3], ['Everkeep', 2],
];
const srt = (list) => list.map(([text, from, to], i) => `${i + 1}\n00:00:${String(from).padStart(2, '0')},000 --> 00:00:${String(to).padStart(2, '0')},000\n${text}\n`).join('\n');
writeFileSync(new URL('everkeep-video.srt', import.meta.url), srt(timed(VIDEO, 1).map(([shot, from, to]) => [shot[3], from, to])));
writeFileSync(new URL('everkeep-video-30s.srt', import.meta.url), srt(timed(LISTING, 1).map(([shot, from, to]) => [shot[0], from, to])));

// ---- Google Drive alone ----
const run = everyday(false);
const plan = account(false);
const DRIVE_ONLY = {
  'drive-only-clips-desktop': coverageDesktop(false),
  'drive-only-settings-desktop': settingsDesktop(false),
  'drive-only-activity-desktop': activityDesktop(false),
  'drive-only-sheet-everyday': sheet({ clips: ['On Clips', coveragePhone(false)], settings: run['settings-phone'], activity: run['activity-phone'], help: run['help-phone'], tour: run['how-it-works'] }),
  'drive-only-sheet-account': sheet({ start: ['2. Connect Drive', pickHome(false)], out: ['Drive signed out', driveOut(false)], ended: plan['plan-ended'], remove: plan['delete-account'], done: plan['delete-done'] }),
  'drive-only-video-2-saves': shotTwo(false),
  'drive-only-listing-2-saves-itself': savesItself(false),
};
const noPc = (name, text) => {
  const left = text.replace(/<svg.*?<\/svg>/gs, '').match(/\bPC\b|\bNAS\b|D:\\/);
  if (left) throw new Error(`${name} still says ${left[0]}`);
  return text;
};
for (const [name, body] of Object.entries(DRIVE_ONLY)) page(name, 'Google Drive alone', noPc(name, body));
const DRIVE_WORDS = { [VIDEO[1][3]]: 'Everkeep saves new clips by itself, straight to your own Google Drive.', 'Pick a home for your clips.': 'Connect Google Drive.' };
const driveSrt = (name, list) => noPc(name, srt(list.map(([text, from, to]) => [DRIVE_WORDS[text] ?? text, from, to])));
writeFileSync(new URL('everkeep-video-drive-only.srt', import.meta.url), driveSrt('everkeep-video-drive-only.srt', timed(VIDEO, 1).map(([shot, from, to]) => [shot[3], from, to])));
writeFileSync(new URL('everkeep-video-30s-drive-only.srt', import.meta.url), driveSrt('everkeep-video-30s-drive-only.srt', timed(LISTING, 1).map(([shot, from, to]) => [shot[0], from, to])));
