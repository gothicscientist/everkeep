# The front door: before and after

The first page a customer or a Ring reviewer sees at geteverkeep.app, and How it works behind it. One picture, one price, one next step.

**Before** is `main` at `a9cfbe0`. **After** is this change. The phones show captures of the real app with stand-ins for Ring and Google. The household is made up, and its clip pictures are plain green tiles, so nothing here looks like real footage.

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

## Also here: a failed PDF after a finished ZIP

The green ring now goes away when the PDF starts, so red words never sit inside it.

![Red words, no green ring](png/phone-4-pdf-after-zip.png)

## Make them again

From the app checkout, `node docs/design-boards/start-and-pay/capture.mjs . <output folder> 41 42 43 44` photographs the pages and checks contrast, 44 px targets and overflow at 320, 390 and 1280 px.

The screens inside the phones are `assets/ui/front/*.webp`. When Clips, the plan card or the Drive card changes, run the same script with `51 52 53` and copy `clips.webp`, `plan.webp` and `drive.webp` from the output folder.
