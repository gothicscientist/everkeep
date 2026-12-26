# More cameras per home: before and after

The one offer of another camera, for a customer whose first camera already saves. **Before** is `main` at `b7b9875`. **After** is this change. The pictures are captures of the real app with stand-ins for Ring and Google, so the household is sample data.

**Where customers got stuck:** the bar said "3 cameras not in plan" but not what that costs them, and Add led to one gray line that did not say how. Everkeep already counted the clips those cameras missed, and showed the number nowhere.

| Screen | Before | After |
|---|---|---|
| Clips, bar | A state and a price, broken in the middle of a phrase | The clips that were not saved in the past 7 days, then the price. The same height on a phone |
| Clips, nothing missed | The same bar | No reason is made up: the state and the price |
| Clips, no clip saved yet | The bar competed with "Ready for your first clip" | No bar until the first clip is saved |
| Your cameras | "Not in plan" on each row, and one gray line | Each row says what that camera missed. Three short steps say how to add it |
| Every camera in the plan | Nothing | Nothing |

The rules stay: one bar at most, a dismissed camera stays dismissed even when it misses more, an encrypted camera is never offered, and nothing is offered while Ring is silent. Ring's documents describe no link to My Apps, so the page says the way there.

## Why only this moment

- **An incident with an unsaved camera nearby:** left out. It needs a new element, comes when someone is under stress, and we do not know which cameras are near each other.
- **The monthly email:** left out. A dismissal is kept in the browser, so the email would bring back an offer someone had closed.

## Phone, 390 px

![Clips with 1, 3 and 4 of 4 cameras in the plan](png/phone-1-clips.png)
![Your cameras with 1, 3 and 4 of 4 in the plan](png/phone-2-cameras.png)
![Nothing missed, a long name, and no clip yet](png/phone-3-quiet-and-first.png)

## Desktop, 1280 px

![Clips with 1, 3 and 4 of 4 cameras in the plan](png/desktop-1-clips.png)
![Your cameras with 1, 3 and 4 of 4 in the plan](png/desktop-2-cameras.png)

## Make them again

`node capture.mjs <app checkout> <output folder> [scene ...]` photographs 9 states and checks each one at 320, 390 and 1280 px. The [sheet script](../first-week/sheet.mjs) puts pictures side by side.
