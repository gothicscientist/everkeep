// Shared pieces of the mockups: sample scenes, clip cards and small icons.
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
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 21h4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.500 9.500a2.500 2.500 0 1 1 3.600 2.200c-.8.400-1.100.900-1.100 1.800M12 16.800v.1"/>',
  activity: '<path d="M4 20V11M10 20V5M16 20v-7M21 20H3"/>',
  camera: '<rect x="3" y="7" width="12" height="10" rx="3"/><path d="m15 11 6-3v8l-6-3"/>',
  doc: '<path d="M6 3h8l5 5v13H6zM14 3v5h5M9 13h6M9 17h6"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7.500 8 6 8-6"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  shield: '<path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6z"/>',
  sound: '<path d="M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6M19.500 6.500a8 8 0 0 1 0 11"/>',
  mute: '<path d="M4 9v6h4l5 4V5L8 9zM17 9.500l5 5M22 9.500l-5 5"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/>',
  next: '<path d="m9 5 7 7-7 7"/>',
  back: '<path d="m15 5-7 7 7 7"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
};
export const ico = (name, style = '') => `<svg class="ico" viewBox="0 0 24 24" style="${style}" aria-hidden="true">${ICONS[name]}</svg>`;
export const tick = (kind = '', style = '') => `<span class="tick ${kind}" style="${style}"><svg viewBox="0 0 16 16" fill="none" stroke="${kind === 'busy' ? '#3c2003' : '#fff'}" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round">${kind === 'busy' ? '<path d="M8 13V3.500M4 7.200l4-4 4 4"/>' : kind === 'gap' ? '<path d="M4.500 4.500l7 7M11.500 4.500l-7 7"/>' : '<path class="draw" pathLength="1" d="m3 8.500 3.400 3.400L13 4.800"/>'}</svg></span>`;
export const clip = (img, cam, when, kind = '', cls = '') => `<div class="clip ${cls}">${img}${tick(kind)}<div class="cap"><b>${cam}</b><span class="when">${when}</span></div></div>`;
/** The live status. The dot breathes while Everkeep is on. */
export const live = (label = 'Saving new clips') => `<span class="pill live"><i class="beat"></i>${label}</span>`;
