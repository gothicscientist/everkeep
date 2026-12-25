# Mobile touch targets and email alerts

Every live page of Everkeep measured in real Chrome at 320, 390 and 1280 px wide, with reduced motion on and sample data from `test/helpers`.

- **44 px targets across 31 pages.** Every standalone link, button (`.btn.sm`), select, input, checkbox label, fold-out `<summary>`, pagination link, sidebar item and incident timeline block is at least 44 px tall, with zero overlap and zero horizontal overflow.
- **No iOS Safari form zoom.** All text inputs, date/time fields, selects and textareas use 16 px font size so tapping a field on iPhone does not zoom the screen.
- **Clearer email alerts.** `/settings/emails` states that a camera that comes back online before the weekly email goes out is not emailed at all.
- **Cleaner offline emails.** Each camera and offline time appears once (never repeated in both the banner and the first paragraph). Weekly multi-camera and still-offline emails list each camera on its own row (`Since ...` or `Still offline`) and wrap long 44-character camera names cleanly at 320 px.

## Key 320 px captures

- [Email alerts](png/email-alerts-320.png)
- [Offline email — weekly, 4 cameras incl. still offline](png/email-week-320.png)
- [Offline email — weekly, 1 new + 1 still offline](png/email-week-still-320.png)
- [Offline email — 1 camera](png/email-one-320.png)
- [Offline email — 2 cameras together](png/email-together-320.png)
- [Settings](png/settings-320.png)
- [Help](png/help-320.png)
- [Incidents](png/incidents-320.png)
- [Incident detail](png/incident-320.png)
- [Your cameras](png/cameras-320.png)
- [Clips](png/clips-320.png)
- [Delete account](png/delete-account-320.png)
- [Sign in](png/sign-in-320.png)
- [Ring linking](png/linking-320.png)

## Run the check again

`node docs/design-boards/touch-targets/capture.mjs . docs/design-boards/touch-targets/png`
