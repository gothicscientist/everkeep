# Which cameras are saving

Pictures of the real app and the real monthly email with sample data. A household can have cameras that are paid for, not in the plan, encrypted, offline, or without a Google Drive to save to. Each page now says which, and gives one step to add a camera.

## What was weak

| Place | Before | After |
| --- | --- | --- |
| Cameras | "2 of 3 cameras covered", also when no Google Drive was connected | "Everkeep is saving 2 of 3 cameras." or "No camera is being saved right now", with the reason. Every camera says Saving, Not saving, Motion off or Offline now |
| Cameras, adding one | One sentence with no camera name and no price. Not there when every shared camera was paid for | "Add a camera": the name, one step in the Ring app, the price, and that Ring bills it. It also says that Everkeep sees only shared cameras |
| Settings | A check mark for a paid camera, also without Google Drive | The check mark only when clips are really saved. "Add another camera" goes straight to that part of Cameras |
| Clips | A gold button that only opened another page. Nothing about a paid camera that is encrypted | The step itself, and only **Dismiss**. A paid, encrypted camera gets a plain note |
| Clips, empty search for one camera | "No clips match this search." | The reason too: not in the plan, or video encryption is on. No price |
| Monthly email | "9 clips weren't saved", as if something had failed. No camera names | "Not being saved now: Garage (not in your plan)". Real failures still show as failures |

## What was already clear and did not change

The offline notes on Clips and Cameras, the encryption steps, the warning about paying for a camera that cannot be saved, and the card at the top of Clips.

## Rules that kept it honest

- Nothing is offered while Google Drive is missing, signed out or full: one more paid camera would not be saved either.
- A sensor, an encrypted camera, or one that Ring did not describe is never offered.
- When Ring does not answer, the app does not say what is saving.
- The email has no price and no offer.
- **Dismiss** works as before: the note stays away until the list of cameras changes.

![Cameras](png/cameras-before-after-390.png)

![Clips](png/clips-before-after-390.png)

![Settings](png/settings-before-after-390.png)

![Monthly email](png/email-before-after-390.png)

## After the review

These pictures are newer than the ones above. The Cameras page now also shows "Add a camera" without a Google Drive, with what to do first and no price.

| Case | Now |
| --- | --- |
| Garage was just paid for, and Ring does not answer about the plan | "Plan not confirmed" on Cameras and Settings, in the search and in the email, and no offer, until Ring answers about the plan. An answer about the cameras is not enough |
| Two Ring accounts, one without a Google Drive | Only the account that is saving gets an offer |
| Encryption was just turned off | "Check again" looks at Google Drive first, then the plan. It offers or promises nothing while clips have no place to go |
| "Add another camera" in Settings | Always leads to a part of Cameras that exists |
| Motion detection is off on the only paid camera | "Only doorbell button presses can be saved", not "saving 0 of 2" |

![Just paid, and Ring does not answer](png/plan-not-confirmed-390.png)

![Two accounts, encryption turned off, motion detection off](png/after-review-390.png)

## Checked

`node capture.mjs <app checkout> <folder>` opens 32 scenes in Chrome at 320, 390 and 1280 px. It looks for text that is cut off, too small or too pale, and small buttons.

Not tested: a real Ring account, the exact screens in Ring My Apps for adding a camera, real email apps, Safari, Firefox, real phones and screen readers. We have no data yet on whether more people add a camera.
