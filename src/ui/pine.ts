/**
 * Pine v4 Aurora vector marks and landscapes (ported directly from
 * docs/design-boards/pine-v4/{pine,land}.mjs).
 *
 * Signature brand: layered evergreen pine with a clean grounded trunk,
 * luminous crisp white moon, and mint aurora curtain (.glow / .rays)
 * controlled by `.is-live` in motion.css. When saving stops, the aurora
 * turns off while the pine stays crisp and undimmed.
 */

const n = (value: number) => Number(value.toFixed(1));

const BOUGHS = [
  { top: 76, base: 194, half: 94 },
  { top: 36, base: 136, half: 73 },
  { top: 2, base: 80, half: 48 },
];

const TRUNK =
  'M88 184C90 208 88 226 76 240Q88 236 95 241Q100 237 105 241Q112 236 124 240C112 226 110 208 112 184Z';

function side(tier: { top: number; base: number; half: number }, dir: number) {
  const h = tier.base - tier.top;
  const p = (x: number, y: number) => `${n(100 + dir * tier.half * x)} ${n(tier.top + h * y)}`;
  return {
    edge: `C${p(0.1, 0.36)} ${p(0.44, 0.7)} ${p(0.97, 0.87)}`,
    back: (k: number) =>
      `C${p(0.44 - 0.2 * k, 0.7 + 0.45 * k)} ${p(0.1 - 0.35 * k, 0.36 + 0.6 * k)} ${p(0, 0)}`,
    fringe: `Q${p(1.03, 0.9)} ${p(0.98, 0.935)}Q${p(0.86, 0.985)} ${p(0.74, 0.93)}Q${p(0.68, 1.02)} ${p(0.57, 1.035)}Q${p(0.5, 1.03)} ${p(0.46, 0.965)}Q${p(0.38, 1.07)} ${p(0.27, 1.085)}Q${p(0.2, 1.07)} ${p(0.17, 0.99)}Q${p(0.1, 1.09)} ${p(0, 1.115)}`,
  };
}

const half = (tier: (typeof BOUGHS)[number], dir: number) => {
  const s = side(tier, dir);
  return `M100 ${tier.top}${s.edge}${s.fringe}Z`;
};

const rim = (tier: (typeof BOUGHS)[number], dir: number, k: number) => {
  const s = side(tier, dir);
  return `M100 ${tier.top}${s.edge}${s.back(k)}Z`;
};

function pineParts(id: string): string {
  return `<defs>
<linearGradient id="${id}l" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#1f7f56"/><stop offset="1" stop-color="#073b28"/></linearGradient>
<linearGradient id="${id}d" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#0c4a33"/><stop offset="1" stop-color="#021a11"/></linearGradient>
<linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#0a2219"/><stop offset="1" stop-color="#020d08"/></linearGradient>
</defs>
<path d="${TRUNK}" fill="url(#${id}b)"/>
${BOUGHS.map(
  (tier) =>
    `<g><path d="${half(tier, -1)}" fill="url(#${id}l)"/><path d="${half(tier, 1)}" fill="url(#${id}d)"/><path d="${rim(tier, -1, 0.13)}" fill="#f0fff7" fill-opacity=".8"/><path d="${rim(tier, 1, 0.07)}" fill="#f0fff7" fill-opacity=".35"/></g>`,
).join('')}`;
}

function moonDisc(x: number, y: number, r: number, id: string): string {
  const craters: [number, number, number][] = [
    [-0.46, -0.3, 0.2],
    [-0.24, -0.46, 0.15],
    [-0.58, -0.02, 0.13],
    [0.5, -0.34, 0.15],
    [0.64, -0.12, 0.12],
    [0.24, -0.68, 0.06],
  ];
  return `<defs><linearGradient id="${id}m" x1=".2" y1="0" x2=".7" y2="1"><stop stop-color="#fff"/><stop offset=".6" stop-color="#f8fcfa"/><stop offset="1" stop-color="#dbe9e3"/></linearGradient></defs>
<g class="moon"><circle cx="${x}" cy="${y}" r="${r}" fill="url(#${id}m)"/><g fill="#a9c4b9" opacity=".22">${craters
    .map(([a, b, s]) => `<circle cx="${n(x + a * r)}" cy="${n(y + b * r)}" r="${n(s * r)}"/>`)
    .join('')}</g></g>`;
}

function auroraCurtain(opts: {
  from: number;
  to: number;
  step: number;
  id: string;
  foot: number;
  tall: number;
  middle: number;
  reach: number;
}): string {
  const { from, to, step, id, foot, tall, middle, reach } = opts;
  let d = '';
  for (let x = from; x < to; x += step) {
    const u = ((x - middle) / reach) * 6.2;
    const low = foot + (Math.sin(u * 0.55) * 0.2 - u * 0.022) * tall;
    const high = tall * (0.78 + Math.sin(u * 1.9) * 0.22 + Math.sin(u * 4.8) * 0.13);
    const fade = Math.exp(-(((x - middle) / reach) ** 4) * 0.45);
    d += `<rect x="${n(x)}" y="${n(low - high)}" width="${n(step + 1)}" height="${n(high)}" fill="url(#${id}c)" opacity="${n((0.62 + Math.sin(u * 2.8) * 0.3) * fade)}"/>`;
  }
  return d;
}

const wave = (x: number, seed: number) =>
  Math.sin(x / 97 + seed) * 0.5 +
  Math.sin(x / 41 + seed * 2.3) * 0.28 +
  Math.sin(x / 190 + seed * 0.7) * 0.6;

function ridge(w: number, h: number, y: number, amp: number, seed: number, fill: string): string {
  const points: string[] = [];
  for (let x = 0; x < w + 16; x += 16) points.push(`${x} ${n(y - wave(x, seed) * amp)}`);
  return `<path d="M0 ${h}L${points.join('L')}L${w} ${h}Z" fill="${fill}"/>`;
}

/** Pine v4 Aurora square app icon (Option B: mint aurora + white moon + grounded pine). */
export function auroraIconSvg(id = 'ico'): string {
  const RIDGE =
    'M0 800L64 752L112 776L190 716L262 768L330 744L420 770L500 748L604 772L700 740L768 774L842 704L912 766L962 742L1024 786V1024H0Z';
  const GROUND = 'M0 930Q250 884 512 904T1024 898V1024H0Z';
  return `<svg class="icon" viewBox="0 0 1024 1024" aria-hidden="true">
<defs>
<linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#04241a"/><stop offset="1" stop-color="#0a4b35"/></linearGradient>
<radialGradient id="${id}h"><stop offset="0" stop-color="#c9ffe6" stop-opacity="1"/><stop offset=".35" stop-color="#6ff5b8" stop-opacity=".85"/><stop offset=".75" stop-color="#1aa468" stop-opacity=".2"/><stop offset="1" stop-color="#1aa468" stop-opacity="0"/></radialGradient>
<radialGradient id="${id}w"><stop offset=".5" stop-color="#f2fff9" stop-opacity=".55"/><stop offset="1" stop-color="#d5ffec" stop-opacity="0"/></radialGradient>
</defs>
<rect width="1024" height="1024" fill="url(#${id}b)"/>
<circle cx="512" cy="560" r="600" fill="url(#${id}h)"/>
<circle cx="690" cy="318" r="350" fill="url(#${id}w)"/>
${moonDisc(690, 318, 220, id)}
<path d="${RIDGE}" fill="#1c8a5e"/>
<path d="${GROUND}" fill="#031a11"/>
<g transform="translate(142 54) scale(3.7)">${pineParts(`${id}p`)}</g>
</svg>`;
}

/** Square stage for the pine and moon. The moon sits right of the lowest bough, so they never touch. */
const STAGE = { size: 240, pineX: 78, moonX: 190, moonY: 67, moonR: 33, scale: 0.72 };

/**
 * Aurora night landscape with `.glow`/`.rays` hooks. The sky and ridges fill the
 * box and may crop. The pine and moon scale to fit it, so they stay whole at any
 * width; `.stage` lets CSS make them smaller where text needs the room.
 * `words` keeps the stars away from words on the left: only along the top edge and on the right.
 */
export function auroraBannerSvg(w = 960, h = 240, id = 'bn', words = false): string {
  const { size, pineX, moonX, moonY, moonR, scale } = STAGE;
  const horizon = h * 0.86;
  const stageHorizon = size * 0.86;
  const reach = scale * 260;
  const tall = scale * 240;
  const stars = Array.from({ length: 24 }, (_, i) => {
    const sx = n((Math.abs(Math.sin(i * 91.7)) * 9999) % w);
    const sy = n((Math.abs(Math.sin(i * 47.3)) * 7777) % (horizon * 0.72));
    const sr = n(0.7 + (i % 3) * 0.45);
    const op = n(0.3 + (i % 4) * 0.16);
    if (words && sy > h * 0.1 && sx < w * 0.73) return '';
    return `<circle cx="${sx}" cy="${sy}" r="${sr}" fill="#fff" opacity="${op}"/>`;
  }).join('');
  const fill = `viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax slice"`;
  const stage = `class="stage" viewBox="0 0 ${size} ${size}" preserveAspectRatio="xMaxYMax meet"`;

  return `<div class="land" aria-hidden="true">
<svg ${fill}>
<defs><linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#04241a"/><stop offset="1" stop-color="#0d5a40"/></linearGradient></defs>
<rect width="${w}" height="${h}" fill="url(#${id}s)"/>
${stars}
</svg>
<svg ${stage}>
<defs>
<radialGradient id="${id}h"><stop offset=".5" stop-color="#f2fff9" stop-opacity=".55"/><stop offset="1" stop-color="#d5ffec" stop-opacity="0"/></radialGradient>
<radialGradient id="${id}a"><stop stop-color="#b9ffdf" stop-opacity=".9"/><stop offset=".35" stop-color="#5fefae" stop-opacity=".7"/><stop offset=".68" stop-color="#2bc983" stop-opacity=".28"/><stop offset="1" stop-color="#1aa468" stop-opacity="0"/></radialGradient>
<linearGradient id="${id}c" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#59f0ad" stop-opacity="0"/><stop offset=".7" stop-color="#59f0ad" stop-opacity=".7"/><stop offset="1" stop-color="#b6ffdf" stop-opacity=".95"/></linearGradient>
<filter id="${id}q" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="4 7"/></filter>
</defs>
<ellipse class="glow" cx="${pineX}" cy="${n(stageHorizon - tall * 0.28)}" rx="${n(reach)}" ry="${n(tall * 0.74)}" fill="url(#${id}a)"/>
<g class="rays" filter="url(#${id}q)">${auroraCurtain({
    from: pineX - reach * 1.4,
    to: pineX + reach * 1.4,
    step: reach / 12,
    id,
    foot: stageHorizon - tall * 0.04,
    tall: tall * 0.62,
    middle: pineX,
    reach,
  })}</g>
<circle class="halo" cx="${moonX}" cy="${moonY}" r="${n(moonR * 1.7)}" fill="url(#${id}h)"/>
${moonDisc(moonX, moonY, moonR, id)}
</svg>
<svg ${fill}>
${ridge(w, h, horizon - 26, 20, 1.4, '#137050')}
${ridge(w, h, horizon - 10, 14, 3.1, '#0a4631')}
${ridge(w, h, horizon + 6, 8, 5.2, '#042117')}
</svg>
<svg ${stage}>
<g transform="translate(${n(pineX - 100 * scale)} ${n(size * 0.98 - 240 * scale)}) scale(${scale})">${pineParts(`${id}p`)}</g>
</svg>
</div>`;
}

/**
 * The same night, full screen, in layers for the public start page. CSS places the moon and the pine,
 * so both stay whole at any width, and a phone can stand between the hills and the ground.
 * It has no aurora: a public page does not know whether anyone's saving works.
 */
export function nightLayers(id = 'nt'): { sky: string; ground: string } {
  const [w, h] = [1280, 800];
  const stars = `viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax slice"`;
  // Drawn wider than most windows, and CSS never cuts their height: the hills must keep their tops.
  const wide = 2560;
  const land = (height: number) => `viewBox="0 0 ${wide} ${height}" preserveAspectRatio="none"`;
  let high = '';
  let side = '';
  for (let i = 0; i < 60; i++) {
    const x = n((Math.abs(Math.sin(i * 91.7)) * 9999) % w);
    const y = n((Math.abs(Math.sin(i * 47.3)) * 7777) % (h * 0.66));
    // None behind the name or the words: on the left of a wide screen, in the middle of a phone.
    if (x < 860 && y > 24 && y < 560) continue;
    const star = `<circle cx="${x}" cy="${y}" r="${n(0.7 + (i % 3) * 0.45)}" fill="#fff" opacity="${n(0.3 + (i % 4) * 0.16)}"/>`;
    if (y > 60) side += star;
    else high += star;
  }
  return {
    sky: `<div class="land" aria-hidden="true">
<svg class="night-stars" ${stars}>${high}<g class="night-side">${side}</g></svg>
<svg class="night-moon" viewBox="0 0 120 120"><defs><radialGradient id="${id}h"><stop offset=".5" stop-color="#f2fff9" stop-opacity=".55"/><stop offset="1" stop-color="#d5ffec" stop-opacity="0"/></radialGradient></defs><circle cx="60" cy="60" r="60" fill="url(#${id}h)"/>${moonDisc(60, 60, 35, id)}</svg>
<svg class="night-hills" ${land(240)}>${ridge(wide, 240, 70, 34, 1.4, '#137050')}${ridge(wide, 240, 128, 26, 3.1, '#0a4631')}</svg>
</div>`,
    ground: `<div class="night-ground" aria-hidden="true">
<svg class="night-floor" ${land(120)}>${ridge(wide, 120, 26, 14, 5.2, '#042117')}</svg>
<svg class="night-pine" viewBox="0 0 200 242">${pineParts(`${id}p`)}</svg>
</div>`,
  };
}
