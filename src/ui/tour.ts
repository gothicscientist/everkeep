import { auroraBannerSvg } from './pine.js';

/** The pictures use the same pieces as the real pages. They name no camera, so nobody takes them for their own clips. */
const STEPS = [
  {
    picture:
      (cloud: boolean) => `<span class="thumb"><svg class="ico" viewBox="0 0 24 24"><path d="M9 7l8 5-8 5z"/></svg></span><div><strong>New clip</strong><div class="sub">${cloud ? 'Saved' : 'Google Drive'}</div></div>`,
    // Also read before a plan or Google Drive is there, so it promises nothing for today.
    title: 'Clips that save themselves.',
    words: (pc: boolean, cloud: boolean) =>
      `After setup, ${cloud ? 'new clips save where you choose' : `from Ring cameras to your Google Drive${pc ? ' or PC' : ''}`}. Keep motion on in the Ring app.`,
  },
  {
    picture:
      () => '<svg class="ico" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg><div><strong>Doorbell</strong><div class="sub">Today</div></div>',
    title: 'Find any clip fast.',
    words: () => 'Search by camera, type or day.',
  },
  {
    picture:
      () => '<svg class="ico" viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg><div><strong>Missing package</strong><div class="sub">Clips and PDF</div></div>',
    title: 'Show what happened.',
    words: () => 'Keep the clips together in an incident.',
  },
];

export interface TourOptions {
  /** Opens by itself. The page then tells the server, so it does so only once. */
  auto?: boolean;
  pc?: boolean;
  cloud?: boolean;
  /** The last button. */
  end?: string;
}

/** Three short steps over the page. Closed until assets/ui/app.js opens it. */
export function tour({ auto = false, pc = false, cloud = false, end = 'Done' }: TourOptions = {}): string {
  return `<dialog class="tour" data-tour${auto ? ' data-tour-auto' : ''} aria-label="A quick tour">
<div class="tour-top">${auroraBannerSvg(420, 170, 'tr')}</div>
<div class="tour-steps">${STEPS.map(
    ({ picture, title, words }, index) => `<section data-tour-step${index ? ' hidden' : ''}>
<div class="tour-picture" aria-hidden="true">${picture(cloud)}</div>
<h2 tabindex="-1">${title}<span class="sr-only"> Step ${index + 1} of ${STEPS.length}.</span></h2>
<p>${words(pc, cloud)}</p>
</section>`,
  ).join('')}</div>
<div class="tour-foot">
<button class="btn soft" type="button" data-tour-skip><span>Skip</span></button>
<div class="tour-dots" aria-hidden="true">${STEPS.map((_, index) => `<i${index ? '' : ' class="on"'}></i>`).join('')}</div>
<button class="btn" type="button" data-tour-next data-end="${end}"><span>Next</span></button>
</div>
</dialog>`;
}
