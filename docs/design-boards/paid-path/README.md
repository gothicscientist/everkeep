# The paid path: before and after

Ring takes the payment, there is no trial, and customers pay from day one. So the screens around the plan have to say three things fast: what they get, what to do next, and what they keep. We walked the whole path in the real app at 320, 390 and 1280 px and fixed the weakest screens. The rules are in the [Design Playbook, section 7](../../DESIGN_PLAYBOOK.md).

**Before** is `main` at `d0f4556`. **After** is this change. Ring and Google are stand-ins, so the household is sample data. The effect on sales is not measured.

## What was in the way

| Moment | Before | After |
|---|---|---|
| Landing | "Every new Ring clip", which is more than we save | New motion and doorbell clips from the cameras in the plan |
| Linking Ring | Talks about email and what is left to do | What Everkeep does for them, then the button |
| Linked, no plan | Price and a paragraph. The first button was **Check again**, before any check | What they get, the price, four numbered steps, **Check my plan** |
| Same page, Google Drive | A second full-color button competed with the plan | "Then connect Google Drive", with a quiet button |
| Clips, no plan | **Check my plan**, although they had none, and "No clips yet." | **How to start** opens the steps |
| Settings, no plan | "Saving is paused", although it never started | "Not saving yet" |
| Plan ended | What they still own was a footnote, or missing | "Your 5 saved clips stay where they are." comes first, then three steps |
| Payment problem | Not mentioned | "If a payment failed or your Ring subscription ended, fix that in the Ring app first." |
| Active again | "Your plan is active.", and the way on was far below | Says that new clips are saved from now on, with **Go to Clips** beside it |
| Ring did not answer | Clips still said "No active plan" and "Start your plan", even to someone who had paid | "Plan not confirmed" on every page, "If you already paid, do not pay again.", and **Check again**. No promise that saving starts once Ring confirms |
| Every camera encrypted | The price and the steps to pay, before saying that no camera can be saved | "No camera to save" first, with no price. Then **Review cameras** |
| Two Ring accounts, no plan | The same panel twice, with no names | One panel that names the cameras of each account |
| Two Ring accounts, one just paid | The active plan spoke for both: the new cameras were "Not in your plan" | Each account has its own plan line. The unconfirmed one keeps **Check again** |
| Two Ring accounts, same camera names | No way to tell them apart | A number and the day each was linked |
| Monthly email, two cameras offline overnight | "This outage continued", without saying which camera | Every line names its camera |

Not changed, because they already had one clear next step: connecting Drive, waiting for the first clip, first clip saved.

## Starting, phone, 390 px

![Before: landing, link Ring, linked without a plan, Clips and Settings without a plan](png/1-start-before.png)
![After: the same five screens](png/1-start-after.png)

## Ended, and back again

![Before: Clips, cameras and Settings after the plan ended, and the check that finds it active](png/2-back-before.png)
![After: the same four screens](png/2-back-after.png)

## Small phone, 320 px

![Before: linked without a plan, Clips without a plan, plan ended, Settings after the plan ended](png/3-small-before.png)
![After: the same four screens](png/3-small-after.png)

## Desktop, 1280 px

![Before: linked without a plan, plan ended, Settings without a plan](png/4-desktop-before.png)
![After: the same three screens](png/4-desktop-after.png)

## After paying

![Paid and Drive next, setup finished, waiting for the first clip, first clip saved](png/5-saving.png)

## Ring did not answer

![Your cameras, Clips, Settings and Setup, all saying that the plan is not confirmed, each with one Check again button](png/6-no-answer.png)

## Every camera encrypted

![Your cameras, Clips, Settings and Setup without a plan, and Setup with an active plan, all saying first that no camera can be saved](png/7-encrypted.png)

## Two Ring accounts, one of them unconfirmed

![Your cameras, Clips, Settings and Setup, each naming the Ring account whose plan is not confirmed, and Settings for two accounts with the same camera names](png/9-one-of-two.png)

## Google Drive breaks for the paid one

![Clips leads with the Google Drive problem and keeps Check again for the other Ring account, and Setup names both, for a full Google Drive and a signed-out one](png/10-drive-and-silent.png)

`test/planScreens.test.ts` opens all of these pages in every mix of plan (active, not confirmed, none, ended), Google Drive and encryption, with one Ring account and with two.

## Two Ring accounts, and the monthly email

![One plan panel that names the cameras of two Ring accounts, and a monthly email that names the camera on every offline line](png/8-accounts-and-email.png)

## What Ring does not tell us

We made no screens for these, because the app cannot know them:

- **A failed payment.** It looks like any other ended plan.
- **Why a plan ended.** Ring sends no reason.
- **Cancelled, but paid until a date.** We only see the date, shown as "Paid through".
- **Where someone came from,** and whether they paid before they linked Ring.
- **A resubscribe as such.** We see a plan that is active again.

## Make them again

From `docs/design-boards/first-week`: `node capture.mjs ../../.. <folder>` takes every picture and checks each one at the three sizes. `node sheet.mjs` puts pictures side by side.
