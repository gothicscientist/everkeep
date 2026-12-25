// Made-up examples for the three emails, and the list of values each template needs. Every number here is sample data.
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { fill, fillText, subject } from './fill.mjs';

const common = {
  assets_url: '/emails/img', open_url: 'https://example.com/clips', emails_url: 'https://example.com/settings/emails', stop_url: 'https://example.com/emails/stop?t=SAMPLE',
  company: '[Company legal name]', address: '[postal address]',
};
/** Bars compare cameras: the busiest camera is 100%. */
const cameras = (list) => { const most = Math.max(...list.map(([, clips]) => clips)); return list.map(([camera, clips]) => ({ camera, clips: clips.toLocaleString('en-US'), bar: `${Math.max(2, Math.round((clips / most) * 100))}%` })); };
const stats = (...list) => list.map(([number, label]) => ({ number, label, width: `${Math.floor(100 / list.length)}%` }));
const steps = (...list) => list.map((text, i) => ({ step: i + 1, text }));

export const SAMPLES = {
  'email-monthly-digest': ['email-monthly-digest', {
    count: '427', count_label: 'clips saved in October', preview: '2,784 saved so far. 312 are past 180 days.',
    stats: stats(['2,784', 'saved so far'], ['312', 'past 180 days'], ['0', 'not saved']),
    failed_title: '', failed_note: '', failed_url: '',
    cameras: cameras([['Front Door', 188], ['Driveway', 141], ['Backyard', 71], ['Garage', 27]]),
    notes: [{ note: 'Garage was offline for 40 min on October 14.' }],
  }],
  // First month: nothing can be past 180 days yet, so that number is left out and the note says when it starts.
  'email-monthly-digest-first': ['email-monthly-digest', {
    count: '268', count_label: 'clips saved in April', preview: 'Your first month with Everkeep.',
    stats: stats(['4', 'cameras saving'], ['3', 'not saved']),
    failed_title: "3 clips weren't saved.", failed_note: 'Google Drive was full on April 22.', failed_url: 'https://example.com/clips?show=not-saved',
    cameras: cameras([['Front Door', 121], ['Driveway', 88], ['Backyard', 43], ['Garage', 16]]),
    notes: [{ note: 'Your first clips turn 180 days old on October 9. They stay in your Drive.' }],
  }],
  'email-gap-alert': ['email-gap-alert', {
    title: 'Garage is offline', since: 'Since 1:40 PM.', effect: "New clips can't be saved until it reconnects.",
    steps: steps('Check its power or battery.', 'Check your Wi-Fi.', 'Open the Ring app, then Device Health.'),
    others: 'Front Door, Driveway and Backyard are still saving.',
  }],
  // Cameras that drop within the same 15 minutes share one email. Wi-Fi comes first, because it is the likely cause.
  'email-gap-alert-several': ['email-gap-alert', {
    title: '3 cameras are offline', since: 'Garage, Driveway and Backyard, since 1:40 PM.', effect: "New clips can't be saved until they reconnect.",
    steps: steps('Check your Wi-Fi. They dropped together.', 'Check their power.', 'Open the Ring app, then Device Health.'),
    others: 'Front Door is still saving.',
  }],
  'email-back-online': ['email-back-online', { title: 'Garage is back online', gap: 'It was offline for 40 min.', cameras: [{ camera: 'Garage', times: '1:40 to 2:20 PM', long: '40 min' }] }],
};
const read = (name, type) => readFileSync(new URL(`${name}.${type}`, import.meta.url), 'utf8');
export const EMAILS = Object.fromEntries(Object.entries(SAMPLES).map(([key, [name, data]]) => [key, fill(read(name, 'html'), { ...common, ...data })]));
export const TEXTS = Object.fromEntries(Object.entries(SAMPLES).map(([key, [name, data]]) => [key, `Subject: ${subject(read(name, 'html'), { ...common, ...data })}\n\n${fillText(read(name, 'txt'), { ...common, ...data })}`]));
