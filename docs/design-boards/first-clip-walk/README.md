# From Ring to the first clip: a walk

We walked a new customer through the real app, tap by tap, at 390 and 1280 px, on the usual path and eight detours. Ring and Google are stand-ins, so the household is sample data. **Before** is `main` at `43531c7`.

Two screens misled a customer who had already paid. Those are fixed, with words and screens we already had. The rest was checked and left alone.

## Paid, but told to pay

Customers pay in Ring before they link. Ring's notice about that payment came before the link, so we threw it away. When Ring's own list was late, the page asked for a second payment. Now the notice is remembered for up to an hour. It saves nothing by itself: only Ring's list does.

![Paid before linking, phone](png/paid-early-390.png)
![Paid before linking, desktop](png/paid-early-1280.png)

## Paid and encrypted, but "0 of 2 in plan"

The same card said "Encrypted camera in plan". The count now agrees with it.

![Encrypted cameras, phone](png/encrypted-390.png)
![Encrypted cameras, desktop](png/encrypted-1280.png)

## Taps and screens until Everkeep is ready for the first clip

The same on phone and desktop. After that, the first clip shows on Clips without another tap.

| Walk | Before | After |
|---|---|---|
| Usual path, Google Drive | 4 taps, 5 screens | the same |
| Usual path, PC | 3, 4 | the same |
| Closed the Google window | 7, 8 | the same |
| Came back a day later | 5, 7 | the same |
| A day later, other browser | 8, 10 | the same |
| Paid, Ring's list is late | 5, 7 | 3, 5 |
| No word from Ring at all yet | 6, 8 | the same |
| All cameras encrypted | 6, 8 | the same |
| Two of five cameras in the plan | 4, 5 | the same |

One of the two taps saved is the tour's Skip. The tour never opens over an unconfirmed plan, so it waits for the next visit to the cameras page, and stays in Help.

## Walk it again

`node walk.mjs <app checkout> <output folder> [walk ...]` takes every step in Chrome, photographs it, counts taps and screens, and checks contrast, overflow and 44 px targets.
