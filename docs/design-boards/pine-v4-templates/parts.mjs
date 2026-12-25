// Shared strict-CSP HTML primitives for Board 005 templates. Matches pine-v4-kit/app/tokens.css + components.css + templates.css.
export const ico = (name) => `<svg class="ico" aria-hidden="true"><use href="/assets/icons.svg#${name}"/></svg>`;
export const btn = (label, cls = '', attributes = '') => `<button class="btn${cls ? ` ${cls}` : ''}"${attributes ? ` ${attributes}` : ''}><span>${label}</span></button>`;

const STATUS = { saved: ['', 'check', 'Saved'], copying: [' busy', 'up', 'Copying'], failed: [' gap', 'close', 'Not saved'] };
export const tick = (status = 'saved') => `<span class="tick${STATUS[status][0]}">${ico(STATUS[status][1])}<span class="sr-only">${STATUS[status][2]}</span></span>`;

const layer = (name, cls = '') => `<picture><source media="(max-width: 759.9px)" srcset="/assets/hero/phone-${name}.webp"><img${cls ? ` class="${cls}"` : ''} src="/assets/hero/desktop-${name}.webp" alt=""></picture>`;
export const heroArt = () => `<div class="hero-art" aria-hidden="true">${layer('sky')}${layer('aurora', 'aurora')}${layer('pine')}</div>`;

export const frame = (on, main) => `<a class="skip" href="#main">Skip to content</a><div class="app"><header class="side"><a class="brand" href="/clips"><img src="/assets/icon.png" alt="" width="44" height="44">Everkeep</a><nav class="nav" aria-label="Main">${['Clips', 'Incidents', 'Settings'].map((item) => `<a href="/${item.toLowerCase()}"${item === on ? ' aria-current="page"' : ''}>${ico(item.toLowerCase())}${item}</a>`).join('')}</nav></header><main class="main" id="main">${main}</main></div>`;

export const page = (title, body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} — Everkeep</title><link rel="icon" href="/assets/icon.png">
<link rel="stylesheet" href="/assets/tokens.css"><link rel="stylesheet" href="/assets/components.css"><link rel="stylesheet" href="/assets/templates.css"></head><body>${body}</body></html>
`;
