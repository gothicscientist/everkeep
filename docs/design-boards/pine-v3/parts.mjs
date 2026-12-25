// Shared pieces of the mockups: sample scenes, clip cards, badges and small icons.
import { pineFlat } from './pine.mjs';
export const SCENES = {
  porch: ['porch', '330 268 1270 714'], porchWide: ['porch-wide', '0 120 1600 900'], drive: ['drive', '0 130 1600 900'],
  driveCar: ['drive-car', '420 440 1080 608'], patio: ['yard-patio', '0 150 1600 900'], lawn: ['yard-lawn', '0 150 1600 900'],
};
// A drawn parcel on the doormat, lit from the right like the photo.
const PARCEL = `<path d="M772 768 L850 790 L806 797 L690 775 L722 757Z" fill="#15130f" opacity=".5" filter="url(#soft)"/><g filter="url(#card)"><path d="M772 708 L850 728 L850 790 L772 768Z" fill="#8a6c4b"/><path d="M850 728 L902 711 L902 770 L850 790Z" fill="#c09c72"/><path d="M772 708 L826 694 L902 711 L850 728Z" fill="#d3b48c"/><path d="M805 716.500 L858 701 L870 703.700 L817 719.600Z" fill="#e0c9a5"/><path d="M805 716.500 L817 719.600 L817 736 L805 733Z" fill="#a08560"/><path d="M864 739 L890 730 L890 750 L864 759.500Z" fill="#ece8df"/><path d="M868 744 L880 739.800M868 749 L886 742.700" stroke="#8b867b" stroke-width="1.6"/></g>`;
export const scene = (name, { parcel = false, night = false, style = '' } = {}) => {
  const [file, box] = SCENES[name];
  return `<svg class="scene${night ? ' night' : ''}" style="${style}" viewBox="${box}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Sample camera view"><defs><filter id="soft"><feGaussianBlur stdDeviation="4"/></filter><filter id="card"><feTurbulence type="fractalNoise" baseFrequency=".5" numOctaves="2" result="n"/><feColorMatrix in="n" values="0 0 0 0 .2  0 0 0 0 .15  0 0 0 0 .1  0 0 0 .35 -.05"/><feComposite in2="SourceGraphic" operator="in" result="g"/><feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="g"/></feMerge><feGaussianBlur stdDeviation=".6"/></filter></defs><image href="../assets/${file}.jpg" width="1600"/>${parcel ? PARCEL : ''}</svg>`;
};
const ICONS = {
  clips: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3z" fill="currentColor"/>',
  incidents: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M8 13h8"/>',
  settings: '<circle cx="8" cy="7" r="2.500"/><path d="M11 7h10M3 7h2.500M13 17H3M21 17h-2.500"/><circle cx="16" cy="17" r="2.500"/>',
  down: '<path d="M12 4v11m-5-4.500 5 5 5-5M5 20h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .6-7.950A6 6 0 0 0 6.100 9.300 4.400 4.400 0 0 0 7 18z"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
};
export const ico = (name, style = '') => `<svg class="ico" viewBox="0 0 24 24" style="${style}" aria-hidden="true">${ICONS[name]}</svg>`;
export const tick = (kind = '', style = '') => `<span class="tick ${kind}" style="${style}"><svg viewBox="0 0 16 16" fill="none" stroke="${kind === 'busy' ? '#3c2003' : '#fff'}" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round">${kind === 'busy' ? '<path d="M8 13V3.500M4 7.200l4-4 4 4"/>' : kind === 'gap' ? '<path d="M4.500 4.500l7 7M11.500 4.500l-7 7"/>' : '<path class="draw" pathLength="1" d="m3 8.500 3.400 3.400L13 4.800"/>'}</svg></span>`;
export const clip = (img, cam, when, kind = '', cls = '') => `<div class="clip ${cls}">${img}${tick(kind)}<div class="cap"><b>${cam}</b><span class="when">${when}</span></div></div>`;
let serial = 0;
/** A slice of cedar with the pine, or a number, pressed into it. */
export const badge = (size, label = '', face = '') => {
  const id = `c${++serial}`;
  return `<svg class="cedar" viewBox="0 0 120 120" style="width:${size}px;display:block;flex:none" aria-hidden="true"><defs><radialGradient id="${id}" cx=".4" cy=".3"><stop stop-color="#f3bd7c"/><stop offset="1" stop-color="#c9773a"/></radialGradient></defs>
<circle cx="60" cy="64" r="55" fill="#4c230d"/><circle cx="60" cy="58" r="56" fill="#8a4720"/><circle cx="60" cy="58" r="49" fill="url(#${id})"/>${[43, 36, 28, 19].map((r, i) => `<ellipse cx="${60 + i}" cy="${58 - i}" rx="${r}" ry="${r - 1.5}" fill="none" stroke="#a95d2b" stroke-opacity=".5" stroke-width="1.600"/>`).join('')}
${face ? `<text x="60" y="${label ? 66 : 72}" text-anchor="middle" font-family="Bricolage Grotesque" font-weight="800" font-size="38" letter-spacing="-2" fill="#4c230d">${face}</text>` : `<svg x="30" y="22" width="60" height="70" viewBox="0 0 200 230" style="color:#4c230d">${pineFlat()}</svg>`}${label ? `<text x="60" y="84" text-anchor="middle" font-family="Hanken Grotesk" font-weight="700" font-size="13" fill="#4c230d">${label}</text>` : ''}<path d="M18 40a46 46 0 0 1 60-24" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="3" stroke-linecap="round"/></svg>`;
};
