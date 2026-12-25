// Production templates for Returning-Customer Sign-In, Check-Email (magic link + 6-digit code), Expired Session, and Post-Relink Confirmation.
import { btn, frame, heroArt, ico, page, tick } from './parts.mjs';

const authCard = ({ live = true, title, lead, body, foot = '' }) => `<main class="auth-wrap">
  <section class="auth-card">
    <header class="auth-hero${live ? ' is-live' : ''}">
      ${heroArt()}
      <a class="brand" href="/"><img src="/assets/icon.png" alt="" width="40" height="40">Everkeep</a>
      <div><h1>${title}</h1><p>${lead}</p></div>
    </header>
    <div class="auth-body">
      ${body}
      ${foot ? `<div class="auth-foot">${foot}</div>` : ''}
    </div>
  </section>
</main>`;

const signInEmail = authCard({
  live: true,
  title: 'Sign in to Everkeep',
  lead: 'Enter the email on your Ring account. We will send a one-time link and code.',
  body: `<form class="stack-md" method="post" action="/auth/email">
    <label class="field">Email address<input class="input" type="email" name="email" autocomplete="email" placeholder="alex@example.com" required></label>
    ${btn('Send sign-in link', 'wide', 'type="submit"')}
  </form>`,
  foot: '<p>New to Everkeep? Start from the Ring Appstore so Ring links your account first.</p><a class="link" href="/support">Need help signing in?</a>',
});

const signInCode = authCard({
  live: true,
  title: 'Check your email',
  lead: 'We sent a sign-in link and 6-digit code to alex@example.com.',
  body: `<form class="stack-md" method="post" action="/auth/verify">
    <p class="sub">Tap the link in your email, or enter the code here. Expires in 10 minutes.</p>
    <label class="field">6-digit code<input class="input code-entry" type="text" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" value="482916" required></label>
    ${btn('Sign in', 'wide', 'type="submit"')}
  </form>`,
  foot: '<p>Did not get it? You can resend in 45 seconds.</p><a class="link" href="/auth/sign-in">Use a different email</a>',
});

const sessionExpired = authCard({
  live: false,
  title: 'Session expired',
  lead: 'Sign in again to view your clips. Your saved backups keep running.',
  body: `<div class="banner stop">
    <span class="art ember">${ico('lock')}</span>
    <div><h2>Signed out for security</h2><p>Enter your email for a fresh link, or reopen Everkeep from Ring.</p></div>
  </div>
  <form class="stack-md" method="post" action="/auth/email">
    <label class="field">Email address<input class="input" type="email" name="email" value="alex@example.com" required></label>
    ${btn('Send sign-in link', 'wide', 'type="submit"')}
  </form>
  <a class="btn soft wide" href="/ring/link"><span>Open from Ring app</span></a>`,
  foot: '<p>If you removed Everkeep in Ring My Apps, link again there first.</p>',
});

const relinkedBanner = frame('Clips', `
  <div class="relink-ok" role="status">
    ${tick('saved')}
    <div>
      <h2>Ring reconnected</h2>
      <p>4 cameras linked (Front Door, Driveway, Backyard, Garage). Saving new clips to Google Drive again.</p>
    </div>
    <a class="btn soft small" href="/settings"><span>View cameras</span></a>
  </div>
  <section class="hero is-live">
    ${heroArt()}
    <div class="hero-count"><p class="num">11,418</p><p class="what">clips kept</p></div>
    <p class="hero-live"><span class="pill live"><i class="beat"></i>Saving new clips</span></p>
    <div class="hero-pills"><span class="pill">${tick('saved')}Google Drive</span></div>
    <div class="hero-older"><p class="num">3,026</p><p class="what">past 180 days</p></div>
  </section>
  <div class="head"><h2>Today</h2><a class="link" href="/clips?q=">Search</a></div>
  <ul class="grid">
    <li class="clip new"><a href="/clips/1"><span class="clip-pic"><img src="/samples/parcel.jpg" alt="" width="640" height="360"></span><span class="cap"><b>Front Door</b><span class="when">Just now</span></span></a>${tick('saved')}</li>
    <li class="clip"><a href="/clips/2"><span class="clip-pic"><img src="/samples/car.jpg" alt="" width="640" height="360"></span><span class="cap"><b>Driveway</b><span class="when">2:16 PM</span></span></a>${tick('saved')}</li>
  </ul>
`);

export const AUTH = {
  'auth-sign-in': page('Sign in', signInEmail),
  'auth-check-email': page('Check your email', signInCode),
  'auth-expired': page('Session expired', sessionExpired),
  'auth-relinked': page('Ring reconnected', relinkedBanner),
};
