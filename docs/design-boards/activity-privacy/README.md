# Activity chart and privacy page

Pictures of the real app with sample data. Retake and check them with `node capture.mjs <app checkout> png`.

## Activity: past 7 days

- **Clips that were not saved are counted on the page.** The key gives the total for the week, and an orange mark under the day gives the number for that day. Before, the numbers were only in a hover text, which phones and keyboards never show.
- **All bars stand on one line**, also when only some days have a missed clip.
- **Four digits fit at 320 px.** The numbers stay in their own columns and inside the card.
- **Screen-reader day-first order.** Each column announces the day name first (for example `Mon: 18 saved, 12 not saved` or `Tue: 22 saved`) via `.sr-only`, while visual elements stay `aria-hidden="true"` in the exact top-to-bottom chart layout.
- A week without a missed clip keeps the short line "Saved clips per day."

![A usual week on a phone](png/activity-usual-390.png)

![A busy week at 320 px](png/activity-busy-320.png)

![A usual week on desktop](png/activity-usual-1280.png)

## Privacy page: scannable section 2 bullets

- Both "From your Ring account" and "From other places" use short bullets (40 words or fewer each) so nothing forms a tall paragraph on a 320 px or 390 px phone.
- Lists encrypted Ring keys, online/offline history, Google Drive scope, incidents, settings/messages, sign-in records, service logs, and cookies in full parity between `src/publicPages.ts` and `docs/public-pages/privacy.md`.

![Privacy page at 320 px](png/privacy-320.png)

![Privacy page on a phone](png/privacy-390.png)

![Privacy page on desktop](png/privacy-1280.png)

## Checked

`capture.mjs` measures both pages in Chrome at 320, 360, 390, 768 and 1280 px. The weekly counts are given to the app, so that a busy week does not need thousands of clips.

Not tested: Safari, real phones and screen readers.
