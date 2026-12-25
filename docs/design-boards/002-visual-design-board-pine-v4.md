# Design Board 002: The Pine (v4)

- **Status:** Ready for Founder Review
- **Owner:** Product & Design Lead
- **Last Updated:** 2026-12-25
- **Replaces:** Pine v3. The Founder asked for no growing tree, no badges, no golden trunk, a white moon, and something that glows
- **Builds on:** [Board 001](001-everkeep-mvp-and-pricing.md) (product and price, locked) and the [Design Playbook](../DESIGN_PLAYBOOK.md)

**The idea:** an evergreen under a white moon. The light behind it is alive while your clips are being saved. No games, just a tool that feels wonderful to use.

**See it move:** open [`pine-v4/motion-preview.html`](pine-v4/motion-preview.html) in a browser. It is one file and works offline.

These are design mockups, not captures of a working app. Clips, dates, counts and the incident are sample data.

## 1. Pick the glow

![Four logo options](pine-v4/png/logo-options.png)

Same pine, same dark trunk, same white moon. Only the glow changes. Each is shown large, at Ring store card size on light and dark, and down to 20 px.

| Option | Good | Watch out |
|---|---|---|
| **A. Moonlight** | The clearest at tiny sizes | Quieter, and a tree in front of a moon is a familiar picture |
| **B. Aurora (our pick)** | The most alive. The same light becomes "saving new clips" inside the app | The aurora softens below about 32 px. The pine and moon still read |
| **C. North star** | A clear point of light | A star above a pine looks like a Christmas tree |
| **D. Fireflies** | Warm and friendly | The busiest at small sizes |

Every screen below uses B. The pick is one word in [`pine.mjs`](pine-v4/pine.mjs) for the icon. For A, C or D, the glow behind the pine in the app scenes also has to be redrawn to match.

## 2. Brand

![Brand sheet](pine-v4/png/brand-sheet.png)

- **The pine is ours.** Lit on one side, shaded on the other, with a scalloped needle edge and a dark trunk with roots. [Icon, full size](pine-v4/png/app-icon.png).
- **The moon is white.** It is the brightest thing in the picture and no longer matches anything on the tree.
- **The glow means live.** It breathes while Everkeep is saving, and lifts for a moment when a clip lands.
- **The pine never changes.** No growth, no levels, no badges.

| Colour | Used for |
|---|---|
| Evergreen `#1f9a62` and Pine `#0f5139` | Saved, working, main buttons, brand scenes |
| Aurora `#7dffc4` | Live, and the edge of a clip that was just saved |
| Moon `#ffffff` | The moon and headlines on dark |
| Gold `#ffc24b` | The biggest action on a page, a clip still copying |
| Ember `#b43c14` | Not saved. Nothing else |
| Ivory `#fbf6ea` | Page background |
| Green text `#147a4c` | Small green words on ivory, dark enough to read |

## 3. Ring Appstore listing

![Five listing frames](pine-v4/png/listing-sheet.png)

At the size Ring shows them:

![Five frames at store size](pine-v4/png/listing-thumbnails.png)

| Frame | Job |
|---|---|
| [1. Own your Ring footage.](pine-v4/png/listing-1-own-your-footage.png) | The promise |
| [2. Saves itself.](pine-v4/png/listing-2-saves-itself.png) | No work, two places |
| [3. Outlives 180 days.](pine-v4/png/listing-3-outlives-180-days.png) | Why pay when Ring stores clips already. A 30-day-old clip sits before Ring's limit, a 245-day-old one sits past it, still yours |
| [4. One tap. Whole case.](pine-v4/png/listing-4-whole-case.png) | The day something goes wrong |
| [5. $2.99](pine-v4/png/listing-5-price.png) | Price, cancel any time, keep your files |

Each file is 1024 × 1024 and under Ring's 2 MB limit.

**The limits live in the listing text, not in the pictures.** A buyer still sees them on the same page before paying, which protects us from refunds.

Ring does not allow its own name in an app's description ([Program Requirements, section 3](https://developer.amazon.com/docs/ring/program-requirements.html)), so neither text uses it. The steps for cancelling live in the app.

Short description, one sentence (125 characters allowed):

> Keep camera clips past 180 days as plain MP4 files on your own PC and in Google Drive.

Detailed description (500 characters allowed):

> Everkeep copies new motion and doorbell clips to your own PC or NAS and Google Drive. Plain MP4 files. Yours, even if you cancel.
>
> Something happened? Download the whole case in one tap.
>
> $2.99 per camera, per month. No free trial. Cancel any time.
>
> Good to know: Everkeep starts with new clips and saves them without sound. It can't save cameras that use end-to-end or TAKE encryption.

### Google Drive only: use this until Ring confirms the PC and NAS program

The PC and NAS program stays switched off until Ring confirms it in writing, so this is the text to submit today. It replaces both descriptions above.

Short description:

> Keep camera clips past 180 days as plain MP4 files in your own Google Drive.

Detailed description:

> Everkeep copies new motion and doorbell clips to your own Google Drive. Plain MP4 files. Yours, even if you cancel.
>
> Something happened? Download the whole case in one tap.
>
> $2.99 per camera, per month. No free trial. Cancel any time.
>
> Good to know: Everkeep starts with new clips and saves them without sound. It can't save cameras that use end-to-end or TAKE encryption.

Listing frame 2 becomes [this one](pine-v4-full/png/drive-only-listing-2-saves-itself.png). Frames 1, 3, 4 and 5 do not change. Every app screen that changes is in [Board 003, section 9](003-app-states-identity-and-video.md#9-google-drive-only).

## 4. Clips

![Clips on desktop](pine-v4/png/clips-desktop.png)

<img src="pine-v4/png/clips-phone.png" alt="Clips on a phone" width="300">

- One big number, one live status, then today's clips.
- "3,026 past 180 days" is the value of Everkeep in one fact. It is a count, not a prize.
- A missed clip sits in the same grid, in ember. Honest, without a paragraph.

## 5. Incident

![Incident on desktop](pine-v4/png/incident-desktop.png)

<img src="pine-v4/png/incident-phone.png" alt="Incident on a phone" width="300">

One hour, three cameras, one gap, one golden button. The download is plain MP4 files and a one-page summary.

## 6. First run and plan

![First run and plan](pine-v4/png/first-run-sheet.png)

- **Three steps to a first clip.** The last one is their own clip, glowing, ready to watch.
- **Encryption appears only when an encrypted camera is found.** Keeping it on comes first. One line says that skipping the camera here does not stop its charge, and where to remove it.
- **The plan has a name, Automatic backup, and says "Paid through",** because Ring tells us when access ends, not whether it will renew. After a cancellation, saving goes on through that date.

Full size: [linked](pine-v4/png/first-run-1-linked.png), [encrypted camera](pine-v4/png/first-run-2-encryption.png), [pick a home](pine-v4/png/first-run-3-destination.png), [first clip](pine-v4/png/first-run-4-first-clip.png), [plan](pine-v4/png/plan.png).

## 7. Motion

![Motion stills](pine-v4/png/motion-sheet.png)

| Moment | What happens | Length | When it plays |
|---|---|---|---|
| **First clip** | The clip rises in, its check draws, light leaves the card, the aurora lights up behind the pine | 2.3 s | Once per customer |
| **Every save** | The card drops in, its check draws, its edge glows, the aurora lifts, the number rolls | 1.9 s | Only while Clips is open. Several clips at once play it once |
| **Live status** | The dot and aurora breathe. The label moves to "Copying Front Door", then "Front Door saved", then back | As long as the copy takes | Glow: while saving works. "Saved": only after a confirmed save |
| **Download a case** | A light sweeps the timeline, clips hop into the folder, the button fills | As long as the download takes | Every case. The bar follows the bytes. The check waits for the last one |
| **Touch** | Buttons sink onto their edge, cards lift | Under 0.3 s | Always |

**Rules that keep it a pleasure**

- Nothing waits for an animation. Every button works while one plays.
- The number counts only clips really saved. It is never rounded up or invented.
- **Success waits for the real event.** "Saved" and "Downloaded" never appear because a timer ran out.
- If saving stops, the glow stops. The light must never say "live" when it is not.
- Customers who ask their device for less motion get the finished picture at once. Nothing moves, fades or loops, and that includes buttons and cards under a finger.

## 8. For engineering

- Copy [`pine-v4/motion.css`](pine-v4/motion.css). Its first lines list every hook and the event that may set it: `is-live`, `go`, `data-state` and `--progress`. Nothing in the file claims success by itself. `--t` stretches every duration (4 is slow motion).
- Movement uses `transform` and `opacity`. In headless Chrome on one Windows PC the four moments averaged 52 to 53 frames a second, with a slowest frame of 54 ms. The soft aurora is the costly part: in the real app, ship it as a ready-made image layer instead of a live blur. Not yet tested on a real phone.
- [`app.css`](pine-v4/app.css) holds colours, buttons and cards. [`pine.mjs`](pine-v4/pine.mjs) draws the pine and icon as SVG; [`land.mjs`](pine-v4/land.mjs) draws the landscape.
- Redraw everything (about 15 seconds, needs Chrome): `cd docs/design-boards/pine-v4 && node build.mjs && node render.mjs scene && node motion.mjs && node render.mjs`. It reports any cut-off text. `node check-motion.mjs` (about 30 seconds) then proves that nothing moves with "reduce motion" on, and that "saved" and "Downloaded" stay hidden until the app says so.
- Keyboard order, focus states and screen-reader labels still need building in the real app. "Save a clip" in the preview is a demo control, not an app button.
- The script inside `motion-preview.html` is **demo only**. Its timers stand in for real events, so do not copy it. If the browser hands the case download to its own download manager, we cannot see the last byte: the button then says "Download started" and shows no check.

## 9. Before these go live

| Item | What has to happen |
|---|---|
| **PC and NAS** | Ring has not confirmed the companion program is allowed. Until it does, use the Google Drive only text in section 3 and the screens in [Board 003, section 9](003-app-states-identity-and-video.md#9-google-drive-only) |
| **Listing pictures** | Rebuild them from the working app. Ring requires accurate images, so the pine, counter and live status must ship before they appear in the store |
| **"Ring" in pictures** | Frames 1 and 3 use the name to describe whose clips they are. If Ring's reviewer objects, they become "Own your footage." and "180-day limit" |
| **Glow** | The Founder picks A, B, C or D |
| **Name** | "Everkeep" is still a working name |
| **Next screens** | Settings, activity, problem screens, the case page and the video are in [Board 003](003-app-states-identity-and-video.md) |

**Credits.** Photos are from Unsplash under the [Unsplash License](https://unsplash.com/license): [front door](https://unsplash.com/photos/grey-house-exterior-with-front-door-uzNUoanh8ok), [porch](https://unsplash.com/photos/grey-house-exterior-with-concrete-porch-en_HaoPY6zc), [patio](https://unsplash.com/photos/concrete-patio-and-fenced-backyard-3WvOuqnqQ0M), [lawn](https://unsplash.com/photos/backyard-with-wooden-fence-and-patio-x1rFTWcXoOc), [driveway](https://unsplash.com/photos/white-house-with-garage-and-driveway-5UCliAbz1jw), [car](https://unsplash.com/photos/white-car-in-autumn-leaf-driveway-ekm45EdHNFo). We removed the house number and number plate, and drew the parcel. The pine, icons and landscape are our own drawings. Typefaces are Bricolage Grotesque and Hanken Grotesk, both under the Open Font License included in `pine-v4/assets/`.
