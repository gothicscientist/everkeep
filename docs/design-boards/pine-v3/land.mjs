// Landscapes behind the pine: sky, sun, ridges and tree line. Same light in every picture.
import { boughsFor, pineParts } from './pine.mjs';
const SKY = {
  dusk: { top: '#0a4a33', low: '#15714e', sun: ['#ffe794', '#ffbd49', '#ee7d2b'], far: '#0f6044', mid: '#0a4631', near: '#052a1c', halo: '#ffc75a' },
  night: { top: '#042217', low: '#0c4a34', sun: ['#fff6d6', '#ffe3a0', '#ffd27a'], far: '#0b4632', mid: '#073323', near: '#031b12', halo: '#ffe3a0' },
  day: { top: '#cdeed6', low: '#fdf1cf', sun: ['#fff3c4', '#ffd77a', '#ffc24b'], far: '#a9dcb8', mid: '#5fb888', near: '#1c7f56', halo: '#fff0b8' },
  gold: { top: '#ffcf62', low: '#f59435', sun: ['#fff6d2', '#ffe9a4', '#ffd873'], far: '#dd7c2a', mid: '#1b7a52', near: '#0a4631', halo: '#fff0b8' },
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
/** A landscape. `tree` is { x, y, scale, count, top, lit } with x, y at the foot of the trunk. `from` shifts the ridges, so frames join up. */
export function land({ w, h, sky = 'dusk', sun, horizon = h * 0.8, tree, trees = [], from = 0, stars = sky === 'night', grovesize = 46, cls = '' }) {
  const id = `l${++serial}`;
  const c = SKY[sky];
  const main = (t) => `<g transform="translate(${n(t.x - 100 * t.scale)} ${n(t.y - 226 * t.scale)}) scale(${t.scale})"><ellipse class="pool" cx="100" cy="227" rx="66" ry="9" fill="url(#${id}p)"/><g class="live">${pineParts({ palette: sky === 'day' ? 'day' : 'dusk', ...t })}</g></g>`;
  const dots = stars ? Array.from({ length: 34 }, (_, i) => `<circle cx="${n((Math.abs(Math.sin(i * 91.7)) * 9999) % w)}" cy="${n((Math.abs(Math.sin(i * 47.3)) * 7777) % (horizon * 0.8))}" r="${n(0.8 + (i % 3) * 0.6)}" fill="#ffedb8" opacity="${n(0.3 + (i % 4) * 0.2)}"/>`).join('') : '';
  return `<svg class="land ${cls}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${c.top}"/><stop offset="1" stop-color="${c.low}"/></linearGradient><linearGradient id="${id}u" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${c.sun[0]}"/><stop offset=".55" stop-color="${c.sun[1]}"/><stop offset="1" stop-color="${c.sun[2]}"/></linearGradient><radialGradient id="${id}h"><stop offset=".3" stop-color="${c.halo}" stop-opacity=".55"/><stop offset="1" stop-color="${c.halo}" stop-opacity="0"/></radialGradient><radialGradient id="${id}p"><stop stop-color="#ffc24b" stop-opacity=".75"/><stop offset="1" stop-color="#ffc24b" stop-opacity="0"/></radialGradient></defs>
<rect width="${w}" height="${h}" fill="url(#${id}s)"/>${dots}${sun ? `<circle class="halo" cx="${sun[0]}" cy="${sun[1]}" r="${n(sun[2] * 1.75)}" fill="url(#${id}h)"/><circle class="sun" cx="${sun[0]}" cy="${sun[1]}" r="${sun[2]}" fill="url(#${id}u)"/>` : ''}
${ridge(w, h, horizon - grovesize * 0.9, grovesize * 0.7, 1.4, c.far, from)}${grove(w, horizon - grovesize * 0.25, grovesize * 0.4, 3.1, grovesize, c.mid, from)}${ridge(w, h, horizon - grovesize * 0.25, grovesize * 0.4, 3.1, c.mid, from)}${ridge(w, h, horizon + grovesize * 0.3, grovesize * 0.18, 5.2, c.near, from)}
${[...trees, ...(tree ? [tree] : [])].map(main).join('')}</svg>`;
}
export { boughsFor };
