# Design Board 003: Everyday Screens, Icon and Video

- **Status:** Ready for Founder Review
- **Owner:** Product & Design Lead
- **Last Updated:** 2026-12-25
- **Builds on:** [Board 001](001-everkeep-mvp-and-pricing.md) (product and price, locked) and Board 002 with the Design Playbook, both in [PR #15](https://github.com/gothicscientist/everkeep/pull/15)

These are rendered design mockups, not captures of a working app. Clips, dates, counts and the email address are sample data. Each problem screen is its own example, not one bad day.

**The idea:** when something goes wrong, the screen says what happened, what is still safe, and the one thing to do next.

This completes the screens Ring requires (ARCHITECTURE.md, section 3, item 10). Link confirmation and the camera list are in PR #15; everything else is here.

## 1. Settings and activity

![Settings on a computer](v3/png/settings-desktop.png)

![Activity log](v3/png/activity-desktop.png)

On a phone, with email alerts, help and the tour:

![Five everyday phone screens](v3/png/sheet-everyday.png)

- **Sound is a notice, not a switch.** Clips are saved without sound. Adding a switch is a separate product and legal decision.
- **At most one routine email a day.** Ring's design guide asks for this. Only "saving has stopped" is sent right away.
- **The log covers saves, gaps, sign-ins and downloads**, so a customer can see everything done with their footage.
- **The tour can be replayed from Help.** On first run it can be skipped.

## 2. When something is empty or wrong

![Six empty and problem screens](v3/png/sheet-problems.png)

| Screen | What the customer needs to know | Other wording needed |
|---|---|---|
| [No clips yet](v3/png/state-no-clips-yet.png) | Linking worked, and a doorbell press will test it | None |
| [PC off](v3/png/state-pc-off.png) | Waiting clips copy over when it is back on | PC only: "They are still in Ring, not saved by us yet." NAS: replace "PC" |
| [Drive disconnected](v3/png/state-drive-disconnected.png) | Older files are safe; sign in again | Drive full: "Google Drive is full. Free up space or choose another account." Drive only: "New clips are not being saved." |
| [Encryption turned on](v3/png/state-encrypted-camera.png) | Saving stopped, and the camera is still being paid for | None. Keeping encryption is always the first choice shown |
| [Camera gone quiet](v3/png/state-quiet-camera.png) | It may be fine, or a Ring setting may be skipping clips | None |
| [Linking failed](v3/png/state-link-failed.png) | Nothing is being saved yet; start again from the Ring app | None |

## 3. Plan and account

![Plan active, plan ended, delete account, account deleted](v3/png/sheet-plan-and-account.png)

- **Ring has no "paused" plan.** It tells us only that a plan is active or inactive. The pause is ours: we stop saving, and the customer keeps their files.
- **Ring doesn't tell us why a plan ended.** It can be a cancellation, a failed payment or a cancelled Ring plan, so the screen lists all three.
- **We also can't see a cancellation early.** The plan screen therefore says "Paid through", never "Renews". The plan screen in Board 002 says "Renews" and should change to match.
- **Deleting an account doesn't stop Ring's billing.** We say so before and after.

## 4. App icon and main image

<img src="v3/png/app-icon.png" width="300" alt="Everkeep app icon"> <img src="v3/png/cover-image.png" width="300" alt="Everkeep main image">

The icon is a clip dropping into a box you keep. It is flat green with no text and stays clear at 16 px.

![Icon and main image at store sizes](v3/png/store-size-check.png)

| File | Ring's rule | Ours |
|---|---|---|
| [App icon](v3/png/app-icon.png) | 1024 × 1024, PNG or JPEG, 2 MB at most, works on light and dark | 1024 × 1024 PNG, 0.01 MB, checked on both. Square corners, because the store rounds them |
| [Main image](v3/png/cover-image.png) | 1024 × 1024 recommended, 2 MB at most | 1024 × 1024 PNG, 1.1 MB |

**The icon matters more than the main image.** On December 25, 2026, Ring's store cards showed only the icon (50 to 54 px), name, short description and price. The main image appears on the app page, at 171 px.

Short description (101 of 125 characters): "Own your Ring footage. New clips save themselves to your PC, NAS or Google Drive as normal MP4 files." Narrow cards cut it after "Google Drive as", so the main point still shows.

## 5. Video for Ring's PR review

Ring asks for this 10 to 12 business days before publishing. We plan to send it by February 10, 2027.

![Seven-shot storyboard](v3/png/video-storyboard.png)

48 seconds, 89 spoken words.

| Time | On screen | Picture | Voice |
|---|---|---|---|
| 0:00 to 0:05 | Own your Ring footage. | A gloved hand sets down a parcel and presses a real Ring doorbell. Ring Appstore badge | "This is your Ring footage. Now you can own it." |
| 0:05 to 0:13 | New clips save themselves. | That same clip appears in Everkeep and turns green | "Everkeep saves new motion and doorbell clips by itself, to your own computer and your Google Drive." |
| 0:13 to 0:19 | Normal MP4 files. | Open the folder, double-click, it plays | "They're normal MP4 files, in folders you can open yourself." |
| 0:19 to 0:26 | Your copies don't expire. | Scroll past the 180-day line and open an older clip | "Ring keeps clips for up to 180 days. Your copies don't expire." |
| 0:26 to 0:35 | The whole incident in one download. | Pick clips, add a note, download. Hold on the amber gap for one second | "When something happens, pick the clips, add a note and download them together. Gaps are shown too." |
| 0:35 to 0:43 | $2.99 per camera, per month. Cancel any time in Ring. | Price beside the four limits: no free trial, no encrypted cameras, no older clips, no sound | "It's two ninety-nine per camera, per month, billed by Ring. Cancel any time and keep your files." |
| 0:43 to 0:48 | Everkeep | Icon, name and Ring Appstore badge | "Everkeep. Available in the Ring Appstore." |

Captions are ready in [everkeep-video.srt](v3/everkeep-video.srt). Show them in the left panel, under the headline.

### 30-second version for the listing

Ring limits the listing video to 30 seconds, MP4, at least 720p and 5 MB. At 5 MB, that is about 1.2 Mbit per second, so use still screens and few cuts. Ring recommends showing setup from start to finish. This version works without sound.

| Time | On screen | Picture |
|---|---|---|
| 0:00 to 0:04 | Own your Ring footage. | The doorstep shot |
| 0:04 to 0:10 | Choose your cameras. | Linking from the Ring app, then the camera list |
| 0:10 to 0:16 | Choose where clips go. | PC folder and Google Drive, both turn green |
| 0:16 to 0:23 | New clips save themselves. | Doorbell press, then the first clip appears |
| 0:23 to 0:27 | $2.99 per camera, per month. No free trial. | Price and "Cancel any time in Ring" |
| 0:27 to 0:30 | Everkeep | Icon, name and badge |

## 6. If Ring doesn't approve saving to a PC or NAS

Everything still works with Google Drive alone. These words change:

| Where | Drive-only wording |
|---|---|
| Short description | Own your Ring footage. New clips save themselves to your Google Drive as normal MP4 files. |
| Video, shot 2 screen | To your own Google Drive. |
| Video, shot 2 voice | "Everkeep saves new motion and doorbell clips by itself, to your own Google Drive." |
| Video, shot 3 | Open the folder in Google Drive instead of on a PC |
| Listing video, 0:10 to 0:16 | Connect your Google Drive. |
| Settings, activity and problem screens | Remove the PC rows and the PC-off screen |
| Icon and main image | No change |

## 7. Before these go live

- **PC and NAS saving:** needs Ring support's confirmation.
- **Filming:** a real Ring doorbell, at a home we own or have written permission to use. No faces, house numbers, plates or other companies' logos.
- **Screens in the video:** record the working app with our own test cameras. Clips from Ring carry Ring's logo, time and device details in the top corners; these mockups don't show that.
- **Ring approval:** send the video to Ring's PR team, and check the current badge rules on that day.
- **Buttons that open the Ring app:** test whether they can open Ring My Apps directly. If not, show the steps instead.
- **The name Everkeep** is still unconfirmed. The icon has no letters, so it would survive a change.

## 8. For the engineer

- Every screen has at most one solid button. Green and amber always come with words, never colour alone.
- Use Ring's `expires_at` for "Paid through". Treat `subscription_deactivated` as "saving paused, reason unknown".
- Clips recorded while a plan is inactive: don't promise to add them later.
- Account deletion keeps one audit record without personal data, as [ARCHITECTURE.md](../ARCHITECTURE.md) requires.
- Rebuild the images: `cd docs/design-boards/v3 && node build.mjs && node render.mjs` (needs Chrome; set `CHROME` if it is not in the usual Windows folder).

## Picture credits

Photos are from Unsplash, under the [Unsplash License](https://unsplash.com/license): [front door](https://unsplash.com/photos/grey-house-exterior-with-front-door-uzNUoanh8ok), [porch](https://unsplash.com/photos/grey-house-exterior-with-concrete-porch-en_HaoPY6zc), [patio](https://unsplash.com/photos/concrete-patio-and-fenced-backyard-3WvOuqnqQ0M), [backyard](https://unsplash.com/photos/backyard-with-wooden-fence-and-patio-x1rFTWcXoOc), [garage](https://unsplash.com/photos/white-house-with-garage-and-driveway-5UCliAbz1jw), [white car](https://unsplash.com/photos/white-car-in-autumn-leaf-driveway-ekm45EdHNFo). A house number and a number plate were removed, and the parcel is drawn. The typeface is Hanken Grotesk ([SIL Open Font License](v3/assets/OFL-hanken-grotesk.txt)). The Ring Appstore badge is Ring's own file, unmodified.
