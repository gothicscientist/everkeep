# Activity chart and privacy page

Pictures of the real app with sample data. Retake and check them with `node capture.mjs <app checkout> png`.

## Activity: past 7 days

- **Clips that were not saved are counted on the page.** The key gives the total for the week, and an orange mark under the day gives the number for that day. Before, the numbers were only in a hover text, which phones and keyboards never show.
- **All bars stand on one line**, also when only some days have a missed clip.
- **Four digits fit at 320 px.** The numbers stay in their own columns and inside the card.
- A week without a missed clip keeps the short line "Saved clips per day."

![A usual week on a phone](png/activity-usual-390.png)

![A busy week at 320 px](png/activity-busy-320.png)

![A usual week on desktop](png/activity-usual-1280.png)

## Privacy page: what we keep from Ring

- One bullet of about 130 words is now six short ones. On a 390 px phone the tallest went from 493 to 123 px.
- It now also names the encrypted keys to the Ring account, and when a camera went offline or came back.

![Privacy page on a phone](png/privacy-390.png)

## Checked

`capture.mjs` measures both pages in Chrome at 320, 360, 390, 768 and 1280 px. The weekly counts are given to the app, so that a busy week does not need thousands of clips.

Not tested: Safari, real phones and screen readers.
