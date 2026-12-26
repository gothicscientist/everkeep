// Simple drawn scenes for the clip tiles in the pictures of the app on the public pages.
// Drawings only: a public page must never show something that looks like a customer's footage.

const LIGHT = {
  day: { sky: ['#bfe6d3', '#eef8ea'], far: '#7dbd98', near: '#4a9871', wall: '#fbf3e2', shade: '#e6d9bd', roof: '#14553c', ground: '#c9d6c3', pine: '#17694a' },
  dawn: { sky: ['#f6cf9a', '#fdf0d6'], far: '#8fbf9a', near: '#54967a', wall: '#fdf0da', shade: '#ead3ac', roof: '#1a5a41', ground: '#cfd3b8', pine: '#1b6a4b' },
  dusk: { sky: ['#0a3b2b', '#2c8a63'], far: '#135c42', near: '#0d4733', wall: '#2f7657', shade: '#215d44', roof: '#06291d', ground: '#0f3d2c', pine: '#06301f' },
};

const pine = (x, y, s, fill) =>
  `<g transform="translate(${x} ${y}) scale(${s})" fill="${fill}"><path d="M-4 0h8v-14h-8z"/><path d="M0-96 20-62H12L30-36H18L38-10H-38L-18-36H-30L-12-62H-20z"/></g>`;

const frame = (c, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="320" height="180"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="${c.sky[0]}"/><stop offset="1" stop-color="${c.sky[1]}"/></linearGradient></defs><path fill="url(#s)" d="M0 0h320v180H0z"/>${body}</svg>`;

function driveway(light) {
  const c = LIGHT[light];
  const night = light === 'dusk';
  return frame(c, `
<path fill="${c.far}" d="M0 92Q60 62 130 84T320 66V180H0z"/>
<path fill="${c.near}" d="M0 116Q90 92 180 110T320 100V180H0z"/>
${night ? '<circle cx="54" cy="36" r="17" fill="#f8fcfa"/>' : ''}
${pine(40, 138, 1, c.pine)}
<path fill="${c.wall}" d="M150 66h150v74H150z"/><path fill="${c.roof}" d="M136 70 225 20l89 50z"/>
<path fill="${c.shade}" d="M172 84h106v56H172z"/><path stroke="${c.wall}" stroke-width="4" d="M172 98h106M172 112h106"/>
<path fill="${c.ground}" d="M0 138h320v42H0z"/>
${night ? '<path fill="#ffd976" opacity=".45" d="M84 146 0 128v44z"/>' : ''}
<g><path fill="#a9dfc0" d="M112 118q4-20 22-20h38q14 0 24 20l22 5q8 3 8 12v14H84v-14q0-12 28-17z"/>
<path fill="${night ? '#0a3b2b' : '#174f3a'}" d="M122 117q3-11 13-11h13v12h-26zM155 106h16q9 0 15 12h-31z"/>
<circle cx="112" cy="150" r="14" fill="#06291d"/><circle cx="196" cy="150" r="14" fill="#06291d"/><circle cx="112" cy="150" r="5.5" fill="#d8f3e1"/><circle cx="196" cy="150" r="5.5" fill="#d8f3e1"/>
<path fill="#fff6d8" d="M84 130h9v8h-9z"/></g>`);
}

function porch(light, parcel) {
  const c = LIGHT[light];
  return frame(c, `
<path fill="${c.wall}" d="M70 0h250v146H70z"/><path stroke="${c.shade}" stroke-width="3" d="M70 26h250M70 54h250M70 82h250M70 110h250"/>
<path fill="${c.near}" d="M0 104Q36 90 70 100V180H0z"/>${pine(34, 140, 0.95, c.pine)}
<path fill="${c.roof}" d="M58 0h14v146H58z"/>
<path fill="#fffaf0" d="M150 8h92v138h-92z"/><path fill="#137050" d="M159 17h74v129h-74z"/>
<path fill="#0d5a40" d="M169 28h54v42h-54zM169 82h54v52h-54z"/>
<circle cx="196" cy="50" r="17" fill="none" stroke="#8fd3a8" stroke-width="8"/><path fill="#f4b63f" d="M196 62l-9 12h18z"/>
<circle cx="225" cy="80" r="4.5" fill="#ffd976"/>
<path fill="#06291d" d="M262 66h15v32h-15z"/><circle cx="269.5" cy="88" r="4.5" fill="#7df0b8"/>
<path fill="${c.shade}" d="M0 146h320v34H0z"/><path fill="${c.roof}" opacity=".85" d="M146 150h100l10 14H136z"/>
${parcel ? '<path fill="#e0a458" d="M96 98h78v58H96z"/><path fill="#c98a3f" d="M96 98h78v12H96z"/><path fill="#fdf0d6" d="M128 98h14v58h-14z"/>' : ''}`);
}

/** The scene that fits a clip of the calm week. */
export function scene({ camera, package: parcel, hour }) {
  if (camera === 'drive') return driveway(hour >= 17 ? 'dusk' : 'dawn');
  return porch('day', parcel);
}
