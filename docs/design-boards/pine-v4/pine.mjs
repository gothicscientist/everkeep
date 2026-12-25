// The Everkeep pine. One drawing used everywhere: icon, brand, app, listing and motion.
// The mark sits in a 200 x 242 box: three boughs on a plain dark trunk. It never changes shape.
const n = (value) => Number(value.toFixed(1));
const BOUGHS = [{ top: 76, base: 194, half: 94 }, { top: 36, base: 136, half: 73 }, { top: 2, base: 80, half: 48 }];
// One side of a bough: a swooping top edge, a tip, then a fringe of needles underneath.
const side = ({ top, base, half }, dir) => {
  const h = base - top;
  const p = (x, y) => `${n(100 + dir * half * x)} ${n(top + h * y)}`;
  return { edge: `C${p(0.1, 0.36)} ${p(0.44, 0.7)} ${p(0.97, 0.87)}`, back: (k) => `C${p(0.44 - 0.2 * k, 0.7 + 0.45 * k)} ${p(0.1 - 0.35 * k, 0.36 + 0.6 * k)} ${p(0, 0)}`,
    fringe: `Q${p(1.03, 0.9)} ${p(0.98, 0.935)}Q${p(0.86, 0.985)} ${p(0.74, 0.93)}Q${p(0.68, 1.02)} ${p(0.57, 1.035)}Q${p(0.5, 1.03)} ${p(0.46, 0.965)}Q${p(0.38, 1.07)} ${p(0.27, 1.085)}Q${p(0.2, 1.07)} ${p(0.17, 0.99)}Q${p(0.1, 1.09)} ${p(0, 1.115)}` };
};
const half = (tier, dir) => { const s = side(tier, dir); return `M100 ${tier.top}${s.edge}${s.fringe}Z`; };
const rim = (tier, dir, k) => { const s = side(tier, dir); return `M100 ${tier.top}${s.edge}${s.back(k)}Z`; };
const TRUNK = 'M88 184C90 208 88 226 76 240Q88 236 95 241Q100 237 105 241Q112 236 124 240C112 226 110 208 112 184Z';

const PALETTES = {
  night: { lit: ['#2c9a69', '#0b5035'], shade: ['#126040', '#04271a'], bark: ['#0d2a1e', '#03130c'], rim: '#f0fff7' },
  deep: { lit: ['#1f7f56', '#073b28'], shade: ['#0c4a33', '#021a11'], bark: ['#0a2219', '#020d08'], rim: '#f0fff7' },
  day: { lit: ['#4cc78b', '#178453'], shade: ['#1d8d5b', '#0a4c33'], bark: ['#3a3226', '#221c14'], rim: '#f4fff8' },
};
let serial = 0;
/** Inner SVG of the pine. `rims` is the moonlight on the boughs: 0 none, 1 normal, 2 with a glow. */
export function pineParts({ palette = 'night', rims = 1 } = {}) {
  const id = `p${++serial}`;
  const c = PALETTES[palette];
  const grad = (name, [a, b]) => `<linearGradient id="${id}${name}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
  const light = (tier) => (rims > 1 ? `<path d="${rim(tier, -1, 0.1)}${rim(tier, 1, 0.1)}" fill="#fff" stroke="#fff" stroke-width="3" filter="url(#${id}g)" opacity=".9"/><path d="${rim(tier, -1, 0.17)}${rim(tier, 1, 0.13)}" fill="#fff"/>` : `<path d="${rim(tier, -1, 0.13)}" fill="${c.rim}" fill-opacity=".85"/><path d="${rim(tier, 1, 0.07)}" fill="${c.rim}" fill-opacity=".4"/>`);
  return `<defs>${grad('l', c.lit)}${grad('d', c.shade)}${grad('b', c.bark)}<filter id="${id}s" x="-20%" y="-10%" width="140%" height="140%" color-interpolation-filters="sRGB"><feDropShadow dx="0" dy="6" stdDeviation="4" flood-color="#021a10" flood-opacity=".55"/></filter>${rims > 1 ? `<filter id="${id}g" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3.4"/></filter>` : ''}</defs><path d="${TRUNK}" fill="url(#${id}b)"/>${BOUGHS.map((tier) => `<g filter="url(#${id}s)"><path d="${half(tier, -1)}" fill="url(#${id}l)"/><path d="${half(tier, 1)}" fill="url(#${id}d)"/>${rims ? light(tier) : ''}</g>`).join('')}`;
}
/** One-colour mark. */
export const pineFlat = (style = '') => `<svg class="flat" viewBox="0 0 200 242" style="${style}" aria-hidden="true"><g fill="currentColor"><path d="${TRUNK}"/>${BOUGHS.map((t) => `<path d="${half(t, -1)}${half(t, 1)}"/>`).join('')}</g></svg>`;

/** A crisp white full moon with faint grey seas. */
export const moon = (x, y, r, id) => `<defs><linearGradient id="${id}m" x1=".2" y1="0" x2=".7" y2="1"><stop stop-color="#fff"/><stop offset=".6" stop-color="#f8fcfa"/><stop offset="1" stop-color="#dbe9e3"/></linearGradient></defs><g class="moon"><circle cx="${x}" cy="${y}" r="${r}" fill="url(#${id}m)"/><filter id="${id}z" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${n(r * 0.045)}"/></filter><g fill="#a9c4b9" opacity=".24" filter="url(#${id}z)">${[[-0.46, -0.3, 0.2], [-0.24, -0.46, 0.15], [-0.58, -0.02, 0.13], [0.5, -0.34, 0.15], [0.64, -0.12, 0.12], [0.24, -0.68, 0.06], [-0.5, 0.42, 0.08], [0.56, 0.36, 0.12]].map(([a, b, s]) => `<circle cx="${n(x + a * r)}" cy="${n(y + b * r)}" r="${n(s * r)}"/>`).join('')}</g></g>`;
const radial = (id, stops) => `<radialGradient id="${id}">${stops.map(([at, color, alpha]) => `<stop offset="${at}" stop-color="${color}" stop-opacity="${alpha}"/>`).join('')}</radialGradient>`;
const stars = (list, color = '#fff') => list.map(([x, y, r, o = 0.9]) => `<circle cx="${x}" cy="${y}" r="${r * 3.2}" fill="${color}" opacity="${o * 0.16}"/><circle cx="${x}" cy="${y}" r="${r}" fill="${color}" opacity="${o}"/>`).join('');
const RIDGE = 'M0 800L64 752L112 776L190 716L262 768L330 744L420 770L500 748L604 772L700 740L768 774L842 704L912 766L962 742L1024 786V1024H0Z';
const GROUND = 'M0 930Q250 884 512 904T1024 898V1024H0Z';
const tree = (x, scale, foot, rims, palette = 'night') => `<g transform="translate(${x - 100 * scale} ${foot - 240 * scale}) scale(${scale})">${pineParts({ rims, palette })}</g>`;

// Aurora: upright rays that hang from a waving line, bright at the foot.
export const curtain = ({ from, to, step, id, foot, tall, middle, reach }) => {
  let d = '';
  for (let x = from; x < to; x += step) {
    const u = ((x - middle) / reach) * 6.2;
    const low = foot + (Math.sin(u * 0.55) * 0.2 - u * 0.022) * tall;
    const high = tall * (0.78 + Math.sin(u * 1.9) * 0.22 + Math.sin(u * 4.8) * 0.13);
    const fade = Math.exp(-(((x - middle) / reach) ** 4) * 0.45);
    d += `<rect x="${n(x)}" y="${n(low - high)}" width="${n(step + 1)}" height="${n(high)}" fill="url(#${id}c)" opacity="${n((0.62 + Math.sin(u * 2.8) * 0.3) * fade)}"/>`;
  }
  return d;
};
/** Four icons, one per glow. Each returns { sky, body } drawn in a 1024 box. */
const GLOWS = {
  // A: full moon behind the pine, silver light along every bough.
  moonlight: (id) => ({ sky: ['#0d4a35', '#04231a'], body: `<defs>${radial(`${id}h`, [[0.54, '#eafff6', 0.7], [0.66, '#a9efd0', 0.3], [1, '#4fc795', 0]])}</defs>${stars([[120, 150, 6], [214, 300, 4, 0.7], [900, 128, 7], [946, 330, 4, 0.7], [96, 470, 4, 0.6], [820, 60, 4, 0.7], [330, 66, 4, 0.6], [934, 540, 5, 0.6]])}<circle cx="512" cy="424" r="640" fill="url(#${id}h)"/>${moon(512, 424, 354, id)}<path d="${RIDGE}" fill="#17694b"/><path d="${GROUND}" fill="#031a11"/>${tree(512, 3.7, 942, 2)}` }),
  // B: mint aurora behind the pine, moon tucked at its shoulder.
  aurora: (id) => ({ sky: ['#04241a', '#0a4b35'], body: `<defs>${radial(`${id}h`, [[0, '#c9ffe6', 1], [0.3, '#6ff5b8', 0.9], [0.52, '#2fd18a', 0.55], [0.78, '#1aa468', 0.18], [1, '#1aa468', 0]])}${radial(`${id}w`, [[0.5, '#f2fff9', 0.6], [1, '#d5ffec', 0]])}<linearGradient id="${id}c" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#59f0ad" stop-opacity="0"/><stop offset=".7" stop-color="#59f0ad" stop-opacity=".75"/><stop offset="1" stop-color="#b6ffdf" stop-opacity=".95"/></linearGradient><filter id="${id}q" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9 22"/></filter></defs>${stars([[132, 118, 6], [300, 74, 4, 0.7], [60, 300, 4, 0.6], [930, 90, 5, 0.8], [470, 60, 4, 0.5]])}<circle class="glow" cx="512" cy="560" r="620" fill="url(#${id}h)"/><g filter="url(#${id}q)">${curtain({ from: -60, to: 1090, step: 24, id, foot: 600, tall: 390, middle: 512, reach: 620 })}</g><circle cx="690" cy="318" r="370" fill="url(#${id}w)"/>${moon(690, 318, 226, id)}<path d="${RIDGE}" fill="#1c8a5e"/><path d="${GROUND}" fill="#031a11"/>${tree(512, 3.7, 942, 1, 'deep')}` }),
  // C: one warm star above the tip.
  star: (id) => ({ sky: ['#072c20', '#0d5139'], body: `<defs>${radial(`${id}h`, [[0.55, '#eafff6', 0.4], [1, '#c9f0e0', 0]])}${radial(`${id}k`, [[0, '#fff3cf', 1], [0.16, '#ffd98a', 0.75], [0.45, '#ffc861', 0.25], [1, '#ffc861', 0]])}</defs>${stars([[130, 210, 5, 0.6], [900, 260, 5, 0.6], [220, 420, 4, 0.5], [860, 500, 4, 0.5]])}<circle cx="512" cy="606" r="470" fill="url(#${id}h)"/>${moon(512, 620, 282, id)}<path d="${RIDGE}" fill="#17694b"/><path d="${GROUND}" fill="#031a11"/>${tree(512, 2.72, 940, 1, 'deep')}<circle class="glow" cx="512" cy="148" r="250" fill="url(#${id}k)"/><path d="M512 44Q520 140 616 148Q520 156 512 252Q504 156 408 148Q504 140 512 44Z" fill="#fff6dc"/>` }),
  // D: fireflies and a warm horizon.
  fireflies: (id) => ({ sky: ['#06281d', '#12573d'], body: `<defs>${radial(`${id}h`, [[0.55, '#f2fff9', 0.4], [1, '#d9ffee', 0]])}${radial(`${id}o`, [[0, '#ffcf70', 0.95], [0.5, '#ffb648', 0.4], [1, '#ffb648', 0]])}${radial(`${id}y`, [[0, '#fffbe6', 1], [0.17, '#ffe28f', 1], [0.36, '#ffc64f', 0.42], [1, '#ffc64f', 0]])}${radial(`${id}n`, [[0, '#f4fff9', 1], [0.17, '#b4ffd9', 1], [0.36, '#5ff0ad', 0.42], [1, '#5ff0ad', 0]])}</defs><circle cx="424" cy="380" r="470" fill="url(#${id}h)"/>${moon(424, 380, 276, id)}<ellipse cx="512" cy="820" rx="640" ry="210" fill="url(#${id}o)"/><path d="${RIDGE}" fill="#1c7350"/><path d="${GROUND}" fill="#031a11"/>${tree(512, 3.7, 942, 1, 'deep')}${[[136, 640, 118, 'y'], [212, 800, 84, 'n'], [880, 566, 128, 'y'], [800, 350, 88, 'n'], [702, 168, 84, 'y'], [70, 432, 66, 'n'], [936, 800, 92, 'n'], [806, 868, 84, 'y'], [926, 250, 56, 'y']].map(([x, y, r, k]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#${id}${k})"/>`).join('')}` }),
};
export const DEFAULT_GLOW = 'aurora';
/** App icon, 1024 x 1024. The store rounds the corners. */
export const icon = (style = '', glow = DEFAULT_GLOW) => { const id = `i${++serial}`; const { sky, body } = GLOWS[glow](id); return `<svg class="icon" viewBox="0 0 1024 1024" style="${style}" aria-hidden="true"><defs><linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs><rect width="1024" height="1024" fill="url(#${id}b)"/>${body}</svg>`; };
