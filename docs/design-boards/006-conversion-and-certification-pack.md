# Design Board 006: Ring Appstore Conversion Pack v2, Certification Kit & Production Motion CSS

- **Status:** Frames 1, 3, 4 and 5 are ready for review. **Do not submit frame 2 yet:** its clip pictures are samples. The checks before submission are in section 6
- **Owner:** Product & Design Lead
- **Last Updated:** 2026-12-25
- **Builds on:** [Board 002](002-visual-design-board-pine-v4.md) (Pine v4 Aurora), [Board 003](003-app-states-identity-and-video.md) (Drive-only fallback & video storyboard), [Board 004](004-design-kit-emails-search-and-public-pages.md) (`tokens.css` & `components.css`), [Board 005](005-incidents-auth-settings-and-companion.md) (`templates.css`)

All visual assets below follow **Pine v4 Aurora**, **zero gamification**, **zero caveat walls**, and **Drive-only default** (`DEC-005`) until Ring Developer Support approves the PC/NAS companion in writing. Every store screenshot is verified at **1024×1024 px** under **2 MB**.

---

## 1. Pubstoop Ring Appstore Conversion Benchmark

Reviewed live against `https://pubstoop.com/index.md` and `https://pubstoop.com/llms.txt` (110-app Ring Appstore catalog as of Dec 25, 2026; click and link figures reflect Ring's last published 30-day window as of Dec 1, 2026 — linked accounts are not confirmed paying subscribers):

*The last column is our design judgment, not measured data.*

| Direct Competitor | Price (/cam/mo) | 30d Clicks | 30d Linked | Link Rate | Positioning & Visual Weak Spot |
|---|---:|---:|---:|---:|---|
| **Footage Forever** | `$2.99` | 1,219 | 88 | **7.22%** | Small sample, but suggests `$2.99` can link about as well as `$1.99`. Leads with busy laptop/browser mockups and small copy that collapses at 160 px. |
| **Vault** | `$1.99` | 425 | 31 | **7.29%** | Cloud/NAS storage at `$1.99`; lower click volume; generic dark-tech presentation without incident clear-record differentiation. |
| **VideoArchiver** | `$2.99` | 183 | 4 | **2.19%** | Weak conversion: leads with a list of storage providers ("Drive, Dropbox, OneDrive, S3") instead of an unmistakable emotional promise. |
| **Save To Google Drive** | `$1.99` | — | — | — | Drive-only rival ("Automatically back up Ring camera events to your own Google Drive"). Metrics not reported; reinforces why our `$2.99` listing highlights incident ZIP + PDF clear records and offline-gap visibility alongside plain Google Drive MP4s. |

**Key Takeaway (`docs/DESIGN_PLAYBOOK.md`):** On Ring, the Appstore listing *is* the paywall (customers pay before Everkeep opens). Ring browse cards display only the **54 px icon** + title + 1-sentence short description + price, and detail thumbnails render around **160–171 px wide**. Therefore:
1. **Icon separation** (deep evergreen + crisp white moon + aurora glow) beats generic blue clouds and flat gray camera icons on both light and dark store surfaces.
2. **Short headlines at 132 px+ in 1024² files** can still be read at 160 px. Supporting text needs about 48 px or more.
3. **Zero `"Ring"` in store descriptions** (Program Requirements §3). Our headlines also avoid `"Ring"` to lower review risk. No test with users has been run yet.

---

## 2. Appstore Listing Set (Google Drive Only)

![The five listing frames in store order, each with its review status](pine-v4-cert-pack/png/listing-sheet.png)

One set, in store order. Frame 1 is the main image; frames 2 to 5 are additional images 1 to 4. **The set is not submittable until frame 2 is retaken.**

| Frame | File (`1024×1024`, `< 2 MB`) | Headline | Picture | Status |
|---|---|---|---|---|
| **1 (main image)** | [`1-plain-mp4.png`](pine-v4-cert-pack/png/1-plain-mp4.png) | `Plain MP4s. Yours to keep.` | Drawn list of two files. The names are the ones the app wrote in the capture run | Ready for review. Still to check: file names in a real Drive save |
| **2** | [`2-saves-itself.png`](pine-v4-cert-pack/png/2-saves-itself.png) | `New clips save themselves.` | Two parts of the real Clips page: the status card and one saved clip, marked SAMPLE | **Do not submit yet.** Needs watermarked pictures from our own test cameras |
| **3** | [`3-past-180-days.png`](pine-v4-cert-pack/png/3-past-180-days.png) | `Keep clips past 180 days.` | Drawn line at 180 days. No ages, no counts | Ready for review |
| **4** | [`4-whole-case.png`](pine-v4-cert-pack/png/4-whole-case.png) | `One incident. One download.` | Two parts of the real incident page: the download button and the camera timeline | Ready for review |
| **5** | [`5-price.png`](pine-v4-cert-pack/png/5-price.png) | `$2.99` | Price, `Cancel any time. Keep your files.` | Ready for review. Still to check: the price Ring approved |

**Why this order:** lead with what the customer owns, show that it works alone, then the 180-day reason, the case download, and the price. This is our judgment, not a tested result.

### Before and after

![The five frames before and after, at 160 and 320 pixels, with the unchanged icon and text](pine-v4-cert-pack/png/before-after.png)

| Part | What read weakly at 160 px | Now |
|---|---|---|
| **Frame 1** | Three rows of small file names | Two larger rows, and "In your Google Drive" in place of a folder path |
| **Frame 2** | "Saves itself." did not say what. Two whole screens, too small to read | The headline names the clips. The status card and one clip, enlarged |
| **Frame 3** | "Keep past 180 days." did not say what | "Keep clips past 180 days." |
| **Frame 4** | "Whole case" is our word, not a customer's. Two small screens and a card we drew | "One incident. One download." The real button and timeline, enlarged. Our drawn card is gone |
| **Frame 5** | Small lines under the price | Larger lines, same words |
| **Icon, title, short description** | Nothing. The pine and moon stay clear at 54 px on light and dark | No change |

These are our own judgments. Nobody outside the team has been asked, and the pictures have not been seen in the live store.

**Where frames 2 and 4 come from:** [`capture-app.mjs`](pine-v4-cert-pack/capture-app.mjs) runs the real app code, sends it Ring-shaped events and photographs the pages. Ring and Google are stand-ins, so the household, the cameras and the 153 clips are sample data. [`source.json`](pine-v4-cert-pack/captures/source.json) lists the app commit: both show `main` at `0ebf219` (including the 44 px touch-target pass #70, Clips scroll stability #63, incident offline wording/timeline updates #62/#66, and first-visit tour #55). **Retake frame 2 if the Clips page changes, and frame 4 if the incident page changes.**

**Ring's watermark:** real clip pictures carry it, and our sample photos do not. So each sample is marked SAMPLE, and `check.mjs` fails if the sheet calls frame 2 ready while it uses them. To finish frame 2, put 320 × 180 stills from our own test cameras in a folder (file names start with `front`, `drive` or `garage`), leave Ring's watermark in place, and run `node capture-app.mjs clips <app checkout> --pictures <folder>`, then build, render and check. For frame 4, run `node capture-app.mjs incident <app checkout>`.

**After launch:** Ring shows one listing to everyone, so we cannot split visitors. To try another order, change the listing once and compare link rates before and after. Season and store placement also change the numbers, so treat the result as a hint.

### PC and NAS Swap Frames: Do Not Submit (`DEC-005`)

![The two PC and NAS swap frames, both marked do not submit](pine-v4-cert-pack/png/swap-sheet.png)

- [`swap-1-pc-nas-plain-mp4.png`](pine-v4-cert-pack/png/swap-1-pc-nas-plain-mp4.png) replaces frame 1, only after Ring approves the PC and NAS program in writing.
- [`swap-2-pc-nas-saves.png`](pine-v4-cert-pack/png/swap-2-pc-nas-saves.png) replaces frame 2 on the same condition.

---

## 3. Store Grid Illustration (54 px · 160 px · 320 px)

![Illustration of the icon and frames at 54, 160 and 320 pixels next to made-up example apps](pine-v4-cert-pack/png/store-grid-illustration.png)

This is an illustration we drew, not a store capture and not proof that customers prefer it. The neighbors are made up.

- **54 px browse cards:** only the icon and text show here, on light and dark.
- **160 px thumbnails:** the headlines, the file names and the download button can be read. The smallest words in the app captures cannot, so each headline has to work alone.
- **320 px details:** the headlines and the larger supporting lines can be read.

---

## 4. Production Micro-Interaction CSS Pack (`motion-app.css`)

![Production motion-app.css micro-interaction states](pine-v4-cert-pack/png/motion-app-states.png)

Standalone strict-CSP stylesheet, built on the design kit class names, at [`docs/design-boards/pine-v4-cert-pack/motion-app.css`](pine-v4-cert-pack/motion-app.css), to load after `tokens.css` + `components.css` (and `templates.css`).

> **Not a drop-in for the live app yet.** The app has its own `assets/ui/motion.css` and uses other names (`.lane-seg`, `.m-case[data-state]`), and its clips page has no bulk selection. Core Engineer needs to map the hooks or skip them.


| Hook | Triggered ONLY When | Behavior | Reduced Motion (`reduce`) |
|---|---|---|---|
| `.hero.is-live` | Server confirms active saving | 5s calm aurora breath + 2.5s status-dot ping | Static calm glow, 0 animations |
| `.clip.is-just-saved` | Server confirms clip closed & saved | One-shot emerald aurora pulse + card settle + checkmark stroke draw | Instant settled state + emerald border, 0 motion |
| `.results:has(.pick input:checked) .bulk` | Real user checkbox selection | Zero-JS CSS counter + smooth bottom entrance | Instant appear (`display: flex`), 0 motion |
| `.timeline .seg:hover` / `:focus-visible` | Pointer hover or keyboard focus | Crisp 2px lift + aurora/gold focus ring (gaps stay grounded) | Focus ring/color only, `0 px` movement |
| `.export-ready[data-export-state="ready"]` | Final ZIP byte and file check confirmed | One-shot emerald confirmation pulse; hidden while `preparing` | Instant visible confirmation, 0 motion |

---

## 5. Certification Submission Pack & Founder Video Production Guide

- **Ring Developer Portal & Certification Submission Kit:** [`docs/CERTIFICATION_SUBMISSION_PACK.md`](../CERTIFICATION_SUBMISSION_PACK.md) — ready-to-paste copy for all 4 App Information tabs (char-count & §3 verified), Staging/Production URLs map aligned to `src/routes/`, complete **5-Tab Privacy & Legal Questionnaire** mapped accurately to `src/`, and all 3 **Reviewer Notes** fields + end-to-end test script.
- **Founder 30s Listing Cut & 48s PR Video Production Guide:** [`docs/VIDEO_PRODUCTION_GUIDE.md`](../VIDEO_PRODUCTION_GUIDE.md) — single 15-minute filming plan before **Feb 10, 2027**, Ring badge & Ring-approved device imagery checklist, exact `ffmpeg` 720p ≤ 5 MB encoding commands, and second-by-second shot lists + voiceover scripts (Drive-only default + PC/NAS swaps).

---

## 6. Verification & Remaining Pre-Launch Checks

**Product gaps listed here before are fixed on `main` (`0ebf219`):** links to email sign-in and email settings, the old Alerts page, Drive disconnect, privacy and terms links, the plain wording for the summary PDF, its almost empty last page, and all six certification build gaps tracked in `docs/CERTIFICATION_SUBMISSION_PACK.md` section 6 (plus the 44 px touch-target sweep in #70).

**Still open:** no emails go out until Amazon SES and a postal address are set up. Real SES has not been tested.

**Verified locally:**
- `capture-app.mjs`, `build.mjs` and `render.mjs` ran without cut-off warnings. `before-after.mjs` ran the same way. All 12 PNGs were looked at by eye and copied to `C:\Users\Bharat\OpenBot\Shared\design-boards\pine-v4-cert-pack\`.
- `check.mjs` passes: size of all 7 store PNGs, no PC or NAS wording in the five listing frames, no "Ring" in a headline, the app commits named in both documents, no clip ages, old counts or code strings, Ring's character limits and naming rule for the portal text, printed character counts, and the reduced-motion and strict-CSP checks for `motion-app.css`. It cannot read words inside the captures, so those were checked by eye.
- `npm run check` passes (lint, types, build and the full test suite) and `npm audit` reports 0 vulnerabilities.

**Still unchecked before public launch:**
- Frame 1: the file names against a real Drive save made by the deployed app.
- Frame 5: `$2.99` against the billing plan Ring approves.
- Frame 2 with pictures from our own test cameras, Ring's watermark included, and taken again if the Clips page changes.
- The new headlines with real people, and all five frames in the live store.
- Frames 2 and 4 against the deployed app (see the checklist in `docs/CERTIFICATION_SUBMISSION_PACK.md`, section 5).
- Real iPhone / Android Ring Appstore live preview once Ring Developer Portal record is created.
- Filling bracketed legal/domain placeholders (`[Company legal name]`, `[Postal address]`, `[domain]`, `[Effective date]`) once Founder completes setup (`docs/CONNECTORS_AND_INFRA.md`).
- Recording the final 30s and 48s videos on a real US Ring doorbell and submitting the 48s cut to `rbks-pr-team@amazon.com` by **Feb 10, 2027**.
