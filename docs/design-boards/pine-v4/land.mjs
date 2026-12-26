// Landscapes behind the pine: sky, white moon, aurora, ridges and tree line.
import { curtain, moon as moonDisc, pineParts } from './pine.mjs';
const SKY = {
  night: { top: '#04241a', low: '#0d5a40', far: '#137050', mid: '#0a4631', near: '#042117' },
  day: { top: '#6fcb9d', mist: '#b9e6c4', low: '#fbf0d0', far: '#a5dcb8', mid: '#57b483', near: '#187650' },
  dawn: { top: '#127550', mist: '#6cc495', low: '#f9dfae', far: '#8fcf9f', mid: '#2c9264', near: '#0a4631' },
};
const n = (value) => Number(value.toFixed(1));
const wave = (x, seed) => Math.sin(x / 97 + seed) * 0.5 + Math.sin(x / 41 + seed * 2.3) * 0.28 + Math.sin(x / 190 + seed * 0.7) * 0.6;
const ridge = (w, h, y, amp, seed, fill, from = 0) => {
  const points = [];
  for (let x = 0; x < w + 16; x += 16) points.push(`${x} ${n(y - wave(x + from, seed) * amp)}`);
  return `<path d="M0 ${h}L${points.join('L')}L${w} ${h}Z" fill="${fill}"/>`;
};
// Small far-away pines standing on a ridge.
const grove = (w, y, amp, seed, size, fill, from = 0) => {
  let d = '';
  for (let i = Math.floor(from / (size * 0.62)); i * size * 0.62 - from < w + size; i++) {
    const world = i * size * 0.62;
    const x = world - from;
    const r = Math.abs(Math.sin(i * 12.9898 + seed * 7.7) * 43758.5) % 1;
    if (r < 0.22) continue;
    const s = size * (0.55 + r * 0.7);
    const base = y - wave(world, seed) * amp + 4;
    d += `M${n(x)} ${n(base - s)}L${n(x + s * 0.17)} ${n(base - s * 0.6)}H${n(x + s * 0.1)}L${n(x + s * 0.25)} ${n(base - s * 0.28)}H${n(x + s * 0.15)}L${n(x + s * 0.32)} ${n(base)}H${n(x - s * 0.32)}L${n(x - s * 0.15)} ${n(base - s * 0.28)}H${n(x - s * 0.25)}L${n(x - s * 0.1)} ${n(base - s * 0.6)}H${n(x - s * 0.17)}Z`;
  }
  return `<path d="${d}" fill="${fill}"/>`;
};
let serial = 0;
/** A landscape. `tree` is { x, y, scale } with x, y at the foot of the trunk. `moon` is [x, y, r].
 *  `glow` is [x, reach] for the aurora; it sits behind the tree unless told otherwise. `from` shifts the ridges, so frames join up.
 *  `words` is [x, y, w, h], a box of text that stars must stay out of. */
export function land({ w, h, sky = 'night', moon, horizon = h * 0.8, tree, trees = [], from = 0, grovesize = 46, glow, words, cls = '' }) {
  const id = `l${++serial}`;
  const c = SKY[sky];
  const night = sky === 'night';
  const main = (t) => `<g transform="translate(${n(t.x - 100 * t.scale)} ${n(t.y - 240 * t.scale)}) scale(${t.scale})">${pineParts({ palette: night ? 'deep' : 'day', ...t })}</g>`;
  const dots = night ? Array.from({ length: 30 }, (_, i) => {
    const x = (Math.abs(Math.sin(i * 91.7)) * 9999) % w;
    const y = (Math.abs(Math.sin(i * 47.3)) * 7777) % (horizon * 0.7);
    if (words && x > words[0] && x < words[0] + words[2] && y > words[1] && y < words[1] + words[3]) return '';
    return `<circle cx="${n(x)}" cy="${n(y)}" r="${n(0.7 + (i % 3) * 0.5)}" fill="#fff" opacity="${n(0.3 + (i % 4) * 0.18)}"/>`;
  }).join('') : '';
  const [gx, reach] = glow ?? (tree ? [tree.x, tree.scale * 230] : [w / 2, 0]);
  const tall = tree ? tree.scale * 240 : h * 0.5;
  const foot = horizon - grovesize * 0.35;
  const aurora = night && reach ? `<ellipse class="glow" cx="${gx}" cy="${n(foot - tall * 0.28)}" rx="${n(reach)}" ry="${n(tall * 0.72)}" fill="url(#${id}a)"/><g class="rays" filter="url(#${id}q)">${curtain({ from: gx - reach * 1.5, to: gx + reach * 1.5, step: reach / 14, id, foot: foot - tall * 0.04, tall: tall * 0.62, middle: gx, reach })}</g>` : '';
  return `<svg class="land ${cls}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${c.top}"/>${c.mist ? `<stop offset=".5" stop-color="${c.mist}"/>` : ''}<stop offset="1" stop-color="${c.low}"/></linearGradient><radialGradient id="${id}h"><stop offset=".5" stop-color="#f2fff9" stop-opacity=".6"/><stop offset="1" stop-color="#d5ffec" stop-opacity="0"/></radialGradient><radialGradient id="${id}a"><stop stop-color="#b9ffdf" stop-opacity=".9"/><stop offset=".35" stop-color="#5fefae" stop-opacity=".7"/><stop offset=".65" stop-color="#2bc983" stop-opacity=".3"/><stop offset="1" stop-color="#1aa468" stop-opacity="0"/></radialGradient><linearGradient id="${id}c" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#59f0ad" stop-opacity="0"/><stop offset=".7" stop-color="#59f0ad" stop-opacity=".7"/><stop offset="1" stop-color="#b6ffdf" stop-opacity=".95"/></linearGradient><filter id="${id}q" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${n(reach * 0.015)} ${n(tall * 0.03)}"/></filter></defs>
<rect width="${w}" height="${h}" fill="url(#${id}s)"/>${dots}${aurora}${moon ? `<circle class="halo" cx="${moon[0]}" cy="${moon[1]}" r="${n(moon[2] * 1.7)}" fill="url(#${id}h)"/>${moonDisc(...moon, id)}` : ''}
${ridge(w, h, horizon - grovesize * 0.9, grovesize * 0.7, 1.4, c.far, from)}${grove(w, horizon - grovesize * 0.25, grovesize * 0.4, 3.1, grovesize, c.mid, from)}${ridge(w, h, horizon - grovesize * 0.25, grovesize * 0.4, 3.1, c.mid, from)}${ridge(w, h, horizon + grovesize * 0.3, grovesize * 0.18, 5.2, c.near, from)}
${[...trees, ...(tree ? [tree] : [])].map(main).join('')}</svg>`;
}
