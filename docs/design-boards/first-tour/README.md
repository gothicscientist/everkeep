# The first-visit tour

Three short steps over the first page a customer sees after linking Ring. It opens by itself once and can be skipped at any step.

- **Once per customer.** The server remembers it, so it does not come back in another browser. If the browser cannot tell the server, it opens once more.
- **Three ways out.** Skip, the last button and the Escape key. Help has a Quick tour button to see it again.
- **No surprises.** Nothing moves with reduced motion. Without JavaScript there is no tour and no button.

The pictures inside the tour are drawings with sample words. The household behind it is sample data.

## Phone, 390 px

| 1 | 2 | 3 |
|---|---|---|
| ![New clips save themselves](png/01-phone.png) | ![Find any clip fast](png/02-phone.png) | ![Show what happened](png/03-phone.png) |

[Help with the Quick tour button](png/04-help-phone.png)

## Desktop

![Step 1](png/01-desktop.png)
![Step 2](png/02-desktop.png)
![Step 3](png/03-desktop.png)

## Make them again

`node capture.mjs <app checkout> <output folder>` takes these pictures in the real app. It also checks every step at 320, 390, 640, 844 and 1280 px wide: nothing leaves the screen, buttons are at least 44 px, focus is on the title, the browser reports no blocked file or script error, and the tour opens only once.
