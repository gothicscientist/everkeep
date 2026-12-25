# Design Board 004: Production Design Kit, Retention Emails, Search UX & Public Legal Pages

- **Status:** Ready for Codex verification & Core Engineer build (`PR #22`)
- **Owner:** Product & Design Lead
- **Last Updated:** 2026-12-25
- **Builds on:** [Board 001](001-everkeep-mvp-and-pricing.md), [Board 002](002-visual-design-board-pine-v4.md) (Pine v4 Aurora), [Board 003](003-app-states-identity-and-video.md) (everyday screens, coverage, PDF, video)

Everything in this pack uses **Pine v4 Aurora**, zero gamification, zero caveat walls, and defaults to **Google Drive only** (`DEC-005`) until Ring confirms the PC/NAS companion in writing. Counts, clips, dates, and company placeholders are sample data.

---

## 1. Production Design Tokens & Component Spec (`pine-v4-kit/app/`)

![Everkeep Pine v4 component sheet](pine-v4-kit/png/components-sheet.png)

![Clips home desktop rendered directly from the production kit](pine-v4-kit/png/clips-home-desktop.png)

![Clips home phone states: live, Drive full, and uncovered cameras](pine-v4-kit/png/clips-home-phone.png)

Core Engineer can copy `docs/design-boards/pine-v4-kit/app/` straight into the live server's static assets (`/assets/`):

| File | Role |
|---|---|
| [`app/tokens.css`](pine-v4-kit/app/tokens.css) | Colors, display/body type scale, 4px spacing tokens, radii, shadows, spring curves, and sizes |
| [`app/components.css`](pine-v4-kit/app/components.css) | Production UI primitives (buttons, clip cards, offline gap stripe, live saving pulse, coverage & error banners, fields, modals, responsive desktop/phone frame, `prefers-reduced-motion`, `forced-colors`) |
| [`app/search.css`](pine-v4-kit/app/search.css) | Search page additions (day headings, result counts, gap list) |
| [`app/public.css`](pine-v4-kit/app/public.css) | Shared stylesheet for `/privacy`, `/terms`, `/delete-data`, and `/support` |
| [`app/hero/*.webp`](pine-v4-kit/app/hero/) | Pre-rendered 3-layer hero (`sky`, `aurora`, `pine` for desktop + phone, plus `side.webp`) so only the `aurora` bitmap animates on the compositor (60fps instead of Board 002's 52fps live SVG blur) |
| [`app/icons.svg`](pine-v4-kit/app/icons.svg), [`app/chevron.svg`](pine-v4-kit/app/chevron.svg), [`app/icon.png`](pine-v4-kit/app/icon.png) | 20-icon SVG sprite, select chevron, and Aurora app icon |
| [`app/fonts/`](pine-v4-kit/app/fonts/) | Self-hosted `Bricolage Grotesque` + `Hanken Grotesk` WOFF2 + OFL licenses |

**Strict CSP ready:** every component and page runs with zero inline `<style>` attributes and zero `<script>` tags under `default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'`.

**Live-glow rule:** apply `.is-live` on `.hero` only when the server confirms saving is active. When saving stops (e.g., Drive full or signed out), omit `.is-live` so the aurora turns off cleanly.

---

## 2. Retention-Driving Transactional Emails (`pine-v4-kit/emails/`)

![Monthly backup health digest: regular month, first month with Drive full note, and phone view](pine-v4-kit/png/email-monthly-digest.png)

![Offline camera alert (single & grouped), camera back online, and phone view](pine-v4-kit/png/email-gap-alert.png)

Table-based responsive HTML (`max-width: 600px`, inline styles, Outlook MSO wrapper, system font stack, `color-scheme: light only`) plus matching plain-text `.txt` templates and pre-rendered JPEG banners (`emails/img/`):

| Template | Purpose & Send Rules |
|---|---|
| [`email-monthly-digest.html`](pine-v4-kit/emails/email-monthly-digest.html) / [`.txt`](pine-v4-kit/emails/email-monthly-digest.txt) | Calm monthly proof-of-value (`427 clips saved`, `past 180 days`, per-camera bars, honest failed-clip callout). In month 1, omits `past 180 days` and states the exact date the first clip crosses 180 days |
| [`email-gap-alert.html`](pine-v4-kit/emails/email-gap-alert.html) / [`.txt`](pine-v4-kit/emails/email-gap-alert.txt) | Sent only after a second check 15 minutes later still finds the camera offline. Uses the quiet moon banner (aurora off). Cameras dropping within 15 minutes share one email with Wi-Fi listed first |
| [`email-back-online.html`](pine-v4-kit/emails/email-back-online.html) / [`.txt`](pine-v4-kit/emails/email-back-online.txt) | Sent once when a camera recovers (only if the offline email went out). Restores the aurora banner and logs the exact gap duration |
| [`fill.mjs`](pine-v4-kit/emails/fill.mjs) & [`samples.mjs`](pine-v4-kit/emails/samples.mjs) | Single-pass HTML-escaping template filler (handles nested `if`/`each` blocks and throws on missing values so broken emails never send) + exact field schema |

**Compliance:** every email includes `Change emails`, a one-click `Stop ...` link, and `[Company legal name], [postal address]` placeholders so even mixed-classification digests stay CAN-SPAM clean.

---

## 3. Search, Smart Filters & Bulk Actions (`pine-v4-kit/search.mjs`)

![Search and filters on desktop with 3 clips selected and bulk action bar](pine-v4-kit/png/search-filters-desktop.png)

![Search and filters on phone: results, Camera bottom sheet, bulk action sheet, and Offline gaps](pine-v4-kit/png/search-filters-phone.png)

Other desktop states: [Offline gaps](pine-v4-kit/png/search-gaps-desktop.png), [No clips found](pine-v4-kit/png/search-empty-desktop.png).

- **Instant filter pills:** `Camera` (multi-select with counts), `Date` (From/To), `Past 180 days`, `Offline gaps`, `In an incident`, and `More` (Motion/Doorbell/Person/Vehicle/Package + Copying/Not saved). Active filters sort first so they stay visible on narrow phones.
- **Keyword search:** searches camera names and user notes, highlighting matched terms with `<mark>`.
- **Zero-JS bulk actions:** checking clips increments a CSS counter (`counter(picked)`) and reveals the dark pine bulk bar (`+ Add to incident`, `Download MP4s`). On clip cards in selection mode, the green saved tick gives way to the checkbox so two badges never compete; unsaved clips and offline gap cards have no checkbox.
- **Add to incident modal:** uses native `<dialog class="modal">` with `commandfor="add" command="show-modal"`, falling back cleanly to a standard form POST on older browsers.

---

## 4. Ring-Required Public Compliance & Support Pages (`docs/public-pages/`)

![Public legal and support pages on desktop](pine-v4-kit/png/public-pages.png)

![Public legal and support pages on phone](pine-v4-kit/png/public-pages-phone.png)

Generated from a single source of truth ([`docs/public-pages/build.mjs`](../public-pages/build.mjs)) into both plain-English Markdown drafts and strict-CSP static HTML ([`docs/public-pages/site/`](../public-pages/site/)):

| Route | Markdown Draft | Static HTML | Key Requirements Covered |
|---|---|---|---|
| `/privacy` | [`privacy.md`](../public-pages/privacy.md) | [`site/privacy.html`](../public-pages/site/privacy.html) | Ring Content Policy 4.1, 5-tab Privacy & Legal Questionnaire, verbatim Google Drive `drive.file` Limited Use disclosure + link, no server video library, no ads/biometrics/AI training, COPPA (<13) |
| `/terms` | [`terms.md`](../public-pages/terms.md) | [`site/terms.html`](../public-pages/site/terms.html) | `$2.99/cam/mo`, no free trial, Native Ring Billing, Ring `My Apps` cancel path, `Paid through` access, forward-only/E2EE/no-audio/watermark/"clear record" limits, non-alarm disclaimer (Program Requirements 2.8) |
| `/delete-data` | [`delete-data.md`](../public-pages/delete-data.md) | [`site/delete-data.html`](../public-pages/site/delete-data.html) | Ring Content Policy 4.1.3 & Program Requirements 2.11, in-app deletion steps, explicit "does not cancel billing" warning, email fallback, snapshot roll-off & de-identified audit log |
| `/support` | [`support.md`](../public-pages/support.md) | [`site/support.html`](../public-pages/site/support.html) | Ring SLA (`24 hours` urgent / `1 to 5 business days` general), public `abuse@` channel (Program Requirements 2.14), zero-JS `<details>` FAQ |

**Drive-only default + toggle:** committed files are Drive-only (`companion: false`) and verified by an automated build guard (`node docs/public-pages/build.mjs --check`) that rejects any `PC`, `NAS`, or `companion` string in Drive-only output. Flip with `--companion` only after Ring confirms the PC/NAS saver in writing.

---

## 5. Verification & Before Going Live

**Verified locally on this PC:**
- All 11 PNG sheets rendered in headless Chrome via `node docs/design-boards/pine-v4-kit/render.mjs` with zero horizontal overflow, zero text clipping, zero missing images, and zero CSP violations.
- `prefers-reduced-motion: reduce` checked in headless Chrome (animations and transitions suppressed cleanly).
- `emails/fill.mjs` verified for nested `if`/`each` blocks, empty lists, HTML escaping, and literal `{{token}}` injection safety.
- Drive-only PC/NAS leak guards pass across both `docs/public-pages/build.mjs --check` and `docs/design-boards/pine-v4-full/build.mjs` (extended to cover Drive-only `.srt` captions as well, closing the Board 003 minor nit).

**Still to check before public launch:**
- Fill bracketed placeholders (`[Company legal name]`, `[Postal address]`, `[State, USA]`, `[domain]`, `[Effective date]`, `[7 to 14 days]`) once Founder completes setup (`docs/CONNECTORS_AND_INFRA.md` items 7–9), and have counsel review legal copy if desired.
- Test real phone layout and touch targets on iOS Safari and Android Chrome.
- Send live test emails through Amazon SES to Gmail (web + iOS/Android), Apple Mail, and Outlook desktop/web to verify dark-mode and Outlook rendering.
- Re-measure live hero frame rate on real hardware once wired into `PR #22`.
