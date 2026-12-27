# What to save

An owner picks per camera what is worth saving, so passing cars and squirrels do not fill the storage. Everything stays the default and needs no action: nobody meets this choice during setup.

The pictures are captures of the real app with sample data. The rule is a stand-in here (`test/helpers/fakeSaveChoices.ts`): the real one is a separate change (T022). Until it supplies `saveChoice` on a camera, every page is the same as before.

| Moment | What the owner meets |
|---|---|
| Default | Settings as before, with a small arrow on each camera that is saved |
| Opened | Everything or Choose types. "Save changes" comes with the first change |
| Choice made | The closed row names the types |
| No labels from Ring | Every clip still saves, and the page says so |
| Skipped clip | It stays in Clips as "Skipped by you", with "Save it anyway" while Ring has it |
| Saved anyway | A saved clip like any other |

## Phone, 390 px

![Choosing](png/phone-1-choose.png)
![Other states](png/phone-2-states.png)
![Clips](png/phone-3-clips.png)

## Desktop, 1280 px

![Choosing](png/desktop-1-choose.png)
![Choice made, and labels missing](png/desktop-2-chosen.png)
![Clips](png/desktop-3-clips.png)

## Make them again

`node ../where-clips-live/capture.mjs <app checkout> <output folder> save` photographs these states at 320, 390 and 1280 px. Add `--keys` to make the choice with the keyboard.
