# Design Board 002: What Everkeep Looks Like

- **Status:** Ready for Founder Review
- **Owner:** Product & Design Lead
- **Last Updated:** 2026-12-25
- **Builds on:** [Board 001](001-everkeep-mvp-and-pricing.md) (product and price, locked) and the [Design Playbook](../DESIGN_PLAYBOOK.md)

These are rendered design mockups, not captures of a working app. Clips, dates, counts and the incident are sample data.

**The idea:** the customer's own footage is the hero. Everything else is black, white and quiet. Green means saved or working, amber means not saved, and no other colour is used in the app.

## 1. Ring Appstore listing

![Five listing frames](v2/png/listing-sheet.png)

At the size Ring actually shows them:

![Five frames at store size](v2/png/listing-thumbnails.png)

| Frame | Job |
|---|---|
| [1. Own your Ring footage.](v2/png/listing-1-own-your-footage.png) | The promise, with a real-looking doorstep |
| [2. New clips save themselves.](v2/png/listing-2-saves-itself.png) | PC or NAS and Google Drive, as normal MP4 files |
| [3. Your copies don't expire.](v2/png/listing-3-no-expiry.png) | A clip older than Ring's 180-day limit |
| [4. The whole incident in one download.](v2/png/listing-4-one-download.png) | Before, after, and the gap shown honestly |
| [5. $2.99 per camera, per month.](v2/png/listing-5-price-and-limits.png) | Price, cancelling, encryption and other limits before anyone pays |

Each frame is 1024 × 1024 and under Ring's 2 MB limit.

## 2. Clips: the main screen

![Clips on desktop](v2/png/clips-desktop.png)

<img src="v2/png/clips-phone.png" alt="Clips on a phone" width="390">

- **First line answers "is it working?"** Then where the copies are and how much room is left.
- **Three filters and a date.** No dashboard, no charts.
- **A gap sits in the list like any other event,** so nobody finds out later.
- **The open clip shows its real file name and both folders,** which is the proof that it belongs to the customer.

## 3. Incident

![Incident on desktop](v2/png/incident-desktop.png)

<img src="v2/png/incident-phone.png" alt="Incident on a phone" width="390">

- One hour, three cameras, one gap, one button.
- The customer's notes stay in their words. The app draws no conclusions about who did what.
- The download is plain MP4 files and a one-page summary.

## 4. First run, encryption and cancelling

![First run and plan screens](v2/png/first-run-sheet.png)

- **Payment has already happened on Ring's page,** so nothing here sells. It gets people to a first saved clip.
- **Encrypted camera:** both choices look equal. Keeping encryption on comes first and saves the customer $2.99 a month.
- **Google Drive first** because most people arrive on a phone. The PC or NAS copy is one tap away.
- **Your plan** says where to cancel, what stays, and that deleting the Everkeep account does not stop Ring's charge.

Full size: [linked](v2/png/first-run-1-linked.png), [encrypted camera](v2/png/first-run-2-encryption.png), [destination](v2/png/first-run-3-destination.png), [first clip](v2/png/first-run-4-first-clip.png), [plan and cancel](v2/png/plan-and-cancel.png).

## 5. Before these go live

| Item | What has to happen |
|---|---|
| **PC and NAS saving** | Ring has not confirmed the companion program is allowed. If the answer is no, frame 1 becomes "Saved to your Google Drive", frame 2 shows Drive only, and "PC" comes off the app screens |
| **Listing images** | Replace the sample scenes with captures from the working app. Ring requires accurate screenshots, and real clips carry Ring's watermark |
| **Main image, icon and video** | Not designed yet |
| **Name** | "Everkeep" is still a working name |
| **Not drawn yet** | Settings, empty states, Drive full, Drive disconnected, PC asleep |

## 6. For engineering

- Source is in [`v2/`](v2/): `app.css` holds the colours, sizes and spacing. `build.mjs` writes the pages. `render.mjs` makes the PNG files and reports any text that is cut off.
- To redraw everything: `cd docs/design-boards/v2 && node build.mjs && node render.mjs`. It takes about 10 seconds and needs Chrome.
- The screens follow the copy already in `src/routes/account.ts`: forward only, no sound, Drive access limited to our own files, and Ring My Apps for cancelling.
- These are pictures of the target, not production components. Keyboard order, focus states and screen-reader labels still need building and testing.

**Picture credits.** Photos are from Unsplash under the [Unsplash License](https://unsplash.com/license): [front door](https://unsplash.com/photos/grey-house-exterior-with-front-door-uzNUoanh8ok), [porch](https://unsplash.com/photos/grey-house-exterior-with-concrete-porch-en_HaoPY6zc), [patio](https://unsplash.com/photos/concrete-patio-and-fenced-backyard-3WvOuqnqQ0M), [lawn](https://unsplash.com/photos/backyard-with-wooden-fence-and-patio-x1rFTWcXoOc), [driveway](https://unsplash.com/photos/white-house-with-garage-and-driveway-5UCliAbz1jw), [car](https://unsplash.com/photos/white-car-in-autumn-leaf-driveway-ekm45EdHNFo). We removed the house number and number plate, and drew the parcel. The scenes come from several homes, so they do not match perfectly. The typeface is Hanken Grotesk, under the Open Font License included in `v2/assets/`.
