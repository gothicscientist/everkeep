# The front door: before and after

The first page a customer or a Ring reviewer sees at geteverkeep.app, and How it works behind it. One picture, one price, one next step.

**Before** is `main` at `a9cfbe0`. **After** is this change. The phones show captures of the real app with stand-ins for Ring and Google. The household is made up. Its clip pictures are simple [drawings](scenes.mjs), so nothing here looks like real footage.

| Page | Before | After |
|---|---|---|
| `/`, signed out | One line and two buttons | Pine and moon, the real Clips screen, the price, and one button: How it works |
| `/how-it-works`, signed out | A list of text | Three steps, each with its real screen, then where to start and the price |
| `/how-it-works`, signed in | A long list | The same three steps in fewer words |
| `/` before the Ring keys exist | Went to Support | The same front page with "Coming soon". No button or sign-in link that cannot work yet. Without company details it still goes to Support |

How it works ends in words, not a button, because Everkeep has no Ring Appstore link yet. When the listing is live, that is the place for the gold button.

## Phone, 390 px

![Front page](png/phone-1-front.png)
![How it works](png/phone-2-how.png)
![How it works, signed in](png/phone-3-how-signed-in.png)

## Desktop, 1280 px

![Front page](png/desktop-1-front.png)
![How it works](png/desktop-2-how.png)

[Full page including the closing price](png/desktop-2-how-full.png)

## Every window

The phone always stands in the ground, the hills keep their tops, and the moon and pine stay beside the phone.

![Front page from 320 to 900 px](png/sizes-1-front-small.png)
![Front page at 1440 and 1920 px](png/sizes-2-front-large.png)
![How it works from 320 to 768 px](png/sizes-3-how-small.png)
![How it works from 900 to 1920 px](png/sizes-4-how-large.png)

## Also here: a failed PDF after a finished ZIP

The green ring now goes away when the PDF starts, so red words never sit inside it.

![Red words, no green ring](png/phone-4-pdf-after-zip.png)

## Make them again

From the app checkout, `node docs/design-boards/start-and-pay/capture.mjs . <output folder> 41 42 43 44` photographs the pages and checks 44 px targets and overflow at 320, 390 and 1280 px. The two signed-out pages get thirteen more sizes up to 2560 px. The capture checks for broken images, wrapped prices or closing headings, cropped hills and misplaced artwork. Check contrast over the landscape by eye.

The screens inside the phones are `assets/ui/front/*.webp`. When Clips, the plan card or the Drive card changes, run the same script with `51 52 53` and copy `clips.webp`, `plan.webp` and `drive.webp` from the output folder.
