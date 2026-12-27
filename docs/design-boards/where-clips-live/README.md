# Where should we keep your clips?

A customer without Google Drive or a computer that stays on had nowhere to save. Right after paying, one question now has three answers, and one tap is enough for the first. With the server switch off, every page is the same as before.

The pictures are captures of the real app with sample data. Everkeep cloud is a stand-in here (`test/helpers/fakeCloud.ts`): the storage is a separate change.

| Moment | What the customer meets |
|---|---|
| Right after paying | One question, three places, one short line each. Nothing is chosen before a tap |
| A place is chosen | Clips opens, and the other places wait under "Add another place" |
| Change later | Settings lists all three places. Stopping takes two taps, and saved clips stay |
| 80% of the month used | One slim bar, the share used, and the day it starts again |
| Monthly space used | Doorbell presses still save. Every clip left out has a Save button |
| Plan ended | The last day to download, and one button for it |
| Switch off | The page as it is today |

## Phone, 390 px

![First choice](png/phone-1-choice.png)
![Each place chosen](png/phone-2-chosen.png)
![Change later](png/phone-3-change.png)
![80% of this month used](png/phone-4-month-80.png)
![Monthly space used](png/phone-5-month-used.png)
![Plan ended](png/phone-6-plan-ended.png)
![Switch off](png/phone-7-switch-off.png)

## Desktop, 1280 px

![First choice](png/desktop-1-choice.png)
![Places chosen, and change later](png/desktop-2-chosen-change.png)
![80% and monthly space used](png/desktop-3-month.png)
![Plan ended, and switch off](png/desktop-4-ended-off.png)

## Three headlines for the first store picture

Held for the next set of store pictures. None is tested with customers.

1. **Clips expire. / Pick where yours go.** The reason first, then the choice. Try this one first. True with the switch on or off.
2. **Keep your clips. / You pick where.** The calmest. True with the switch on or off.
3. **Cloud, Drive or home. / You choose.** The most concrete. Use it when Everkeep cloud is on for customers, not before.

## Make them again

`node capture.mjs <app checkout> <output folder> [scene ...]` photographs each state at 320, 390 and 1280 px and checks contrast, touch targets and overflow.

- `--html` writes the pages without pictures. Compare the `off-` scenes of two checkouts: they have to be the same.
- `--keys` answers the question with the keyboard and lists what a screen reader is told.

The [sheet script](../first-week/sheet.mjs) puts pictures side by side.
