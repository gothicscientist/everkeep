# Signed-in screens: before and after

A clean-up of the screens a paying customer sees most: Clips, Incidents, Settings, and PC or NAS. Words, order and spacing changed. No flow, billing or data changed. The price is still $2.99/camera/mo.

**Before** is `main` at `8c27bdd`. **After** is this change. The pictures are captures of the real app with stand-ins for Ring and Google, so the household is sample data.

| Screen | Before | After |
|---|---|---|
| Clips | Already clean | Left alone |
| Clips, first clip saved | The date broke across two lines | The date stays in one piece |
| Clips with a problem | Every waiting clip repeated the reason. The offline bar took two lines | The reason is said once, at the top. Rows say "Waiting". The bar takes one line |
| New incident | Three sentences, an empty "No clips" card and five loose cards | One short line and one card |
| Incident | Five legend entries for one color, and the same date on every row | A legend only when there is something to explain, and the date once. Notes come before the tools, and the tools share one card |
| Settings | Email shown twice, a big Delete button, loose cards | Email once, a quiet Delete link, one Preferences card |
| Settings, Drive signed out | Reconnect looked like any other button | Reconnect is the green button |
| PC or NAS setup | Inside the Cameras card: a paragraph, a time zone menu, and a green button beside the gold one | Its own card with one field and one quiet button. The saved time zone is used, and it can still be changed in Settings |
| PC or NAS, connected | A stacked Remove button per computer, then the whole form again | One row per computer. The form opens from "Connect another computer" |

## Phone, 390 px

On the tall pictures, the tab bar sits where the first screen ends.

![Clips, and the first clip saved](png/phone-1-clips.png)
![Clips with Drive full, and with Ring signed out](png/phone-2-clips-problems.png)
![Incidents when empty, and a new incident](png/phone-3-incidents.png)
![An incident with three clips](png/phone-4-incident.png)
![Settings, and Settings with Drive signed out](png/phone-5-settings.png)
![PC or NAS setup, and two computers connected](png/phone-6-pc-setup.png)

## Desktop, 1280 px

![Clips](png/desktop-1-clips.png)
![An incident](png/desktop-2-incident.png)
![Settings](png/desktop-3-settings.png)
![PC or NAS setup](png/desktop-4-pc-setup.png)

## Make them again

`node capture.mjs <app checkout> <output folder> [scene ...]` photographs 25 states and checks each one for contrast, 44 px targets and overflow at 320, 390 and 1280 px. The [sheet script](../first-week/sheet.mjs) puts pictures side by side.
