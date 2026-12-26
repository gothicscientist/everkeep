# Saves and downloads you can feel: before and after

Short, calm answers to two real moments: a clip is saved, and a case file is on the device. No points, no confetti, no new claims. Price, billing and flow are unchanged.

**Before** is `main` at `e8e8975`. **After** is this change. The pictures are captures of the real app with stand-ins for Ring and Google, so the household is sample data.

| Moment | Before | After |
|---|---|---|
| First clip saved | The headline came in after its own date line, and the Google Drive check vanished for a moment. A clip that saved between two checks of the page got no moment | The clip lands, its check draws, then the words, the button and the moon answer. It also plays when the page never saw the clip waiting |
| Every later save | Only the row lit up | The number lifts too |
| Download ZIP | A thin bar under the buttons | The button itself fills with the real progress, then says "✓ Downloaded" for 3 seconds |
| Summary PDF | No answer at all | The same answer as the ZIP |
| A download that stops | Red words | Red words, and never a check |
| Reduced motion | | Every end state, with nothing moving |

If the page is in the background, the save moment waits until the customer looks at it.

## Phone, 390 px

![First clip saved, over time](png/phone-1-first-clip.png)
![Download ZIP](png/phone-2-zip.png)
![Summary PDF](png/phone-3-pdf.png)

## Narrow phone, 320 px

The price stays whole, "Billed by Ring" lines up with it, the headline clears the tree, and a Setup button stands under its words. No dot is left alone at the end of a clip line.

![Setup, Start your plan and Connect Google Drive](png/narrow-1.png)
![The clip line](png/narrow-2-dot.png)

Setup when cameras have motion off (words from #103):

![Setup with motion off](png/narrow-3-motion-off.png)

## Desktop, 1280 px

![First clip saved](png/desktop-1-first-clip.png)
![Download ZIP](png/desktop-2-zip.png)

## Make them again

`node capture.mjs <app checkout> <output folder> [phone|desktop]` plays each moment, stops it at fixed times and photographs it. It works on an older checkout too. The 320 px screens come from [the start-and-pay script](../start-and-pay/capture.mjs).
