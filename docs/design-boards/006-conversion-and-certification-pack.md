# Design Board 006: Ring Appstore Conversion Pack v2, Certification Kit & Production Motion CSS

- **Status:** Ready for Codex Evaluator audit & Core Engineer drop-in
- **Owner:** Product & Design Lead
- **Last Updated:** 2026-12-25
- **Builds on:** [Board 002](002-visual-design-board-pine-v4.md) (Pine v4 Aurora), [Board 003](003-app-states-identity-and-video.md) (Drive-only fallback & video storyboard), [Board 004](004-design-kit-emails-search-and-public-pages.md) (`tokens.css` & `components.css`), [Board 005](005-incidents-auth-settings-and-companion.md) (`templates.css`)

All visual assets below follow **Pine v4 Aurora**, **zero gamification**, **zero caveat walls**, and **Drive-only default** (`DEC-005`) until Ring Developer Support approves the PC/NAS companion in writing. Every store screenshot is verified at **1024×1024 px** under **2 MB**.

---

## 1. Pubstoop Ring Appstore Conversion Benchmark

Reviewed live against `https://pubstoop.com/index.md` and `https://pubstoop.com/llms.txt` (106-app Ring Appstore catalog; click and link figures reflect Ring's last published 30-day window as of Dec 1, 2026 — linked accounts are not confirmed paying subscribers):

*The last column is our design judgement, not measured data.*

| Direct Competitor | Price (/cam/mo) | 30d Clicks | 30d Linked | Link Rate | Positioning & Visual Weak Spot |
|---|---:|---:|---:|---:|---|
| **Footage Forever** | `$2.99` | 1,219 | 88 | **7.22%** | Small sample, but suggests `$2.99` can link about as well as `$1.99`. Leads with busy laptop/browser mockups and small copy that collapses at 160 px. |
| **Vault** | `$1.99` | 425 | 31 | **7.29%** | Cloud/NAS storage at `$1.99`; lower click volume; generic dark-tech presentation without incident clear-record differentiation. |
| **VideoArchiver** | `$2.99` | 183 | 4 | **2.19%** | Weak conversion: leads with a list of storage providers ("Drive, Dropbox, OneDrive, S3") instead of an unmistakable emotional promise. |
| **Save To Google Drive** | `$1.99` | — | — | — | Drive-only rival. Metrics not reported; its features were not compared. |

**Key Takeaway (`docs/DESIGN_PLAYBOOK.md`):** On Ring, the Appstore listing *is* the paywall (customers pay before Everkeep opens). Ring browse cards display only the **54 px icon** + title + 1-sentence short description + price, and detail thumbnails render around **160–171 px wide**. Therefore:
1. **Icon separation** (deep evergreen + crisp white moon + aurora glow) beats generic blue clouds and flat grey camera icons on both light and dark store surfaces.
2. **2–4 word headlines at 132 px+ in 1024² files** remain readable at 160 px where competitor laptop mockups and bullet walls turn illegible.
3. **Zero `"Ring"` in store descriptions** (Program Requirements §3) — and our v2 screenshot headlines also avoid `"Ring"` (`"Keep past 180 days."`, `"180-day limit"`) to lower review risk. No user or A/B test has been run yet.

---

## 2. Listing Conversion Pack v2 (Two A/B-Testable 5-Frame Packs + Gated PC/NAS Swaps)

### Variant A — Ownership / 180-Day Loss-Aversion Lead *(Recommended Launch Default, Drive-Only)*

![Variant A 5-frame strip: 180-day loss-aversion lead](pine-v4-cert-pack/png/variant-a-sheet.png)

| Frame | File (`1024×1024`, `< 2 MB`) | Conversion Job |
|---|---|---|
| **1** | [`variant-a-1-outlives-180.png`](pine-v4-cert-pack/png/variant-a-1-outlives-180.png) | Immediate loss-aversion hook: `"Keep past 180 days."` (30-day clip before limit vs 245-day clip still yours) |
| **2** | [`variant-a-2-saves-drive.png`](pine-v4-cert-pack/png/variant-a-2-saves-drive.png) | Automatic: `"Saves itself."` into your own Google Drive (Drive-only default) |
| **3** | [`variant-a-3-plain-mp4.png`](pine-v4-cert-pack/png/variant-a-3-plain-mp4.png) | Zero lock-in proof: `"Plain MP4s. Yours to keep."` showing sample file names in the app's own folder layout (`Camera / date / HH-MM-SS Motion.mp4`) |
| **4** | [`variant-a-4-whole-case.png`](pine-v4-cert-pack/png/variant-a-4-whole-case.png) | High-value differentiation: `"One tap. Whole case."` with offline gap + SHA-256 `"Clear record"` PDF + golden CTA |
| **5** | [`variant-a-5-price.png`](pine-v4-cert-pack/png/variant-a-5-price.png) | Unmistakable `$2.99` per camera, per month anchor + `"Cancel any time. Keep your files."` (zero caveat wall) |

### Variant B — Plain MP4 + Incident Clear-Record Lead *(Post-Launch A/B Test Pack, Drive-Only)*

![Variant B 5-frame strip: Plain MP4 + Clear-Record lead](pine-v4-cert-pack/png/variant-b-sheet.png)

Tests leading with file ownership (`"Plain MP4s. Yours to keep."`) and moving `"One tap. Whole case."` up to Frame 2 to differentiate immediately against `Save To Google Drive` and `Footage Forever` before reinforcing `3,026 clips past 180 days` on Frame 3.

### Gated PC/NAS Swap Frames *(Enable ONLY After Ring Q#1 Written Confirmation, `DEC-005`)*

![PC and NAS swap frames gated behind Ring Q#1 approval](pine-v4-cert-pack/png/swap-pc-nas-sheet.png)

- [`swap-pc-nas-saves.png`](pine-v4-cert-pack/png/swap-pc-nas-saves.png) — Drops into Frame 2 (Variant A) or Frame 4 (Variant B) once Ring approves the companion app in writing.
- [`swap-pc-nas-plain-mp4.png`](pine-v4-cert-pack/png/swap-pc-nas-plain-mp4.png) — Drops into Frame 3 (Variant A) showing local `D:\Everkeep\` MP4s + Google Drive.

---

## 3. Store Grid Legibility Proof (54 px · 160 px · 320 px)

![Store grid legibility proof at 54px, 160px, and 320px next to anonymized competitor silhouettes](pine-v4-cert-pack/png/store-grid-legibility.png)

- **54 px Browse Cards (Light & Dark):** Pine v4 Aurora pops immediately beside generic blue cloud, flat grey camera, and multi-icon grid silhouettes.
- **160 px Mobile Store Grid:** Every Everkeep headline (`"Keep past 180 days."`, `"Plain MP4s. Yours to keep."`, `"Saves itself."`, `"One tap. Whole case."`, `"$2.99"`) stays crisp and scannable at real mobile grid scale while laptop mockups, bullet walls, and logo grids collapse into grey noise.
- **320 px App Details Strip:** Continuous pine forest ridge binds all five frames into a single cohesive story.

---

## 4. Production Micro-Interaction CSS Pack (`motion-app.css`)

![Production motion-app.css micro-interaction states](pine-v4-cert-pack/png/motion-app-states.png)

Standalone strict-CSP stylesheet, built on the design kit class names, at [`docs/design-boards/pine-v4-cert-pack/motion-app.css`](pine-v4-cert-pack/motion-app.css), to load after `tokens.css` + `components.css` (and `templates.css`).

> **Not a drop-in for the live app yet.** PR #24 ships its own `assets/ui/motion.css` and uses other names (`.lane-seg`, `.m-case[data-state]`), and its clips page has no bulk selection. Core Engineer needs to map the hooks or skip them.


| Hook | Triggered ONLY When | Behavior | Reduced Motion (`reduce`) |
|---|---|---|---|
| `.hero.is-live` | Server confirms active saving | 5s calm aurora breath + 2.5s status-dot ping | Static calm glow, 0 animations |
| `.clip.is-just-saved` | Server confirms clip closed & saved | One-shot emerald aurora pulse + card settle + checkmark stroke draw | Instant settled state + emerald border, 0 motion |
| `.results:has(.pick input:checked) .bulk` | Real user checkbox selection | Zero-JS CSS counter + smooth bottom entrance | Instant appear (`display: flex`), 0 motion |
| `.timeline .seg:hover` / `:focus-visible` | Pointer hover or keyboard focus | Crisp 2px lift + aurora/gold focus ring (gaps stay grounded) | Focus ring/color only, `0 px` movement |
| `.export-ready[data-export-state="ready"]` | Final ZIP byte & SHA-256 confirmed | One-shot emerald confirmation pulse; hidden while `preparing` | Instant visible confirmation, 0 motion |

---

## 5. Certification Submission Pack & Founder Video Production Guide

- **Ring Developer Portal & Certification Submission Kit:** [`docs/CERTIFICATION_SUBMISSION_PACK.md`](../CERTIFICATION_SUBMISSION_PACK.md) — ready-to-paste copy for all 4 App Information tabs (char-count & §3 verified), Staging/Production URLs map aligned to `src/routes/`, complete **5-Tab Privacy & Legal Questionnaire** mapped accurately to `src/`, and all 3 **Reviewer Notes** fields + end-to-end test script.
- **Founder 30s Listing Cut & 48s PR Video Production Guide:** [`docs/VIDEO_PRODUCTION_GUIDE.md`](../VIDEO_PRODUCTION_GUIDE.md) — single 15-minute filming plan before **Feb 10, 2027**, Ring badge & Ring-approved device imagery checklist, exact `ffmpeg` 720p ≤ 5 MB encoding commands, and second-by-second shot lists + voiceover scripts (Drive-only default + PC/NAS swaps).

---

## 6. Verification & Remaining Pre-Launch Checks

**Product gaps found while checking against the code (`main` + PR #24):**
- Frames show a thumbnail grid; the live clips page is a text list.
- The app and PDF copy say "1-page summary", but a large case runs to more pages.
- The app has no email sign-in, no Drive disconnect button and no links to the privacy or terms pages.
- Sample numbers and dates in the frames (11,418 clips, 245 days old) are illustrative. No real account can have 180-day-old clips at launch.


**Verified locally:**
- `node docs/design-boards/pine-v4-cert-pack/build.mjs && node docs/design-boards/pine-v4-cert-pack/render.mjs` — all 17 PNGs rendered, contact sheets reviewed by eye, and copied to `C:\Users\Bharat\OpenBot\Shared\design-boards\pine-v4-cert-pack\`.
- `node docs/design-boards/pine-v4-cert-pack/check.mjs` — verified exact `1024×1024` dimensions and `< 2 MB` size on all 12 store frames, zero PC/NAS leakage in Drive-only Variant A & B frames, Program Requirements §3 & exact character limits on all portal paste blocks in `CERTIFICATION_SUBMISSION_PACK.md`, zero banned claims, strict CSP compliance, and headless Chrome verification of `motion-app.css` (**0 animations, 0 transitions, 0 px movement** under `prefers-reduced-motion: reduce`; **zero timer/premature success** under normal motion).
- `npm run check` (lint, typecheck, 140 tests, build) passes and `npm audit` reports 0 vulnerabilities.

**Still unchecked before public launch:**
- Real iPhone / Android Ring Appstore live preview once Ring Developer Portal record is created.
- Filling bracketed legal/domain placeholders (`[Company legal name]`, `[Postal address]`, `[domain]`, `[Effective date]`) once Founder completes setup (`docs/CONNECTORS_AND_INFRA.md`).
- Recording the final 30s and 48s videos on a real US Ring doorbell and submitting the 48s cut to `rbks-pr-team@amazon.com` by **Feb 10, 2027**.
