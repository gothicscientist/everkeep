# Design Board 005: Production Drop-In Templates for Incidents, Sign-In, Settings & Companion Tray App

- **Status:** Ready for Codex verification & Core Engineer drop-in (`PR #22`)
- **Owner:** Product & Design Lead
- **Last Updated:** 2026-12-25
- **Builds on:** [Board 002](002-visual-design-board-pine-v4.md) (Pine v4 Aurora), [Board 003](003-app-states-identity-and-video.md) (states, coverage, PDF), [Board 004](004-design-kit-emails-search-and-public-pages.md) (production `tokens.css` & `components.css`)

Every screen in this board is **live strict-CSP HTML + CSS** (`default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'`) with zero inline styles, zero scripts required, zero gamification, and zero caveat walls. Default web screens are **Google Drive only** (`DEC-005`) until Ring approves the PC/NAS companion in writing; PC/NAS views are clearly scoped behind `COMPANION_ENABLED=true`. Clips, counts, hashes, and `alex@example.com` are sample data.

Core Engineer drops [`templates.css`](pine-v4-templates/templates.css) alongside `tokens.css` and `components.css` and uses the exact HTML structures from [`incidents.mjs`](pine-v4-templates/incidents.mjs), [`auth.mjs`](pine-v4-templates/auth.mjs), [`settings.mjs`](pine-v4-templates/settings.mjs), and [`companion.mjs`](pine-v4-templates/companion.mjs).

---

## 1. Incidents, Multi-Camera Timeline & Case Export (`incidents.mjs`)

![Incident folder index on desktop](pine-v4-templates/png/incidents-index-desktop.png)

![Multi-camera synchronized timeline, inline clip notes, manual MP4 drop-in, and case export](pine-v4-templates/png/incidents-timeline-desktop.png)

![Create, rename, delete incident dialogs and Case ZIP preparing vs ready states](pine-v4-templates/png/incidents-export-states.png)

![Incidents index, multi-camera timeline, and export ready on 390px phone](pine-v4-templates/png/incidents-phone.png)

- **Incident folder index:** 3-thumbnail preview strips (including inline striped offline-gap indicators), `"Export ready"` chip, and clean `New incident`, `Rename`, and `Delete` flows. Deleting an incident folder removes only the grouping and notes; saved MP4s stay untouched in Google Drive.
- **Synchronized multi-camera timeline:** aligns all cameras on one clock rail (`EST`). Saved Ring clips appear in evergreen, offline gaps appear inline in striped ember (`Offline 15 min`), and owner-uploaded MP4s always carry both a gold lane badge and explicit `"Added by you"` text provenance (never color alone).
- **Manual MP4 drop-in + inline notes:** drag/drop or file-picker (`accept="video/mp4"`) uploads directly into the customer's Google Drive and tags the clip `"Added by you"`. Inline clip notes feed directly into the 1-page PDF summary.
- **One-tap Case ZIP + 1-page SHA-256 PDF export:** shows real byte progress (`Preparing`) before revealing the confirmed `Clear record ready` state with ZIP SHA-256 hash and file size. Never claims `"court-ready"`.

---

## 2. Returning-Customer Sign-In, Session Expiry & Ring Relink (`auth.mjs`)

![Returning-customer sign-in, check-email code, session expired, and post-relink confirmation](pine-v4-templates/png/auth-flows-desktop.png)

![Auth and relink flows on 390px phone](pine-v4-templates/png/auth-flows-phone.png)

- **Returning-customer sign-in (`/auth/email` -> `/auth/verify`):** Ring one-way linking handles first link; returning users on a new browser or phone enter their Ring email to receive a one-time sign-in link and 6-digit code (10-minute expiry, resend cooldown, zero passwords).
- **Expired session:** turns the aurora off cleanly, reassures the owner that background backups keep running, and offers both email sign-in and a one-tap `"Open from Ring app"` fallback.
- **Post-relink confirmation banner:** greets reconnected accounts right above the live Clips hero (`Ring reconnected · 4 cameras linked · Saving new clips to Google Drive again`), with a direct `View cameras` button.

---

## 3. Live Settings, Plan/Billing, Storage & Account Deletion (`settings.mjs`)

![Live Settings desktop — Drive-only default (DEC-005)](pine-v4-templates/png/settings-desktop.png)

![Live Settings, Plan & billing, Delete account warning, and Account deleted on 390px phone](pine-v4-templates/png/settings-phone.png)

- **Drive-only default (`DEC-005`):** shows Google Drive (`drive.file`), cameras (`In plan`, `Offline`, `Encrypted` with explicit note that skipping an encrypted camera does not stop Ring billing), coverage banner (`$2.99 each per month`), plan box (`Automatic backup`, `Paid through May 1`, Ring `My Apps` link), granular email alert switches, and the two-step Delete Account flow.
- **Explicit billing separation on deletion:** both the confirmation screen and the post-deletion screen repeat `"Deleting your Everkeep account does not cancel billing. Cancel in Ring My Apps."` and confirm that clips already saved in Google Drive remain untouched.
- **Progressive `COMPANION_ENABLED=true` toggle:** when Ring confirms the PC/NAS saver in writing, Settings reveals paired computers and the `POST /api/companion/approve` 8-character code input (`XXXX-XXXX`):

![Settings desktop with COMPANION_ENABLED=true toggle](pine-v4-templates/png/settings-companion-desktop.png)

---

## 4. PC/NAS Companion Desktop Tray App (360px, Behind `COMPANION_ENABLED`)

![Companion tray popover states: Active saving, Pairing code, Paused, and Disk full / Offline errors](pine-v4-templates/png/companion-tray-states.png)

**Feature-flagged off by default (`DEC-005`) pending Ring Q#1 written confirmation.** Designed as a compact 360px macOS menu-bar / Windows system-tray popover:

- **Pairing flow aligned to `src/routes/companion.ts`:** the real backend (`POST /api/companion/pair/start`) issues an **8-character code formatted `XXXX-XXXX`** (alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, 10-minute expiry) displayed by the tray app and approved inside the customer's signed-in Everkeep web Settings (`POST /api/companion/approve`), so an untrusted PC can never pair itself to a customer's account.
- **Active saving:** Pine Aurora glow ON only while saving is active, destination folder path (`D:\Everkeep`) with `"Open folder"`, free-space bar (`642 GB free of 1 TB`), `Pause saving` toggle, and recent saved MP4s with real download progress.
- **Paused & Error states:** aurora turns OFF immediately when paused, disk is full (`Only 180 MB free`, `"Choose another folder"`), or the server is unreachable (`"Retry now"`), while clearly noting that Google Drive backup is unaffected.

---

## 5. Verification & Unchecked Items

**Verified locally:**
- `node docs/design-boards/pine-v4-templates/render.mjs` — exit 0, all 10 PNG sheets rendered under strict CSP with zero overflow, text clipping, or missing images, and visually inspected.
- `node docs/design-boards/pine-v4-templates/check.mjs` — verified zero inline styles/scripts, zero `"court-ready"` claims, zero PC/NAS leakage across all Drive-only pages, required Ring/billing/provenance copy, 8-char `XXXX-XXXX` pairing alignment, and zero leaked animations/transitions under `prefers-reduced-motion: reduce`.
- `npm run check` (`lint`, `typecheck`, `test`, `build`) and `npm audit` — all green.

**Still unchecked before launch:**
- Real iOS Safari / Android Chrome touch-target and keyboard testing once wired into `PR #22`.
- Real Windows system-tray / macOS menu-bar window DPI scaling and OS folder-picker wiring (gated on Ring Q#1 written confirmation).
- End-to-end returning-customer email sign-in code delivery through Amazon SES.
