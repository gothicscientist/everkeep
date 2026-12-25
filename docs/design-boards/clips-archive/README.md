# Clips archive: before and after

Pictures of the **real Everkeep page** (`/clips`) in headless Chrome at **320 px**, **390 px** and **1280 px**, with reduced motion on. The checks also run at 860 px (tablet).

Ring and Google are the in-process test fakes (`test/helpers`), so camera names, times and pictures (stamped `SAMPLE`) are sample data. The HTML, CSS and JavaScript are the production code.

## Run it again

```bash
node docs/design-boards/clips-archive/capture.mjs . /tmp/everkeep-clips-after --check
```

To go faster, run parts side by side: `--scene '^0[1-2]'`, `--scene '^0[3-5]'`, `--scene '^0[6-8]'`.

`--check` fails on any of these:
- the page scrolls sideways
- a button, link or menu is under 44 px tall, the page navigation included
- an inline style or event handler in the page, or a CSP error
- a broken picture left on the page
- British spelling, a banned claim, or PC/NAS words while the companion is off
- the green glow shows when saving does not work, or is missing when it does
- an animation runs with reduced motion on
- a real click on `Add to incident` does not put the clip in that incident
- a refresh of the list closes an open `Add to incident` menu, or loses the keyboard's place in it
- a new clip moves the page while the keyboard is on a lower clip and the customer is at the top

The page before the last round (`0510e97`) fails the touch height and refresh checks. The new page passes.

## What changed

### Clip rows
- Time and event first, then camera and length, then one plain status. Before, all of it was one long sentence.
- The status has an icon and a word. Green is only for clips that are saved.
- `Open in Google Drive` and `Add to incident` have their own place. `Add to incident` shows only on saved clips and lists the 3 newest incidents.
- The two newest days say `Today` and `Yesterday`, with the date.
- Long camera names wrap inside the row.

![Clips before and after on phones](png/populated-phone.png)

![Clips before and after on desktop](png/populated-desktop.png)

### Search
- The form stays closed after a search, so results come first. Each active filter is a chip that one tap removes, and `Clear all` removes them all.
- An empty search says `No clips match this search.` with one `Clear search` button.
- The offer to back up another camera is hidden during a search.

![Search and empty search on a phone](png/search-phone.png)

![Search on desktop](png/search-desktop.png)

### Offline times
- One calm row with an ember `!`, the word `Offline` and the exact times. It matches the incident timeline.

![Offline times](png/offline-phone.png)

### Google Drive full or signed out
- The hero keeps its existing rules: no glow while saving does not work, and one button to fix it. The rows below use the new layout.

![Google Drive full and signed out](png/drive-problems-phone.png)

### Open menus and clips past 180 days

![Search form and Add to incident open](png/menus-open.png)

![Clips past 180 days](png/past-180-phone.png)

### The list stays where you read it
- A new clip at the top no longer pushes the other clips down while you read further down, so a tap hits the right clip. At the top of the page, the new clip comes into view as before.
- `capture.mjs --scene 09` measures this in Chrome at 320, 390, 860 and 1280 px, also with Chrome's own scroll holding switched off, because Safari may not have it.

## Not tested

Real Ring and Google accounts, real phones, Safari, and screen readers.
