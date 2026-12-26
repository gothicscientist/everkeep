# Clean UI & Copy Declutter Overhaul

Before (`origin/main` `3516260`) vs. After (`ux/clean-ui-overhaul`) rendered screenshots at **390×844 mobile** and **1280×800 desktop** from the real Express app with the follow-up screenshots in `png/review-after`.

## Measured Impact (390 px Mobile)

| Screen | Before | After | Reduction |
|---|---:|---:|---:|
| Landing (`/`) | 71 words | 20 words | -72% |
| Link Ring (`/ring/link`) | 77 words | 26 words | -66% |
| Setup / Connect Drive (`/ring/linked`) | 515 words · 980 px | 44 words · 844 px | -91% words · fits 1 screen |
| Setup Checklist (`/onboarding`) | 48 words | 37 words | -23% |
| Clips Feed (`/clips`) | 180 words · 1700 px | 84 words · 1011 px | -53% words · -689 px |
| Clips Ready (`/clips`) | 36 words | 22 words | -39% |
| Cameras (`/ring/linked`) | 139 words · 1262 px | 50 words · 844 px | -64% words · fits 1 screen |
| Settings (`/settings`) | 189 words · 1527 px | 68 words · 1114 px | -64% words · -413 px |
| Incidents (`/incidents`) | 37 words | 29 words | -22% |
| Incident Detail (`/incidents/:id`) | 153 words · 1797 px | 124 words · 1412 px | -19% words · -385 px |
| Activity (`/activity`) | 121 words · 1043 px | 109 words · 844 px | fits 1 screen |

## Interaction review

Compare `png/review-before` and `png/review-after`. Scene 12 opens the last menu at full scroll. The script taps the incident on mobile and clicks on desktop, checks the browser POST origin and redirect, then reloads. Scene 15 shows the result. The test requires the fourth clip in both the page and the store. The baseline fails because the action is obscured. Moving the menu alone reproduced a null origin and HTTP 403 on both screens.

Scene 13 has two offline cameras. Scene 14 reopens the time zone picker after saving UTC. Scene 16 is a two-day incident with clips hours apart. Every scene is also checked at 320 px, and the timeline fails if two blocks overlap. Target checks cover width and height, including inline links. Contrast checks use solid backgrounds only. These are Chrome renders with simulated accounts.

## Reproduce

```bash
node docs/design-boards/clean-ui-overhaul/capture.mjs . docs/design-boards/clean-ui-overhaul/png/review-after
```
