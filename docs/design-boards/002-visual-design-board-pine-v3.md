# Design Board 002: The Pine (v3)

- **Status:** Ready for Founder Review
- **Owner:** Product & Design Lead
- **Last Updated:** 2026-12-25
- **Replaces:** the black-and-white v2 board, which the Founder rejected
- **Builds on:** [Board 001](001-everkeep-mvp-and-pricing.md) (product and price, locked) and the [Design Playbook](../DESIGN_PLAYBOOK.md)

**The idea:** your home's memory is an evergreen. Every saved clip feeds it. It grows past the 180-day line where Ring's copies end, and there is always a light on at the door.

**See it move:** open [`pine-v3/motion-preview.html`](pine-v3/motion-preview.html) in a browser. It is one file and works offline.

These are design mockups, not captures of a working app. Clips, dates, counts and the incident are sample data.

## 1. Brand

![Brand sheet](pine-v3/png/brand-sheet.png)

- **The pine is ours.** Lit on one side, shaded on the other, with a scalloped needle edge. The trunk is a glowing doorway: a home inside the tree. [Icon, full size](pine-v3/png/app-icon.png).
- **It works tiny.** One silhouette down to 16 px, and the full icon at the 54 px Ring's store cards use, on light and dark.
- **It means something.** The pine's height is the age of the oldest saved clip. It is never just decoration in the app.
- **Milestones are slices of cedar.** First clip, first week, 1,000 clips, 180 days, first case.

| Colour | Used for |
|---|---|
| Evergreen `#1f9a62` and Pine `#0f5139` | Saved, working, main buttons, brand scenes |
| Lamplight `#ffc24b` | Light, rewards, the biggest action on a page, a clip still copying |
| Cedar `#a9562a` | Badges |
| Ember `#b43c14` | Not saved. Nothing else |
| Ivory `#fbf6ea` | Page background |
| Green text `#147a4c` | Small green words on ivory, dark enough to read |

## 2. Ring Appstore listing

![Five listing frames](pine-v3/png/listing-sheet.png)

At the size Ring shows them:

![Five frames at store size](pine-v3/png/listing-thumbnails.png)

| Frame | Job |
|---|---|
| [1. Own your Ring footage.](pine-v3/png/listing-1-own-your-footage.png) | The promise |
| [2. Saves itself.](pine-v3/png/listing-2-saves-itself.png) | No work, two places |
| [3. Outlives 180 days.](pine-v3/png/listing-3-outlives-180-days.png) | Why pay when Ring stores clips already |
| [4. One tap. Whole case.](pine-v3/png/listing-4-whole-case.png) | The day something goes wrong |
| [5. $2.99](pine-v3/png/listing-5-price.png) | Price, cancel any time, keep your files |

Each file is 1024 × 1024 and under Ring's 2 MB limit.

**The limits live in the listing text, not in the pictures.** A buyer still sees them on the same page before paying, which protects us from refunds.

Short description (125 characters allowed):

> Keep Ring clips past 180 days. Plain MP4 files, saved to your own PC and Google Drive.

Detailed description (500 characters allowed):

> Everkeep copies new motion and doorbell clips from your Ring cameras to your own PC or NAS and Google Drive. Plain MP4 files. Yours, even if you cancel.
>
> Something happened? Download the whole case in one tap.
>
> $2.99 per camera, per month. No free trial. Cancel any time in Ring My Apps.
>
> Good to know: Everkeep starts with new clips and saves them without sound. It can't save cameras using TAKE or end-to-end encryption.

## 3. Clips

![Clips on desktop](pine-v3/png/clips-desktop.png)

<img src="pine-v3/png/clips-phone.png" alt="Clips on a phone" width="300"> <img src="pine-v3/png/pine-phone.png" alt="Your pine, opened" width="300">

- One big number, one living pine, then today's clips.
- Tap the pine to see it full height, with Ring's 180-day line and the badges earned.
- A missed clip sits in the same grid, in ember. Honest, without a paragraph.

## 4. Incident

![Incident on desktop](pine-v3/png/incident-desktop.png)

<img src="pine-v3/png/incident-phone.png" alt="Incident on a phone" width="300">

One hour, three cameras, one gap, one golden button. The download is plain MP4 files and a one-page summary.

## 5. First run and plan

![First run and plan](pine-v3/png/first-run-sheet.png)

- **Three steps to a first clip.** The tree is a sapling at step 1 and a full pine at the first save.
- **Encryption appears only when an encrypted camera is found.** Keeping it on comes first and costs less.
- **The plan says "Paid through",** because Ring tells us when access ends, not whether it will renew.

Full size: [linked](pine-v3/png/first-run-1-linked.png), [encrypted camera](pine-v3/png/first-run-2-encryption.png), [pick a home](pine-v3/png/first-run-3-destination.png), [first clip](pine-v3/png/first-run-4-first-clip.png), [plan](pine-v3/png/plan.png).

## 6. Motion

![Motion stills](pine-v3/png/motion-sheet.png)

| Moment | What happens | Length | When it plays |
|---|---|---|---|
| **First clip** | The clip lands, the sun rises, the pine springs up, the door lights, a cedar badge stamps down | 2.9 s | Once per customer |
| **Every save** | The card drops in, a spark flies to the pine, the pine hops, the number rolls | 2.2 s | Only while Clips is open. Several clips at once play it once, as "+6" |
| **Past 180 days** | The pine stops at Ring's line, then bursts through it | 3.6 s | Once, on day 181. Smaller growth at 7, 30, 90 and 365 days |
| **Download a case** | A light sweeps the timeline, clips hop into the folder, the button fills | 2.7 s | Every case. The bar follows the real download |
| **Touch** | Buttons sink, cards lift, badges tilt | Under 0.3 s | Always |

**Rules that keep it a pleasure**

- Nothing waits for an animation. Every button works while one plays.
- Growth comes only from clips really saved. The number is never rounded up or invented.
- The pine never wilts, dies or begs. A gap shows on the clip, not on the tree.
- Customers who ask their device for less motion get the finished picture at once.

## 7. For engineering

- Copy [`pine-v3/motion.css`](pine-v3/motion.css). Add the class `go` to the container to play a moment; remove it and add it again to replay. `--t` stretches every duration (4 is slow motion).
- `--age` on `.m-grow` runs from 0 to 1. The boughs work out their own size from it, so a slider or a real day count can drive it.
- Movement uses `transform` and `opacity`. In headless Chrome on one Windows PC the four moments ran at about 56 frames a second, slowest frame 18 ms. Not yet tested on a real phone.
- [`app.css`](pine-v3/app.css) holds colours, buttons and cards. [`pine.mjs`](pine-v3/pine.mjs) draws the pine and icon as SVG; [`land.mjs`](pine-v3/land.mjs) draws the landscape.
- Redraw everything (about 15 seconds, needs Chrome): `cd docs/design-boards/pine-v3 && node build.mjs && node render.mjs scene && node motion.mjs && node render.mjs`. It reports any cut-off text.
- Keyboard order, focus states and screen-reader labels still need building in the real app. "Save a clip" in the preview is a demo control, not an app button.

## 8. Before these go live

| Item | What has to happen |
|---|---|
| **PC and NAS** | Ring has not confirmed the companion program is allowed. If the answer is no, "PC" and "NAS" come off frame 2, the listing text and the app |
| **Listing pictures** | Rebuild them from the working app. Ring requires accurate images, so the pine, counter and badges must ship before they appear in the store |
| **Name** | "Everkeep" is still a working name |
| **Next screens** | Settings, activity, alerts, empty states, cover image and video storyboard get the same look (PR #18) |

**Credits.** Photos are from Unsplash under the [Unsplash License](https://unsplash.com/license): [front door](https://unsplash.com/photos/grey-house-exterior-with-front-door-uzNUoanh8ok), [porch](https://unsplash.com/photos/grey-house-exterior-with-concrete-porch-en_HaoPY6zc), [patio](https://unsplash.com/photos/concrete-patio-and-fenced-backyard-3WvOuqnqQ0M), [lawn](https://unsplash.com/photos/backyard-with-wooden-fence-and-patio-x1rFTWcXoOc), [driveway](https://unsplash.com/photos/white-house-with-garage-and-driveway-5UCliAbz1jw), [car](https://unsplash.com/photos/white-car-in-autumn-leaf-driveway-ekm45EdHNFo). We removed the house number and number plate, and drew the parcel. The pine, icon, landscape and badges are our own drawings. Typefaces are Bricolage Grotesque and Hanken Grotesk, both under the Open Font License included in `pine-v3/assets/`.
