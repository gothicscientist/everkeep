# From first opening the app to a paid camera: before and after

Ring sells the plan: customers start it in the Ring Appstore and manage it in Ring My Apps. There is no trial. We walked the path through the real app and fixed each place where someone could get stuck. The rules are in the [Design Playbook, section 7](../../DESIGN_PLAYBOOK.md).

**Before** is `main` at `c59953d`. **After** is this change. Ring and Google are stand-ins, so the household is sample data.

## What was in the way

| Moment | Before | After |
|---|---|---|
| Landing | Small grey price, and no word on where to get Everkeep | Price, who bills, and where to start |
| Signed out, or an expired link | A link inside a sentence, or no way on | Sign in, or where to start |
| Linked, no plan | "One step left", which was Google Drive. The missing plan was only beside each camera | "Two steps left", with **Start your plan** first |
| Where to start | Ring My Apps, which only manages a plan | The Ring Appstore. Restart stays in Ring My Apps |
| Back after paying | No button to check, and no answer | **Check again** asks Ring and always answers |
| Plan ended | Cameras listed, with no way back | The end date and how to restart |
| Ring does not answer | Looked like no plan | "Ring did not answer. Try again in a few minutes." |
| Setup | Ticks that did not follow the real state | Four true steps, one button |
| No camera and no Drive | "One step left", although two remain | "No camera to save" first |
| Very long camera name | Settings and Your cameras scrolled sideways | The name wraps |

## Phone, 390 px

![Before: landing, signed out, how it works, linked without a plan, plan ended](png/before-1.png)
![After: landing, signed out, how it works, linked without a plan, plan ended](png/after-1.png)
![Before: Clips and Settings without a plan, setup without a plan, setup done, link expired](png/before-2.png)
![After: Clips and Settings without a plan, setup without a plan, setup done, link expired](png/after-2.png)
![The return: checked with no plan, checked and paid, ready](png/return.png)

## Desktop

![Linked without a plan, checked and paid](png/desktop.png)

## Two emails

![Ring link ended, first clip saved](png/emails.png)

The templates are in `src/email/templates.ts`. **Nothing sends them yet.** Rules for sending:

| | Ring link ended | First clip saved |
|---|---|---|
| When | Ring stops accepting our access (`needs_relink`) | The first clip is in Google Drive |
| How often | Once each time the link ends | Once per account, ever |
| Kind | Service alert, stopped with "Saving stopped" | Routine, counts toward Ring's limit of one a day. Not sent if every email is off |
| Never | When the customer removed Everkeep: their data is erased | Prices, offers or anything to buy |

## Make them again

From `docs/design-boards/first-week`: `node capture.mjs ../../.. <folder> 2 3 4` takes the pictures and checks that each screen fits 320 px.
