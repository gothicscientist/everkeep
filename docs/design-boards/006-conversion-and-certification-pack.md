# Design Board 006: Ring Appstore Conversion Pack v2, Certification Kit & Production Motion CSS

- **Status:** All five frames show the Clean UI on `main` (`184c44c`). Frames 1, 3, 4 and 5 are ready for review. **Do not submit frame 2 yet:** its clip pictures are samples. The checks before submission are in section 6
- **Owner:** Product & Design Lead
- **Last Updated:** 2026-12-25
- **Builds on:** [Board 002](002-visual-design-board-pine-v4.md) (Pine v4 Aurora), [Board 003](003-app-states-identity-and-video.md) (Drive-only fallback & video storyboard), [Board 004](004-design-kit-emails-search-and-public-pages.md) (`tokens.css` & `components.css`), [Board 005](005-incidents-auth-settings-and-companion.md) (`templates.css`)

All visual assets below follow **Pine v4 Aurora**, **zero gamification**, **zero caveat walls**, and **Drive-only listing** (`DEC-005`). Every store screenshot is verified at **1024×1024 px** under **2 MB**.

---

## 1. Pubstoop Ring Appstore Conversion Benchmark

Reviewed live against `https://pubstoop.com/index.md` and `https://pubstoop.com/llms.txt` (110-app Ring Appstore catalog as of Dec 25, 2026; click and link figures reflect Ring's last published 30-day window as of Dec 1, 2026 — linked accounts are not confirmed paying subscribers):

*The last column is our design judgment, not measured data.*

| Direct Competitor | Price (/cam/mo) | 30d Clicks | 30d Linked | Link Rate | Positioning & Visual Weak Spot |
|---|---:|---:|---:|---:|---|
| **Footage Forever** | `$2.99` | 1,219 | 88 | **7.22%** | Small sample, but suggests `$2.99` can link about as well as `$1.99`. Leads with busy laptop/browser mockups and small copy that collapses at 160 px. |
| **Vault** | `$1.99` | 425 | 31 | **7.29%** | Cloud/NAS storage at `$1.99`; lower click volume; generic dark-tech presentation. Features were not compared. |
| **VideoArchiver** | `$2.99` | 183 | 4 | **2.19%** | Weak conversion: leads with a list of storage providers ("Drive, Dropbox, OneDrive, S3") instead of an unmistakable emotional promise. |
| **Save To Google Drive** | `$1.99` | — | — | — | Drive-only rival ("Automatically back up Ring camera events to your own Google Drive"). Metrics not reported; the public catalog entry is one line, so features were not compared. Never claim in public copy that it lacks something. |

### Rival pictures, looked at again

We opened the listing pictures and text of the closest rivals in Ring's public catalog on December 25, 2026. Prices are per camera per month. Rival pictures are not stored here.

| App | Price and trial | What its pictures do | What we did with it |
|---|---|---|---|
| **Footage Forever** | $2.99, 7 days | Two-line headlines with the second line in an accent color. Laptop screens too small to read. Also says "Your clips, yours to keep." | Took the two-line headline. "Plain MP4s" goes first, because that part is ours |
| **Vault** | $1.99, 7 days | Storage you own, files stay if you cancel, one report for a claim. Rows of logos | Kept one frame for one download. No logo rows |
| **Save To Google Drive** | $1.99, 7 days | "Your Ring videos. Your Google Drive." Small desktop screens | Google Drive is the only thing on our first card, and it is large |
| **VideoArchiver** | $2.99, 7 days | Dense pages, long captions, lists of providers | Left all of it out |
| **Video Wall** | $1.99, 30 days | Camera footage fills every picture, with one short headline | Footage leads our clip frame |
| **Cam Uptime Alerts** | Free | One enlarged card from the app, with a status chip | One enlarged card per frame |

The four closest paid rivals all offer a 7-day trial and we do not. The price is settled, so the listing has to earn the first payment without one.

**Key Takeaway (`docs/DESIGN_PLAYBOOK.md`):** On Ring, the Appstore listing *is* the paywall (customers pay before Everkeep opens). Ring browse cards display only the **54 px icon** + title + 1-sentence short description + price, and detail thumbnails render around **160–171 px wide**. Therefore:
1. **Icon separation** (deep evergreen + crisp white moon + aurora glow) beats generic blue clouds and flat gray camera icons on both light and dark store surfaces.
2. **Short headlines at 132 px+ in 1024² files** can still be read at 160 px. Supporting text needs about 48 px or more.
3. **Zero `"Ring"` in store descriptions** (Program Requirements §3). Our headlines also avoid `"Ring"` to lower review risk. No test with users has been run yet.

---

## 2. Appstore Listing Set (Google Drive Only)

![The five listing frames in store order, each with its review status](pine-v4-cert-pack/png/listing-sheet.png)

One set, in store order. Every frame is a headline and one enlarged piece of the real app (`DEC-011`). Frame 1 is the main image; frames 2 to 5 are additional images 1 to 4. **The set is not submittable until frame 2 is retaken.**

| Frame | File (`1024×1024`, `< 2 MB`) | Headline | Picture | Status |
|---|---|---|---|---|
| **1 (main image)** | [`1-plain-mp4.png`](pine-v4-cert-pack/png/1-plain-mp4.png) | `Plain MP4s. Yours to keep.` | The Google Drive row in Settings | Ready for review |
| **2** | [`2-saves-itself.png`](pine-v4-cert-pack/png/2-saves-itself.png) | `New clips save themselves.` | Two rows of the Clips page, marked SAMPLE | **Do not submit yet.** Needs watermarked pictures from our own test cameras |
| **3** | [`3-past-180-days.png`](pine-v4-cert-pack/png/3-past-180-days.png) | `Keep clips past 180 days.` | The status card on the Clips page. 153 is sample data. No clip ages | Ready for review |
| **4** | [`4-whole-case.png`](pine-v4-cert-pack/png/4-whole-case.png) | `One incident. One download.` | The clip count, the offline gap and the download button on the incident page | Ready for review |
| **5** | [`5-price.png`](pine-v4-cert-pack/png/5-price.png) | `$2.99` | `per camera, per month`, and the cancel line in Settings | Ready for review. Still to check: the price Ring approved, and "Ring My Apps" in a picture |

**Why this order:** lead with what the customer owns, show that it works alone, then the 180-day reason, the case download, and the price. This is our judgment, not a tested result.

### Before and after

![The five frames before and after, at 160 and 320 pixels, with the unchanged icon and text](pine-v4-cert-pack/png/before-after.png)

"Before" is the set on `main` at `f1ef0ea`.

| Part | Before | Now |
|---|---|---|
| **All frames** | The old app, or things we drew. Up to four parts in one picture | The Clean UI. One headline, one card. The second line of the headline has its own color |
| **Frame 1** | A drawn list of files | The real Google Drive row |
| **Frame 2** | The old status card and one clip | Two clips from the new Clips page |
| **Frame 3** | A drawn line at 180 days | The real status card |
| **Frame 4** | The old button and a small timeline | Two chips and **Download ZIP** |
| **Frame 5** | Lines we wrote under the price | The real cancel line from Settings |
| **Icon, title, short description** | Nothing. The pine and moon stay clear at 54 px on light and dark | No change |

These are our own judgments. Nobody outside the team has been asked, and the pictures have not been seen in the live store.

**Where the pictures come from:** [`capture-app.mjs`](pine-v4-cert-pack/capture-app.mjs) runs the real app code, sends it Ring-shaped events and photographs the pages. Ring and Google are stand-ins, so the household, the cameras and the 153 clips are sample data. [`source.json`](pine-v4-cert-pack/captures/source.json) records the app commit, `184c44c`. **Take them again when the Clips, incident or Settings page changes.**

**Ring's watermark:** real clip pictures carry it, and our sample photos do not. So each sample is marked SAMPLE, and `check.mjs` fails if the sheet calls frame 2 ready while it uses them. To finish frame 2, put 320 × 180 stills from our own test cameras in a folder (file names start with `front`, `drive` or `garage`), leave Ring's watermark in place, and run `node capture-app.mjs <app checkout> --pictures <folder>`, then build, render and check. One run takes all the captures, in about 20 seconds.

**After launch:** Ring shows one listing to everyone, so we cannot split visitors. To try another order, change the listing once and compare link rates before and after. Season and store placement also change the numbers, so treat the result as a hint.

### PC and NAS Swap Frames: Not Part of the Set (`DEC-005`)

![The two PC and NAS swap frames, both marked do not submit](pine-v4-cert-pack/png/swap-sheet.png)

- [`swap-1-pc-nas-plain-mp4.png`](pine-v4-cert-pack/png/swap-1-pc-nas-plain-mp4.png) would replace frame 1.
- [`swap-2-pc-nas-saves.png`](pine-v4-cert-pack/png/swap-2-pc-nas-saves.png) would replace frame 2. Both stay out while the listing is Google Drive only.

---

## 3. Store Grid Illustration (54 px · 160 px · 320 px)

![Illustration of the icon and frames at 54, 160 and 320 pixels next to made-up example apps](pine-v4-cert-pack/png/store-grid-illustration.png)

This is an illustration we drew, not a store capture and not proof that customers prefer it. The neighbors are made up.

- **54 px browse cards:** only the icon and text show here, on light and dark.
- **160 px thumbnails:** the headlines, "Google Drive", "153" and the download button can be read. The cancel line in frame 5 cannot, so each headline has to work alone.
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
- `capture-app.mjs`, `build.mjs` and `render.mjs` ran without cut-off warnings, and so did `before-after.mjs`. The PNGs were looked at by eye and copied to `C:\Users\Bharat\OpenBot\Shared\design-boards\pine-v4-cert-pack\`.
- `check.mjs` passes: size of all 7 store PNGs, no PC or NAS wording in the five listing frames, no "Ring" in a headline, one real capture and no other drawn words in each frame, "Plain MP4s. Yours to keep." in front, the app commit named in both documents, no clip ages, old counts or code strings, Ring's character limits and naming rule for the portal text, printed character counts, and the reduced-motion and strict-CSP checks for `motion-app.css`. It cannot read words inside the captures, so those were checked by eye.
- `npm run check` passes (lint, types, build and the full test suite) and `npm audit` reports 0 vulnerabilities.

**Still unchecked before public launch:**
- Frame 5: `$2.99` against the billing plan Ring approves, and Ring's view on "Ring My Apps" inside a picture. We found no rule that names this case.
- Frame 2 with pictures from our own test cameras, Ring's watermark included, and taken again if the Clips page changes.
- The new headlines with real people, and all five frames in the live store.
- All five frames against the deployed app (see the checklist in `docs/CERTIFICATION_SUBMISSION_PACK.md`, section 5).
- Real iPhone / Android Ring Appstore live preview once Ring Developer Portal record is created.
- Filling bracketed legal/domain placeholders (`[Company legal name]`, `[Postal address]`, `[domain]`, `[Effective date]`) once Founder completes setup (`docs/CONNECTORS_AND_INFRA.md`).
- Recording the final 30s and 48s videos on a real US Ring doorbell and submitting the 48s cut to `rbks-pr-team@amazon.com` by **Feb 10, 2027**.
