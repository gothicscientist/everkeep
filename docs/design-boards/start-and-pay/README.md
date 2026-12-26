# Pay and get started: before and after

The screens where a new customer decides to pay and reaches a first saved clip. Each one now has one obvious next step. Layout, styling and a few shorter lines changed, not how anything works. The price is still $2.99/camera/mo, with no trial.

**Before** is `main` at `678fff1`. **After** is this change. The pictures are captures of the real app with stand-ins for Ring and Google, so the household is sample data.

| Screen | Before | After |
|---|---|---|
| First screen after linking Ring | The price was small, inside a sentence. Drive had its own big card and pushed the cameras down | The price has its own line, one wide gold button, and Drive is one quiet row. All three cards fit on the first screen |
| No plan, on Clips | A small card with the price broken over two lines | A tall picture, the price on one line, one wide button |
| Plan ended | The date, the clips and the price in one paragraph | What they still own first, then the price, then one wide button |
| Connect Google Drive | A small button on the left | One wide button |
| Waiting for the first clip | A small card on an empty page | A tall picture with one thing to do: walk past a camera |
| Settings without a plan | A gold and a green button competed | One gold button. Connect is quiet until there is a plan |

## Phone, 390 px

![After linking Ring, and after the plan ended](png/phone-1-pay.png)
![Clips without a plan, and before Drive is connected](png/phone-2-start.png)
![Waiting for the first clip, and Connect Google Drive](png/phone-3-first-clip.png)
![Settings and Setup without a plan](png/phone-4-settings.png)

## Desktop, 1280 px

![After linking Ring](png/desktop-1-pay.png)
![Clips without a plan](png/desktop-2-clips.png)

## Make them again

`node capture.mjs <app checkout> <output folder> [scene ...]` photographs 16 states and checks each one for contrast, 44 px targets and overflow at 320, 390 and 1280 px. The [sheet script](../first-week/sheet.mjs) puts pictures side by side.
