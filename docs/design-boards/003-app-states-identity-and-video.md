# Design Board 003: Everyday Screens, Case Page and Video

- **Status:** Ready for review
- **Owner:** Product & Design Lead
- **Last Updated:** 2026-12-25
- **Builds on:** [Board 001](001-everkeep-mvp-and-pricing.md) (product and price) and [Board 002](002-visual-design-board-pine-v4.md) (Pine v4 look, Aurora glow)
- **Replaces:** the first version of this board, drawn before Pine v4

These are design mockups, not pictures of a working app. Clips, dates, counts, fingerprints and the email address are sample data. Each problem screen is its own example, not one bad day.

**Sections 1 to 8 show PC and Google Drive together.** That needs Ring's written yes. Until then, build and submit the Google Drive only version in [section 9](#9-google-drive-only).

**The idea:** a calm app that says what happened, what is safe, and the one thing to do next. The aurora glows only while saving works.

## 1. Settings and activity

![Settings on a computer](pine-v4-full/png/settings-desktop.png)

![Activity on a computer](pine-v4-full/png/activity-desktop.png)

![Five everyday phone screens](pine-v4-full/png/sheet-everyday.png)

- **Sound is a notice, not a switch.** Clips are saved without sound. A switch would be a separate product and legal decision.
- **At most one routine email a day.** Only "saving has stopped" goes out at once.
- **Activity shows saves, gaps, sign-ins and downloads,** so customers can see everything done with their footage.
- **The tour can be replayed from Help.** It can be skipped on first run.

Full size: [settings](pine-v4-full/png/settings-phone.png), [alerts](pine-v4-full/png/alerts-phone.png), [activity](pine-v4-full/png/activity-phone.png), [help](pine-v4-full/png/help-phone.png), [how it works](pine-v4-full/png/how-it-works.png).

## 2. When something is empty or wrong

![Six empty and problem screens](pine-v4-full/png/sheet-problems.png)

| Screen | What the customer learns | Other wording to build |
|---|---|---|
| [No clips yet](pine-v4-full/png/state-no-clips-yet.png) | Linking worked. A doorbell press tests it | None |
| [PC is off](pine-v4-full/png/state-pc-off.png) | Drive is still saving. The PC catches up by itself | PC only: "New clips wait in Ring until this PC is on." Off for weeks: "Ring holds waiting clips for up to 180 days." NAS: say "NAS" |
| [Drive signed out](pine-v4-full/png/state-drive-disconnected.png) | The PC is still saving. One tap fixes it | Drive full: "Google Drive is full. Free up space or pick another account." Drive only: see [section 9](#9-google-drive-only) |
| [Encryption turned on](pine-v4-full/png/state-encrypted-camera.png) | Saving stopped, older clips are safe, and how to stop the charge | None. Keeping encryption always comes first |
| [A quiet camera](pine-v4-full/png/state-quiet-camera.png) | Two Ring settings to check | None |
| [Link expired](pine-v4-full/png/state-link-failed.png) | Nothing is being saved yet. Start again in the Ring app | None |

"Up to 180 days" is Ring's longest setting. Show the customer's own setting if Ring gives it to us. If not, keep "up to".

## 3. Plan and account

![Plan, plan ended, delete account, account deleted](pine-v4-full/png/sheet-plan-and-account.png)

- **Both plan screens name the plan, Automatic backup.** "Plan ended" gives the real end date when Ring has told us one. If not, it says only "Your plan ended." Never guess a date.
- **"Paid through", never "Renews".** Ring tells us when access ends, not whether it will renew.
- **"Saving is paused" is our wording.** Ring reports a plan only as active or inactive, with no reason. It can be a cancellation, a failed payment or a cancelled Ring plan.
- **Deleting an account does not stop Ring's billing.** Both deletion screens say the same sentence: "Deleting Everkeep doesn't cancel billing. Cancel in Ring My Apps."

Full size: [plan](pine-v4-full/png/plan-paid-through.png), [plan ended](pine-v4-full/png/plan-ended.png), [delete account](pine-v4-full/png/delete-account.png), [account deleted](pine-v4-full/png/delete-done.png).

## 4. Cameras not backed up yet

![Coverage card on a computer](pine-v4-full/png/coverage-desktop.png)

![Coverage card on phones, and adding a clip](pine-v4-full/png/sheet-value.png)

One small card, with camera names, "$2.99 each per month", and one button. It says what is not covered and nothing more: no countdown, no fear.

**When it may appear.** Ring gives us only the cameras a customer has shared with Everkeep. We cannot see, count or name the others.

| Camera | What we show |
|---|---|
| Shared with Everkeep, but not in the paid plan | The card, with the real number and names |
| Never shared with Everkeep | Only the quiet link "Add another camera" in Settings. No number |
| Encrypted | "Encrypted" in the camera list. Never counted in the card |

- Closing the card hides it from Clips until another uncovered camera appears. It stays in Settings.
- It never covers clips and never appears above a saving problem.
- **To test before building:** whether Ring's paid flow can leave a camera shared but not paid for. If it cannot, the card never has a true number to show, and only "Add another camera" ships.

Full size: [Clips](pine-v4-full/png/coverage-phone.png), [Settings](pine-v4-full/png/coverage-cameras-phone.png).

## 5. The one-page case summary

![Case summary in the download](pine-v4-full/png/case-pdf-preview.png)

One page goes into every case download, next to the plain video files: [PDF](pine-v4-full/case-summary.pdf), [picture](pine-v4-full/png/case-summary-page.png). It is made to hand to an insurer, a landlord or the police.

| Part | Rule |
|---|---|
| **Facts and timeline** | Date, time zone, number of files, when it was prepared |
| **Clips saved by Everkeep** | Exact time, camera, type, length, size and file name |
| **Fingerprint (SHA-256)** | A code worked out from the file. If it still matches, the file has not changed since Everkeep saved it. It says nothing about what happened before that |
| **Clip added by the owner** | Always in its own table, with "The owner supplied this file and entered its time" |
| **Times a camera was offline** | Only what Ring reported. Cameras we cannot track are named as not tracked |
| **Owner's note** | Their words, unedited |

- Call it a clear record. Never "court-ready", "evidence-grade" or "tamper-proof": a court decides that, not us.
- Longer cases run onto more pages, and the header says "page 1 of 2". Never drop a clip to fit one page.
- A clip we could not save is listed too, so the page never looks more complete than it is.

## 6. Adding a clip by hand

![Dropping a clip into a case](pine-v4-full/png/incident-add-desktop.png)

![The added clip in the case](pine-v4-full/png/incident-added-desktop.png)

For people who keep encryption on, or have a clip from a neighbour. They drop in a video file, [confirm camera, date and time](pine-v4-full/png/incident-add-phone.png), and it joins the timeline.

- The words **Added by you** sit beside the clip on the timeline and on its card, in the app and in video shot 5. The PDF timeline says **Added by the owner** beside the bar, and the clip keeps its own table. The gold edge only supports the words.
- Guess the date from the file, but always ask the owner to confirm it.
- Keep the file in the customer's own Drive or PC. We do not store it.
- MP4 only at first. If it is another type, say "Use an MP4 file."
- Adding a clip costs nothing and never turns encryption off.
- If Ring does not list an encrypted camera, the owner types its name. Ring's own documents disagree on whether it is listed, so build both.
- **To test before building:** whether the Ring app lets an owner save an encrypted camera's clip to their phone. Ring's support pages do not say. Without that, this works only for clips from elsewhere.
- Board 001 planned outside files for after May 1. This brings them forward.

## 7. App icon and main image

<img src="pine-v4-full/png/app-icon.png" width="300" alt="Everkeep app icon: a pine in front of a white moon and green aurora"> <img src="pine-v4-full/png/cover-image.png" width="300" alt="Everkeep main image">

![Icon and main image at store sizes](pine-v4-full/png/store-size-check.png)

| File | Ring's rule | Ours |
|---|---|---|
| [App icon](pine-v4-full/png/app-icon.png) | 1024 × 1024, PNG or JPEG, 2 MB at most | 1024 × 1024 PNG, 0.5 MB. Square corners, because the store rounds them |
| [Main image](pine-v4-full/png/cover-image.png) | 1024 × 1024 recommended, 2 MB at most | 1024 × 1024 PNG, 0.7 MB |

**The icon matters most.** On December 25, 2026, Ring's store cards showed only the icon (50 to 54 px), name, short description and price. The main image appears on the app page at 171 px.

The short and long descriptions are in [Board 002](002-visual-design-board-pine-v4.md), section 3.

## 8. Video for Ring's PR review

Ring asks for this 10 to 12 business days before publishing. We plan to send it by February 10, 2027.

![Seven-shot storyboard](pine-v4-full/png/video-storyboard.png)

48 seconds, 89 spoken words. Captions: [everkeep-video.srt](pine-v4-full/everkeep-video.srt).

| Time | On screen | Picture | Voice |
|---|---|---|---|
| 0:00 to 0:05 | [Own your footage.](pine-v4-full/png/video-1-own.png) | A gloved hand sets down a parcel and presses a real Ring doorbell. Ring Appstore badge | "It happened at your door. The footage should be yours." |
| 0:05 to 0:13 | [Saves itself.](pine-v4-full/png/video-2-saves.png) | That clip lands in Everkeep. Its check draws and the aurora lifts | "Everkeep saves new clips by itself. To your own PC, and your Google Drive." |
| 0:13 to 0:19 | [Plain video files.](pine-v4-full/png/video-3-files.png) | Open the folder. Double-click. It plays | "They're plain video files. Open them anywhere, with or without us." |
| 0:19 to 0:26 | [Outlives 180 days.](pine-v4-full/png/video-4-outlives.png) | Scroll back past the 180-day line. Open the old clip | "Ring keeps clips for up to 180 days. Yours stay as long as you want them." |
| 0:26 to 0:36 | [One tap. Whole case.](pine-v4-full/png/video-5-case.png) | Tap Download case. Clips hop into the folder and the page slides out | "Parcel gone? One tap gives you the clips, the timeline and a one-page summary, ready to share." |
| 0:36 to 0:42 | [$2.99 per camera, per month](pine-v4-full/png/video-6-price.png) | The price holds. Aurora breathing, nothing else | "Two ninety-nine per camera, per month. Cancel any time. Keep your files." |
| 0:42 to 0:48 | [Everkeep](pine-v4-full/png/video-7-close.png) | Name and Ring Appstore badge | "Everkeep. Your footage, kept. Available in the Ring Appstore." |

**Shot 6 is now only the price.** The list of limits is gone from the video. The same facts (no trial, no encrypted cameras, no older clips, no sound) stay in the long description and the app, where people read before they pay.

### 30 seconds for the listing

Ring's limit is 30 seconds, MP4, at least 720p, 5 MB maximum. That is about 1.2 Mbit per second, so use still screens and few cuts. It works without sound. Captions: [everkeep-video-30s.srt](pine-v4-full/everkeep-video-30s.srt).

| Time | On screen | Picture |
|---|---|---|
| 0:00 to 0:04 | Own your footage. | The doorstep |
| 0:04 to 0:09 | Pick your cameras. | Linking from the Ring app, then the camera list |
| 0:09 to 0:14 | Pick a home for your clips. | PC and Google Drive, both turn green |
| 0:14 to 0:20 | Saves itself. | A doorbell press, then the first clip glows |
| 0:20 to 0:25 | One tap. Whole case. | Download case, and the summary page |
| 0:25 to 0:28 | $2.99 per camera, per month. | Price, "Cancel any time. Keep your files." |
| 0:28 to 0:30 | Everkeep | Name and badge |

## 9. Google Drive only

**This is the version to build and submit until Ring confirms the PC and NAS program in writing.** No screen, caption or description in this section mentions a PC or NAS, and the build stops with an error if any generated Drive-only screen or caption does.

![Clips, settings, activity, help and tour with Google Drive only](pine-v4-full/png/drive-only-sheet-everyday.png)

![Connect Drive, Drive signed out, plan ended, delete account and account deleted](pine-v4-full/png/drive-only-sheet-account.png)

On a computer: [Clips](pine-v4-full/png/drive-only-clips-desktop.png), [settings](pine-v4-full/png/drive-only-settings-desktop.png), [activity](pine-v4-full/png/drive-only-activity-desktop.png).

| Where | Google Drive only |
|---|---|
| **Short and long description** | Full text in [Board 002, section 3](002-visual-design-board-pine-v4.md#3-ring-appstore-listing) |
| **Listing frame 2** | ["Saves itself."](pine-v4-full/png/drive-only-listing-2-saves-itself.png) with one check, Google Drive |
| **First run, step 2** | "Connect Google Drive". One choice, already picked |
| **Clips and saved marks** | One pill, "Google Drive". The open clip says "Saved in Google Drive". A green check only after Drive confirms |
| **Settings** | One Google Drive card. No PC card |
| **Activity** | "In Google Drive", or "Saving clip" while it is still copying. No PC rows |
| **Coverage card** | Same card, same price wording |
| **Help** | "Reconnect Google Drive" replaces "My PC was off" |
| **How it works** | Step 2: "To your own Google Drive" |
| **Drive signed out** | "New clips aren't being saved." Buttons: Reconnect, Email us. There is no second place to save to, so nothing offers one |
| **The glow when Drive is signed out** | Off on every screen, Clips included, until saving works again |
| **PC is off** | This screen does not exist |
| **Plan ended** | One row, "Google Drive, 12,806 clips" |
| **Delete account** | Kept: "Every clip in your Google Drive" |
| **Account deleted** | One row, "Google Drive, Everkeep folder". The billing sentence stays |
| **Added clips, case page and PDF** | The added file is kept in Google Drive. The pictures do not change |
| **Icon and main image** | No change |

What changes in the video:

| Where | Google Drive only |
|---|---|
| **Shot 2, on screen** | [One check, and the phone shows only Google Drive](pine-v4-full/png/drive-only-video-2-saves.png) |
| **Shot 2, voice** | "Everkeep saves new clips by itself, straight to your own Google Drive." |
| **Shot 3, picture** | Open the folder in Google Drive |
| **Listing video, 0:09 to 0:14** | "Connect Google Drive." It turns green |
| **Captions** | [48 seconds](pine-v4-full/everkeep-video-drive-only.srt), [30 seconds](pine-v4-full/everkeep-video-30s-drive-only.srt) |

## 10. Before these go live

| Item | What has to happen |
|---|---|
| **PC and NAS** | Ring support confirms the companion program is allowed |
| **Coverage card** | Test the shared-but-not-paid case in Ring's paid flow |
| **Adding encrypted clips** | Test saving a clip from a real encrypted camera |
| **Filming** | A real Ring doorbell, at a home we own or may film. No faces, house numbers, plates or other logos |
| **Ring device pictures** | Where the doorbell is not filmed for real, use only Ring's own product pictures or approved renders, from the Ring Press Center. Show it accurately and unmodified, with no other company's product in the same picture. The doorstep in this storyboard is a stand-in |
| **Screens in the video** | Record the working app with our own cameras. Ring puts its logo, time and device details in the corners of real clips, which these mockups do not show |
| **Badge** | One per picture, unmodified, not animated, in the opening and closing shots only. Check Ring's rules again on the day |
| **Ring My Apps button** | Test whether it can open that page directly. If not, show the steps |
| **Name** | "Everkeep" is still a working name. The icon has no letters, so it survives a change |

## 11. For engineering

- Styles, pine and landscape come from [`pine-v4/`](pine-v4/). Only additions are in [`pine-v4-full/extra.css`](pine-v4-full/extra.css).
- Colour never works alone: every green, gold or red state also has words or an icon.
- When saving stops, switch the aurora off. Do not dim the pine.
- Use Ring's `expires_at` for "Paid through". Treat `subscription_deactivated` as "saving paused, reason unknown".
- Do not promise to add clips recorded while a plan was inactive.
- **"Reconnect today to save them" is exact.** The worker retries a waiting clip for one day, then records it as not saved. Show the "up to 180 days" line in section 2 only if the app really keeps trying that long.
- Work out each SHA-256 while the file is being saved, and store it then. A fingerprint made only at download time would prove less.
- Account deletion keeps one audit record without personal data, as [ARCHITECTURE.md](../ARCHITECTURE.md) requires.
- Redraw everything (about 20 seconds, needs Chrome): `cd docs/design-boards/pine-v4-full && node build.mjs && node render.mjs`. It reports cut-off text. Add a name to redraw one picture: `node render.mjs video-4`.

**Credits.** Photos are the same Unsplash pictures credited in [Board 002](002-visual-design-board-pine-v4.md), under the [Unsplash License](https://unsplash.com/license). We removed the house number and number plate, and drew the parcel. The Ring Appstore badge is Ring's own file, unmodified.
