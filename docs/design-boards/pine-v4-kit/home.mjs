// The Clips page made only from the kit: the proof that app/*.css reproduces the design board's main screen.
import { btn, clip, frame, gapCard, hero, ico, page } from './parts.mjs';

const today = `<div class="head"><h2>Today</h2><a class="link" href="/clips?q=">Search</a></div><ul class="grid">${[
  clip({ camera: 'Driveway', when: '2:16 PM', photo: 'car', status: 'copying' }), clip({ camera: 'Front Door', when: '2:14 PM', photo: 'parcel' }), gapCard('Garage', '1:40 PM', '15 min'),
  clip({ camera: 'Backyard', when: '12:38 PM', photo: 'patio' }), clip({ camera: 'Driveway', when: '11:52 AM', photo: 'car' }), clip({ camera: 'Backyard', when: '10:07 AM', photo: 'lawn' }), clip({ camera: 'Front Door', when: '9:21 AM', photo: 'porch' }), clip({ camera: 'Backyard', when: '8:40 AM', photo: 'patio' }),
].join('')}</ul>`;
const banner = (kind, icon, title, text, action) => `<div class="banner${kind === 'ember' ? ' stop' : ''}"><span class="art ${kind}">${ico(icon)}</span><div><h2>${title}</h2><p>${text}</p></div>${btn(action)}${kind === 'gold' ? `<button class="icon-btn" aria-label="Hide">${ico('close')}</button>` : ''}</div>`;
export const HOME = {
  home: page('Clips', frame('Clips', `${hero()}${today}`)),
  'home-stopped': page('Clips', frame('Clips', `${hero({ live: false })}${banner('ember', 'cloud', 'Google Drive is full', "New clips can't be saved.", 'Free up space')}${today}`)),
  'home-coverage': page('Clips', frame('Clips', `${hero()}${banner('gold', 'camera', '2 cameras not backed up yet', 'Back Door and Shed. $2.99 each per month.', 'Open Ring My Apps')}${today}`)),
};
