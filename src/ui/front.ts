/**
 * The public front door: `/` and `/how-it-works` for people who are not signed in.
 * The pictures in assets/ui/front are captures of the real app. The clips in them are drawings, never footage
 * (docs/design-boards/front-door/README.md says how to make them again).
 */
import { auroraIconSvg, nightLayers } from './pine.js';
import { PRICE, START_IN_RING } from './plan.js';

const PHONE = 'width="585" height="1266"';

/** `main` must already be escaped. */
function night(title: string, about: string, main: string, options: { kind: string; signIn: boolean }): string {
  const { sky, ground } = nightLayers();
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#04241a">
<meta name="description" content="${about}">
<title>${title} · Everkeep</title>
<link rel="icon" type="image/svg+xml" href="/assets/icon.svg">
<link rel="stylesheet" href="/assets/pine-v4.css">
<link rel="stylesheet" href="/assets/motion.css">
<link rel="stylesheet" href="/assets/front.css">
</head>
<body class="night ${options.kind}">
${sky}
<header class="night-head">
  <a class="brand" href="/">${auroraIconSvg('fi')}<span class="word">Everkeep</span></a>
  ${options.signIn ? '<a class="night-link" href="/auth/sign-in">Sign in</a>' : ''}
</header>
${main}
${ground}
<footer class="night-foot"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/support">Support</a></footer>
</body>
</html>`;
}

export interface FrontPageOptions {
  cloud?: boolean;
  /** The PC and NAS program is offered. */
  pc: boolean;
  /** The app itself is running. Without it there is nothing to sign in to yet. */
  app: boolean;
}

export function frontPage({ pc, app, cloud }: FrontPageOptions): string {
  const line = cloud ? `Automatic MP4 backup to Everkeep cloud, Google Drive${pc ? ' or your PC' : ''}.` : `Automatic MP4 backup to ${pc ? 'Google Drive or your PC' : 'Google Drive'}.`;
  return night(
    'Own your Ring footage',
    `${line} ${PRICE}.`,
    `<main class="front">
  <div class="front-words">
    <h1>Own your <span>Ring footage</span></h1>
    <p class="front-line">${line}</p>
    <p class="front-price">${PRICE}</p>
    ${app ? '<a class="btn gold" href="/how-it-works"><span>How it works</span></a>' : '<p class="pill front-soon">Coming soon</p>'}
  </div>
  <div class="front-phone"><img class="phone" src="/assets/front/clips.webp" ${PHONE} alt="The Clips page in Everkeep, with example clips saved to Google Drive"></div>
</main>`,
    { kind: 'night-front', signIn: app },
  );
}

export interface Step {
  title: string;
  words: string;
}

export function howItWorksSteps(pc: boolean, cloud = false): Step[] {
  if (cloud) return [
    { title: 'Choose your cameras', words: 'Right in the Ring app.' },
    { title: 'Choose where to save', words: pc ? 'Everkeep cloud, Google Drive or your computer.' : 'Everkeep cloud or Google Drive.' },
    { title: 'New clips save themselves', words: 'Plain MP4s with optional sound. Download cloud clips before the date in your plan-end email.' },
  ];
  return [
    { title: 'Choose your cameras', words: 'Right in the Ring app.' },
    {
      title: pc ? 'Connect Google Drive or your computer' : 'Connect Google Drive',
      words: 'Everkeep only sees the files it creates.',
    },
    {
      title: 'New clips save themselves',
      words: 'Plain MP4s, with sound if your camera records it. Yours to keep, even if you cancel.',
    },
  ];
}

const PICTURES = [
  ['plan', 'Start your plan, with the steps in the Ring app'],
  ['drive', 'The Connect Google Drive button'],
  ['clips', 'Example clips saved to Google Drive'],
];

export function howItWorksPage(pc: boolean, cloud = false): string {
  return night(
    'How it works',
    cloud ? "Choose where to save your clips." : `Choose your cameras, connect Google Drive, and new clips save themselves. ${PRICE}.`,
    `<main class="how">
  <h1>How it works</h1>
  <ol class="how-steps">${howItWorksSteps(pc, cloud)
    .map(
      ({ title, words }, index) => `<li>
    <div class="how-words"><span class="how-number" aria-hidden="true">${index + 1}</span><h2>${title}</h2><p>${words}</p></div>
    <img class="phone" src="/assets/front/${PICTURES[index]![0]}.webp" ${PHONE} alt="${PICTURES[index]![1]}">
  </li>`,
    )
    .join('')}</ol>
  <section class="how-start">
    <h2>Start in the Ring app</h2>
    <p>${START_IN_RING}</p>
    <p class="front-price">${PRICE}</p>
  </section>
</main>`,
    { kind: 'night-how', signIn: true },
  );
}
