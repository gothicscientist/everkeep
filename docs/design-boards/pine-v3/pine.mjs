// The Everkeep pine. One drawing used everywhere: icon, brand, app, listing and motion.
// The mark sits in a 200 x 236 box. Boughs are drawn bottom to top, so upper ones shade lower ones.
const n = (value) => Number(value.toFixed(1));
/** Boughs for a pine whose tip is at `top`. More boughs make a taller, older tree. */
export function boughsFor(count = 3, top = 2) {
  if (count === 3) return [{ top: top + 74, base: 194, half: 94 }, { top: top + 34, base: 136, half: 73 }, { top, base: 80, half: 48 }];
  const list = [];
  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1);
    const base = 194 - (194 - top - 66) * t;
    list.push({ base, half: 94 - 50 * t, top: i === count - 1 ? top : base - (118 - 42 * t) });
  }
  return list;
}
// One side of a bough: a swooping top edge, a tip, then a fringe of needles underneath.
const side = ({ top, base, half }, dir) => {
  const h = base - top;
  const p = (x, y) => `${n(100 + dir * half * x)} ${n(top + h * y)}`;
  return { edge: `C${p(0.1, 0.36)} ${p(0.44, 0.7)} ${p(0.97, 0.87)}`, back: `C${p(0.42, 0.745)} ${p(0.065, 0.42)} ${p(0, 0)}`,
    fringe: `Q${p(1.03, 0.9)} ${p(0.98, 0.935)}Q${p(0.86, 0.985)} ${p(0.74, 0.93)}Q${p(0.68, 1.02)} ${p(0.57, 1.035)}Q${p(0.5, 1.03)} ${p(0.46, 0.965)}Q${p(0.38, 1.07)} ${p(0.27, 1.085)}Q${p(0.2, 1.07)} ${p(0.17, 0.99)}Q${p(0.1, 1.09)} ${p(0, 1.115)}` };
};
const half = (tier, dir) => { const s = side(tier, dir); return `M100 ${n(tier.top)}${s.edge}${s.fringe}Z`; };
export const DOOR = 'M86 226V192a14 14 0 0 1 28 0V226Z';

const PALETTES = {
  day: { lit: ['#74e3a4', '#23a267'], shade: ['#27a066', '#0b5a3b'], rim: '#dcffe6' },
  dusk: { lit: ['#4fcb8b', '#137a4d'], shade: ['#15734a', '#073a27'], rim: '#ffe9a8' },
};
let serial = 0;
/** Inner SVG of the pine. `lit` turns on the light in the trunk. */
export function pineParts({ palette = 'day', lit = true, count = 3, top = 2, glow = 1 } = {}) {
  const id = `p${++serial}`;
  const c = PALETTES[palette];
  const grad = (name, [a, b]) => `<linearGradient id="${id}${name}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
  const boughs = boughsFor(count, top).map((tier, i) => `<g class="bough" style="--i:${i}" filter="url(#${id}s)"><path d="${half(tier, -1)}" fill="url(#${id}l)"/><path d="${half(tier, 1)}" fill="url(#${id}d)"/><path d="M100 ${n(tier.top)}${side(tier, -1).edge}${side(tier, -1).back}Z" fill="${c.rim}" fill-opacity=".7"/></g>`).join('');
  return `<defs>${grad('l', c.lit)}${grad('d', c.shade)}<linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff3c4"/><stop offset=".5" stop-color="#ffcb52"/><stop offset="1" stop-color="#f39a2b"/></linearGradient><radialGradient id="${id}h"><stop stop-color="#ffd76e" stop-opacity=".95"/><stop offset=".4" stop-color="#ffb63d" stop-opacity=".42"/><stop offset="1" stop-color="#ffb63d" stop-opacity="0"/></radialGradient><filter id="${id}s" x="-20%" y="-10%" width="140%" height="140%" color-interpolation-filters="sRGB"><feDropShadow dx="0" dy="6" stdDeviation="4" flood-color="#032015" flood-opacity=".5"/></filter></defs><g class="crown">${boughs}</g>${lit ? `<g class="light"><circle class="glow" cx="100" cy="206" r="${n(46 * glow)}" fill="url(#${id}h)"/><path d="${DOOR}" fill="url(#${id}g)"/></g>` : `<path class="light" d="${DOOR}" fill="#7a4a22"/>`}`;
}
export const pine = (options = {}) => { const top = options.top ?? 2; const y = Math.min(0, top - 4); return `<svg class="pine ${options.cls ?? ''}" viewBox="0 ${y} 200 ${230 - y}" style="${options.style ?? ''}" aria-hidden="true">${pineParts(options)}</svg>`; };
/** One-colour mark. The doorway is cut out. */
export const pineFlat = (style = '') => { const id = `p${++serial}`; return `<svg class="flat" viewBox="0 0 200 230" style="${style}" aria-hidden="true"><mask id="${id}"><rect width="200" height="230" fill="#fff"/><path d="${DOOR}" fill="#000"/></mask><g mask="url(#${id})" fill="currentColor">${boughsFor().map((t) => `<path d="${half(t, -1)}${half(t, 1)}"/>`).join('')}</g></svg>`; };
/** App icon, 1024 x 1024. The store rounds the corners. */
export const icon = (style = '') => { const id = `p${++serial}`; return `<svg class="icon" viewBox="0 0 1024 1024" style="${style}" aria-hidden="true"><defs><linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#0f6243"/><stop offset=".75" stop-color="#083626"/></linearGradient><linearGradient id="${id}u" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ffe794"/><stop offset=".55" stop-color="#ffbd49"/><stop offset="1" stop-color="#ee7d2b"/></linearGradient><radialGradient id="${id}a"><stop offset=".68" stop-color="#ffc75a" stop-opacity=".5"/><stop offset="1" stop-color="#ffc75a" stop-opacity="0"/></radialGradient><radialGradient id="${id}f"><stop stop-color="#ffc24b" stop-opacity=".8"/><stop offset="1" stop-color="#ffc24b" stop-opacity="0"/></radialGradient></defs>
<rect width="1024" height="1024" fill="url(#${id}b)"/><circle cx="512" cy="452" r="500" fill="url(#${id}a)"/><circle cx="512" cy="452" r="368" fill="url(#${id}u)"/>
<path d="M0 776 L70 716 L120 744 L200 668 L268 730 L330 700 L420 776 L600 776 L700 694 L764 736 L838 656 L910 728 L960 702 L1024 760V1024H0Z" fill="#0e5a3e"/>
<path d="M0 842Q250 770 512 806T1024 800V1024H0Z" fill="#052a1c"/><ellipse cx="512" cy="916" rx="330" ry="58" fill="url(#${id}f)"/>
<g transform="translate(92 46) scale(4.2 3.86)">${pineParts({ palette: 'dusk', glow: 1.05 })}</g></svg>`; };
