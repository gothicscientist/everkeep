# Incidents, Multi-Camera Timeline & Case Export — Live UX & PDF Overhaul

Before and after captures of the **real Everkeep web app** (`/incidents`, `/incidents/:id`, `summary.pdf`, and real `app.js` `/export.zip` download) rendered in headless Chrome at **320 px**, **390 px**, and **1280 px**, plus the real Case Summary PDF rendered to PNG from `renderCaseSummaryPdf()`.

Ring and Google use the in-process test fakes (`test/helpers`), so camera names, clip thumbnails (stamped `SAMPLE`), and timestamps are sample data. All HTML, CSS, JavaScript, ZIP creation, and PDF generation run through the real production code.

## Re-run the captures and automated checks

```bash
node docs/design-boards/incidents/capture.mjs . /tmp/everkeep-incidents-after --check
```

The `--check` flag verifies across 320 px, 390 px, and 1280 px:
- 0 horizontal overflow
- 44 px+ height on all interactive buttons and disclosure summaries
- 0 inline `[style]` attributes in server-rendered HTML, 0 inline event handlers, 0 CSP console errors
- 0 broken images left in the DOM (missing Ring thumbnails fall back cleanly to evergreen tiles)
- 0 British spellings (`neighbour`) and 0 banned claims (`court-ready`)

## What changed

### 1. Incidents Index (`/incidents`)
- **Empty state:** One calm Pine v4 card (`No incidents yet`) with the create form right inside, instead of repeating the explanation in two stacked panels. Zero unearned green checkmarks.
- **Populated list:** Incident folder cards move to the top so returning customers see their cases immediately; `New incident` folds into a 1-tap disclosure at the top. Each card shows an honest status chip (`Export ready`, `No saved clips yet`, or `Empty`), clip count, camera count, offline gap count (only when > 0, in ember with `!`), human date, and a 2-line note preview — no raw IDs, and long unbroken titles wrap cleanly at 320 px.

![Incidents index before and after on phone](png/index-before-after.png)

![Incidents index before and after on desktop](png/index-desktop.png)

### 2. Empty-Incident Honesty & Drive-Disconnected Export (`/incidents/:id`)
- **Empty incident (`0` clips):** Removes the misleading gold `Download case bundle (ZIP)` CTA above an empty list and replaces it with clear next-step guidance (`Add clips to build this record`), opening `Add a Ring clip` automatically when clips are available.
- **Drive disconnected:** Surfaces a clear warning (`Google Drive is not connected` with a link to `/ring/linked`), promotes `Download summary (PDF)` as the primary action, and notes honestly that the ZIP contains only the summary PDF until Google Drive is reconnected.

![Empty incident before and after](png/detail-empty.png)

![Drive-disconnected incident before and after](png/detail-drive-disconnected.png)

### 3. Multi-Camera Timeline, Real Thumbnails & Progressive Disclosure
- **Clock axis & accessible key:** Adds exact start/midpoint/end clock bounds (`1:48 PM · 1:57 PM · 2:06 PM`) and replaces the color-only legend with visual swatches + symbols + plain words (`✓ Saved`, `… Dashed = copying or waiting`, `+ Added by you`, `— Not saved`, `! Offline`). Clicking or focusing a segment jumps directly to its timeline row (`#entry-...`) with zero JavaScript.
- **Real thumbnails & clean rows:** Attached Ring clips show `/clips/:id/picture.jpg` with clean evergreen tile fallback on error (matching Clips); manual MP4s show a gold `MP4` tile with `Added by you`; offline gaps show the striped ember tile with `!`. Removed truncated inline `SHA-256 ...` clutter from main rows and moved full file fingerprints into a clean expandable `File fingerprints` disclosure (and the Case Summary PDF).
- **Plain-English selects & US English:** Replaced raw enum statuses (`(not_saved)`, `(waiting)`) in `Add a Ring clip` with `(Not saved)`, `(Copying)`, `(Saved)`, and fixed `neighbour` -> `neighbor`.
- **Real ZIP download state (`app.js`):** Sets `aria-busy`, updates real byte progress, and finishes with `Clear record downloaded (20.7 KB).` under strict CSP and `prefers-reduced-motion: reduce`.
- **Safe 2-step deletion:** Replaced the naked single-click red delete POST button with a two-step `<details data-delete-incident>` confirmation reassuring the owner that `Saved clips stay in your Google Drive.` (plus `and on your computer.` when `COMPANION_ENABLED=true`).

![Populated incident detail on 390px, 320px, and after real ZIP export](png/detail-populated-phone.png)

![Populated incident detail on 1280px desktop](png/detail-populated-desktop.png)

![Safe two-step delete confirmation before and after](png/detail-delete-open.png)

### 4. Real Rendered Case Summary PDF (`src/incidents/pdf.ts`)
- **Fixed long camera name collision:** Wraps unbroken 44-character camera names cleanly inside the lane label column and computes dynamic row height so labels never collide with adjacent lanes or section headings.
- **Readable timeline & honest facts:** Added start/mid/end time axis labels, hatched ember offline gaps (legible even in grayscale printing), dashed copying segments clamped strictly inside track bounds, and separated `copying` from `not saved` in the facts strip.
- **Clean 1-page fit & orphan-free pagination:** Tightened vertical rhythm and kept section headings coupled with their body so a realistic multi-camera case fits cleanly on **1 page** (instead of spilling a 2-line note onto an almost-blank Page 2), while larger 16-clip cases paginate gracefully across 2 pages.

![Real rendered Case Summary PDF before vs after](png/summary-pdf-before-after.png)

![Real rendered 16-clip Case Summary PDF multi-page pagination](png/summary-pdf-multipage.png)

## Still untested
- Real Ring accounts and real Google Drive OAuth / file downloads.
- Real iPhone (iOS Safari) and Android (Chrome) devices, and screen readers (VoiceOver / TalkBack).
- Printing the generated `summary.pdf` on physical black-and-white / color printers.
