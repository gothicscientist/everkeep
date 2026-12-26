# The first week: before and after

A customer pays $2.99 per camera before they first open Everkeep, and there is no free trial. We walked a new customer's path through the real app, in 16 states, and fixed each place where they could doubt that it works or not know what to do next. The rules we use are in the [Design Playbook, section 7](../../DESIGN_PLAYBOOK.md).

**Before** is `main` at `d02bb96`. **After** is this change. Ring and Google are stand-ins, so the household is sample data. The stand-in clip pictures cannot be displayed, so these captures also show what happens when a picture fails.

## The biggest doubts we fixed

| Moment | Before | After |
|---|---|---|
| Ring signed out | "Copying new clip", with a live light, while nothing could save | "Ring is signed out" and how to fix it |
| Drive not connected | "Saving is paused. 0 clips kept." No reason, no button | "One step left" and Connect Google Drive |
| Just connected Drive | Back on the cameras page | On Clips: "Ready for your first clip", and how to test it |
| First clip saved | "1 clip kept", with the clip below a long search form | "Your first clip is saved" and Watch it |
| Quiet day | A number, with no sign of when it last worked | Last clip, and "Nothing new from Ring since." |
| Camera offline | Only a row in the list | A note at the top that names the camera |
| Drive full or signed out | A label with no button | See what fills it, or Reconnect Drive |
| Plan ended | "Saving is paused", and check marks beside unpaid cameras | The date it ended, how to restart, "Not in your plan" |
| Cancelling | Small grey text | "Change or cancel", with "Saved clips stay where they are." |

## Phone, 390 px

![Linked, no Drive yet, Drive connected, waiting](png/phone-1-start.png)
![Copying, first clip saved, quiet day, camera offline](png/phone-2-saving.png)
![Drive full, Drive signed out, Ring signed out, plan ended](png/phone-3-needs-you.png)
![Link page, Settings, Settings after the plan ended, cameras](png/phone-4-billing.png)
![No camera from Ring, two cameras offline with a very long name](png/phone-5-edge.png)

![A camera added outside the plan: one, two, a long name, and Your cameras](png/phone-6-added-camera.png)
![The one email about it: one camera, two, and a long name](png/email-added-camera.png)

## Desktop

![No Drive yet, first clip saved](png/desktop-1.png)
![Ring signed out, Settings](png/desktop-2.png)

## Make them again

`node capture.mjs` photographs these states and those of [the paid-camera board](../open-to-paid/README.md), checks each one at 320, 390 and 1280 px (nothing cut off, contrast, text size and 44 px targets), and `node sheet.mjs` puts pictures side by side. The first lines of each file say how to run it.
