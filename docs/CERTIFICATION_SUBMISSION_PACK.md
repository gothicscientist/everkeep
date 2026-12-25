# Everkeep — Ring Developer Portal & Certification Submission Pack

- **Owner:** Product & Design Lead
- **Last Updated:** 2026-12-25
- **Hard External Deadline:** Submit for certification **by Feb 15, 2027 latest** (ship earlier to unlock Beta Rollout before the **March 1, 2027** launch)
- **Active Submission Mode:** **Google Drive only** (`COMPANION_ENABLED=false` per `DEC-005`) until Ring Developer Support confirms the PC/NAS companion program in writing (Question #1 in `docs/CONNECTORS_AND_INFRA.md`).
- **Bracketed Placeholders:** Fill `[Company legal name]`, `[Postal address]`, `[State, USA]`, `[Year]`, `[domain]`, `[Effective date]` and `[7 to 14 days]` once Founder completes items 7–9 in `docs/CONNECTORS_AND_INFRA.md`.
- **Code baseline:** Checked against `main` (which includes PR #22, incidents) plus the open PR #24 (live Pine v4 screens). `/settings` and the live header exist **only once PR #24 is merged**. Do not submit before that.

---

## 1. Ready-to-Paste Ring Developer Portal Fields (`Configure → App Information`)

Every field below is verified against `dev_portal/configure.md` and **Program Requirements §3** (zero occurrences of `"Ring"` or `"Amazon"` in Public Name, Short Description, or Detailed Description).

### 1.1 General Tab

#### Public Name *(max 50 characters; no "Ring" or "Amazon")*
```portal:public-name
Everkeep
```
*(8 / 50 characters. Confirm trademark clearance before creating the Public app.)*

#### Icon
- Upload: `docs/design-boards/pine-v4-full/png/app-icon.png` (Pine v4 Aurora, `1024×1024` PNG, ~0.5 MB, square corners — store rounds corners automatically).

#### Short Description — Drive-Only Default *(1 sentence, max 125 characters; no "Ring" or "Amazon")*
```portal:short-drive
Keep camera clips past 180 days as plain MP4 files in your own Google Drive.
```
*(76 / 125 characters, 1 sentence.)*

#### Short Description — PC/NAS + Drive Variant *(use ONLY after Ring Q#1 written approval)*
```portal:short-pc
Keep camera clips past 180 days as plain MP4 files on your own PC and in Google Drive.
```
*(86 / 125 characters, 1 sentence.)*

#### Detailed Description — Drive-Only Default *(max 500 characters; no "Ring" or "Amazon")*
```portal:long-drive
Everkeep copies new motion and doorbell clips to your own Google Drive. Plain MP4 files. Yours, even if you cancel.

Something happened? Group clips with offline gaps and download a clear record (MP4s + SHA-256 summary PDF) in one tap.

$2.99 per camera, per month. No free trial. Cancel any time.

Good to know: Everkeep starts with new clips and saves them without sound. It cannot save cameras that use end-to-end or TAKE encryption.
```
*(436 / 500 characters.)*

#### Detailed Description — PC/NAS + Drive Variant *(use ONLY after Ring Q#1 written approval)*
```portal:long-pc
Everkeep copies new motion and doorbell clips to your own PC or NAS and Google Drive. Plain MP4 files. Yours, even if you cancel.

Something happened? Group clips with offline gaps and download a clear record (MP4s + SHA-256 summary PDF) in one tap.

$2.99 per camera, per month. No free trial. Cancel any time.

Good to know: Everkeep starts with new clips and saves them without sound. It cannot save cameras that use end-to-end or TAKE encryption.
```
*(450 / 500 characters.)*

#### App Category
- Select: **Home Security** / **Video Storage & Utilities** (choose the closest storage/security category available in the portal dropdown).

#### Latest Release *(max 300 characters)*
```portal:latest-release
Initial release: automatic plain-MP4 backup of new motion and doorbell clips to your own Google Drive, searchable clip archive with offline-gap tracking, incident folders with manual MP4 drop-in, and case bundle (ZIP) and SHA-256 summary PDF downloads.
```
*(252 / 300 characters.)*

---

### 1.2 Media Assets Tab

| Portal Slot | Recommended Launch File (Drive-Only Default) | Variant B A/B Test Option | Specs Verified |
|---|---|---|---|
| **Appstore main image** | `pine-v4-full/png/cover-image.png` | `pine-v4-cert-pack/png/variant-a-1-outlives-180.png` | `1024×1024` PNG, `< 2 MB` |
| **Additional image 1** | `pine-v4-cert-pack/png/variant-a-1-outlives-180.png` | `pine-v4-cert-pack/png/variant-b-1-plain-mp4-lead.png` | `1024×1024` PNG, `< 2 MB` |
| **Additional image 2** | `pine-v4-cert-pack/png/variant-a-2-saves-drive.png` | `pine-v4-cert-pack/png/variant-b-2-clear-record.png` | `1024×1024` PNG, `< 2 MB` |
| **Additional image 3** | `pine-v4-cert-pack/png/variant-a-3-plain-mp4.png` | `pine-v4-cert-pack/png/variant-b-3-outlives-180.png` | `1024×1024` PNG, `< 2 MB` |
| **Additional image 4** | `pine-v4-cert-pack/png/variant-a-4-whole-case.png` | `pine-v4-cert-pack/png/variant-b-4-saves-drive.png` | `1024×1024` PNG, `< 2 MB` |
| **Additional image 5** | `pine-v4-cert-pack/png/variant-a-5-price.png` | `pine-v4-cert-pack/png/variant-b-5-price.png` | `1024×1024` PNG, `< 2 MB` |
| **Video *(optional)*** | 30s Drive-only cut (see `docs/VIDEO_PRODUCTION_GUIDE.md`) | Same | MP4, `1280×720`, ≤ 30s, ≤ 5 MB |
| **Video thumbnail *(optional)*** | `pine-v4-cert-pack/png/variant-a-1-outlives-180.png` | `pine-v4-cert-pack/png/variant-b-1-plain-mp4-lead.png` | `1024×1024` PNG, `< 2 MB` |

*(If Ring confirms Question #1 in writing before submission, swap Additional image 2 → `swap-pc-nas-saves.png` and Additional image 3 → `swap-pc-nas-plain-mp4.png`.)*

---

### 1.3 Compatibility Tab

#### Features *(bullet-point form, max 400 characters)*
```portal:features
- Automatic backup of new motion and doorbell clips as plain MP4 files in your Google Drive
- Keep recordings past the 180-day limit with zero lock-in even if you cancel
- Searchable archive by camera, event and date, with offline-gap markers
- Incident folders with notes, your own MP4 files, and a case bundle (ZIP) with a SHA-256 summary PDF
```
*(344 / 400 characters.)*

#### Requirements *(max 500 characters)*
```portal:requirements
Requires an active US account with at least one compatible camera or doorbell covered by a Ring Protect plan, plus a personal Google Drive account with available storage. Backup starts with new clips recorded after linking and saves video without audio. Cameras with end-to-end (E2EE) or TAKE encryption turned on cannot be saved. To save one, pause TAKE or turn off E2EE in the Ring app. Billing per camera is managed in Ring My Apps.
```
*(435 / 500 characters.)*

#### Multi-Select Dropdowns
- **Customer types:** Homeowners, Renters, Small Business / Property Managers / Short-Term Rental Hosts.
- **Supported devices:** All Ring Video Doorbells and Security Cameras supported by the Partner API.
- **Camera types:** Indoor Cameras, Outdoor Cameras, Video Doorbells, Floodlight / Spotlight Cameras.

---

### 1.4 Additional Tab

#### Developer Info *(max 400 characters)*
```portal:developer-info
[Company legal name] builds straightforward privacy-first utility software for camera owners who want permanent ownership of their own video files in plain MP4 format. Based in the United States. Support: support@[domain]. Privacy & deletion requests: privacy@[domain]. Abuse reports: abuse@[domain].
```
*(300 / 400 characters.)*

#### Public Legal & Support URLs
- **Website:** `https://[domain]/`
- **Support:** `https://[domain]/support`
- **Privacy policy:** `https://[domain]/privacy`
- **Terms of Service:** `https://[domain]/terms`
- *(Data deletion page linked directly from Privacy Policy and app settings: `https://[domain]/delete-data`)*

---

### 1.5 API Scopes & Native Ring Billing Configuration

| Portal Section | Exact Selection |
|---|---|
| **App Type** | **Public app** *(permanent; cannot be changed after creation)* |
| **API Scopes — Cameras and Doorbells** | **Enabled** (motion events, doorbell press events, livestream, video download). **Two-Way Talk: OFF.** |
| **API Scopes — Sensors / Chimes** | **OFF** (data minimization — not needed for clip backup) |
| **API Scopes — Account and Lifecycle** | Always granted: Integration status, Device addition/removal, Device statuses, Subscription changes |
| **Pricing & Billing** | **Ring bills customers** (Native Ring Billing; zero external payment checkout) |
| **Billing Plan** | Name: `Automatic backup` · Free trial: **None (0-day hard paywall)** · Price: **`$2.99` / camera / month** |

---

## 2. Exact Production & Staging URLs Map (Verified Against `src/routes/`)

Configure both **Staging settings** and **Production settings** tabs under `Configure → Account Linking` (all HTTPS; exact path match required):

| Portal Field | Staging URL | Production URL | Code Handler |
|---|---|---|---|
| **Token Exchange URL** *(one-way)* | `https://staging.[domain]/ring/token` | `https://[domain]/ring/token` | `POST /ring/token` (`src/routes/ringLinking.ts`) |
| **Account Link URL** | `https://staging.[domain]/ring/link` | `https://[domain]/ring/link` | `GET /ring/link`, then the **Finish linking** button posts to `POST /api/link` (`src/routes/ringLinking.ts`) |
| **App Homepage URL** | `https://staging.[domain]/ring/linked` | `https://[domain]/ring/linked` | `GET /ring/linked` (`src/routes/account.ts`) |
| **Webhook URL** | `https://staging.[domain]/webhooks/ring` | `https://[domain]/webhooks/ring` | `POST /webhooks/ring` (`src/routes/webhooks.ts`) |
| **Google OAuth Redirect URI** *(Google Cloud)* | `https://staging.[domain]/api/drive/callback` | `https://[domain]/api/drive/callback` | `GET /api/drive/callback` (`src/routes/account.ts`) |
| **Health Check** *(internal/ops)* | `https://staging.[domain]/healthz` | `https://[domain]/healthz` | `GET /healthz` (`src/app.ts`) |

**Key in-app web routes (`main` + PR #24):**
- `GET /clips` — Searchable backup archive, live saving status, offline gaps, and uncovered-camera coverage card (`src/routes/archive.ts`, on `main`)
- `GET /account/delete`, `POST /api/account/delete`, `GET /account/deleted` — Two-step in-app erasure + explicit Ring `My Apps` cancellation notice (`src/routes/deletion.ts`, on `main`)
- `GET /incidents`, `POST /api/incidents`, `GET /incidents/:id`, `POST /api/incidents/:id/clips`, `POST /api/incidents/:id/upload`, `GET /incidents/:id/summary.pdf`, `GET /incidents/:id/export.zip`: incident folders, timeline, owner-added MP4s (`"Added by you"`), case bundle and summary PDF (`src/routes/incidents.ts`, on `main`)
- `GET /settings`: plan, destinations, cameras, delete-account link (`src/routes/ui.ts`, PR #24)
- **Not served by the app:** `/privacy`, `/terms`, `/delete-data` and `/support` are static pages in `docs/public-pages/site/` that still need hosting.
- `POST /api/companion/*` — Disabled (`404` / not mounted) whenever `COMPANION_ENABLED !== 'true'` (`src/config.ts`, `DEC-005`)

---

## 3. 5-Tab Privacy & Legal Questionnaire (Pre-Filled Against Real `src/` Codebase)

Every answer below reflects what is **actually built in `src/`** (and explicitly notes deployment prerequisites to complete before flipping to live production).

### Tab 1 — General
- **Company / Business Overview:** `[Company legal name]`, located at `[Postal address]`, operating since `[Year]`. Independent software developer building Everkeep, a privacy-first camera clip backup and incident record utility for US camera owners.
- **Core Features Provided Through Ring:**
  1. Forward-only automatic backup of new motion and doorbell recordings (MP4 without audio by default) streamed directly to the customer's own Google Drive (`drive.file` scope).
  2. Searchable clip index showing camera online/offline gaps and subscription status (`Automatic backup`, `Paid through [date]`).
  3. Lightweight Incident folders combining clips across cameras on a timeline, optional owner-added MP4 files (`"Added by you"`, saved in the customer's Google Drive), and one-tap Case ZIP + SHA-256 summary PDF downloads (`"clear record"`).
  4. *(Feature flag note)* The optional local PC/NAS companion module in our repository is **disabled (`COMPANION_ENABLED=false`)** for this submission and will not be enabled without written Ring approval.
- **Geographic Availability (Users Outside the US?):** **No.** Distributed exclusively in the **United States** via Ring Appstore geographic controls.
- **Directed to Children Under 13 (COPPA)?** **No.** Everkeep is an adult homeowner/property utility, never markets to children, and does not knowingly collect data from anyone under 13.

### Tab 2 — Data Processing
- **Exact Ring User Data Collected & Purpose (Mapped to `src/`):**

| Data Element | Source in Ring API | Where Used in `src/` | Storage / Retention |
|---|---|---|---|
| `accountId` & `email` | `GET /v1/users/me` during one-way link | `src/ring/linking.ts`, `src/store/sqlite.ts` (`users`, `connections`) | Stored while account is active; erased on account deletion or `app_integration_removed` |
| Customer-entered data: time zone, incident titles and notes, details of MP4s the customer adds (camera name, date, time, file name, SHA-256) | Entered in Everkeep | `src/routes/account.ts`, `src/routes/incidents.ts` | Stored while account is active; erased on deletion/removal |
| OAuth access & refresh tokens + `hardwareId` | `POST oauth.ring.com/oauth/token` | `src/ring/connections.ts`, `src/crypto.ts` | Encrypted with **AES-256-GCM** + per-account AAD binding (`v1.<iv>.<tag>.<data>`); erased on deletion/removal |
| Device metadata (`deviceId`, user-assigned name, online/offline state, `e2e_encryption` flag) | Devices API & device status webhooks | `src/backup/coverage.ts`, `src/backup/worker.ts` | Stored for archive labels, offline gap tracking, and neutral encrypted-camera prompt; erased on deletion/removal |
| Motion & doorbell event timestamps (`motion_detected`, `button_press`) | Ring HMAC webhooks (`src/webhooks/ringEvent.ts`) | `src/webhooks/processor.ts`, `src/backup/worker.ts` | Clip index metadata (timestamp, camera, file name, byte size, Drive file ID, SHA-256 hash); erased on deletion |
| Subscription status (`deviceIds`, `locationIds`, `expiresAt`) | Ring Subscriptions API & `subscription_activated`/`deactivated` webhooks | `src/billing/ring.ts` | Cached entitlement state reconciled against Ring; erased on deletion/removal |
| Video recordings (MP4, no audio by default) | Ring Media Download API | `src/backup/worker.ts`, `src/drive/destination.ts` | **No server-side video archive.** Passes through memory to the customer's Google Drive (`drive.file`); read back into memory only when the customer downloads a case bundle; not written to Everkeep disk |
| Webhook `meta.request_id` | Webhook envelope | `src/webhooks/queue.ts` | Deduplication ID expires automatically after a few days; payload cleared immediately on job completion |

- **Data Minimization Practices:** Only `Cameras and Doorbells` scope is requested (no Two-Way Talk, no Sensors, no Chimes). Audio is omitted from backed-up clips by default. Google Drive uses the narrowest `https://www.googleapis.com/auth/drive.file` scope so Everkeep cannot see or access any other file in the user's Drive.
- **Used for AI Training?** **No.** Neither video frames, metadata, nor user notes are ever used to train AI or machine-learning models.
- **Secondary Uses (Ads, Profiling, Data Sales, Cross-Property Tracking)?** **None.** Zero advertising SDKs, zero third-party trackers in the authenticated app, zero data sales, zero cross-property tracking, zero biometrics.
- **Transparency Disclosures:** Pages are written (`docs/public-pages/`). Before submitting, host them, enter the URLs in the portal, and add in-app links (the app does not link to them yet):
  - Privacy Policy: `https://[domain]/privacy` (includes verbatim Google API Services User Data Policy Limited Use statement)
  - Terms of Service: `https://[domain]/terms`
  - Data Deletion Instructions: `https://[domain]/delete-data`
  - Support & Abuse Reporting: `https://[domain]/support` (`support@[domain]`, `privacy@[domain]`, `abuse@[domain]`)

### Tab 3 — AI Governance
- **Does the App Use AI or Machine Learning Models?** **No.** Everkeep is a deterministic backup, timeline, and file-export utility. It uses zero AI/ML models, zero computer vision, zero facial recognition, zero license-plate reading, and zero generative models.
- **Automated Decision-Making Safeguards:** Not applicable for AI; backup entitlement strictly mirrors Ring's authoritative Subscriptions API (`src/billing/ring.ts`), and a camera reported as encrypted (`e2e_encryption`) gets a plain notice and is not saved.
- **Law Enforcement Integrations:** **None.** Everkeep has zero direct law-enforcement portals, feeds, or automated sharing. Customers alone choose whether to download their case bundle or summary PDF and share it themselves.

### Tab 4 — Data Protection
- **Security Architecture (Implemented in `src/`):**
  - **Token Encryption at Rest (`src/crypto.ts`):** All Ring and Google OAuth tokens are encrypted with **AES-256-GCM** using a 32-byte key and per-account Additional Authenticated Data (`AAD`) context binding so ciphertexts cannot be swapped across accounts.
  - **Authentication & Sessions (`src/session.ts`, `src/ring/linking.ts`):** Passwordless one-way Ring linking verifies `Base64URL(HMAC-SHA256(key, "<time_ms>:<account_id>"))` in constant time (`timingSafeEqual`) within a 600-second window; browser cookies use `__Host-everkeep`, `HttpOnly`, `Secure`, `SameSite=Lax`, 30-day HMAC-SHA256 signature, and revocable `users.generation` invalidation (shipped on `main`).
  - **Webhook Security (`src/webhooks/ringEvent.ts`):** Verifies `X-Signature: sha256=<hex>` over the raw request body using constant-time comparison before enqueueing; acknowledges within 5 seconds via durable SQLite queue (`src/webhooks/queue.ts`).
  - **HTTP Hardening (`src/app.ts`):** `x-powered-by` disabled; strict headers on every response (`Content-Security-Policy: default-src 'none'; form-action 'self'; frame-ancestors 'none'`, `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`); sanitized error handler never echoes upstream details.
  - **Zero Server Video Storage:** Clips stream through memory straight to the customer's Google Drive; Everkeep stores no customer video archive.
- **Automated checks (in place):** `npm audit --audit-level=high` plus ESLint, TypeScript strict typecheck and Vitest on every pull request.
- **Production controls (PLANNED: confirm each one is live before submitting this answer):**
  - Single-node AWS US VM with static outbound IP, TLS 1.2+/1.3 termination, encrypted EBS volume, AWS KMS key management for token encryption key rotation, short-retention encrypted snapshots (7–14 day roll-off) with tested restore drill, and Amazon SES production sending for alerts.
- **Access Controls, Monitoring & Audit:** In code today: structured logs carry internal identifiers (such as account ID), never tokens, secrets, email addresses or request bodies (`src/log.ts`), and deletion leaves a de-identified audit record. **Planned, confirm before submitting:** least-privilege AWS IAM, MFA on all developer, AWS and GitHub accounts, and a written rule that staff do not open customer data without consent.
- **Rights Management (Consent, Retention, DSARs, Deletion):**
  - Self-service in-app deletion (`Settings → Delete account` / `POST /api/account/delete`) immediately erases user profile, encrypted Ring & Google tokens, device/clip index, incident folders/notes, revokes active sessions, and clearly instructs the customer to cancel billing in Ring `My Apps` (because one-way apps receive `403` on `DELETE app-integrations`).
  - Automatic erasure on Ring `app_integration_removed` webhook (`src/webhooks/processor.ts`).
  - Email DSAR / deletion fallback at `privacy@[domain]` handled within applicable US state privacy law deadlines; encrypted server snapshots roll off within `[7 to 14 days]`.

### Tab 5 — Third-Parties
- **Third-Party Sub-Processors Accessing Ring Data:**

| Third Party | Data Accessed | Purpose | Contractual & Revocation Safeguards |
|---|---|---|---|
| **Amazon Web Services (AWS — US Regions)** | Encrypted SQLite DB, app compute memory during MP4 relay, alert emails via SES (planned, not built yet: email + camera name only, no video) | Infrastructure hosting, KMS encryption, SES delivery | AWS Customer Agreement & DPA; encrypted EBS/KMS; customer deletion erases DB records immediately and snapshots roll off within `[7 to 14 days]` |
| **Google LLC (Google Drive API)** | Customer's own MP4 clips & optional Case files uploaded strictly to the customer's own Google Drive (`Everkeep` folder) | User-directed backup destination | Narrow `drive.file` OAuth scope; strict compliance with Google API Services User Data Policy (Limited Use); user can revoke access in Google Account permissions anytime |
| **Ring / Amazon** | OAuth tokens, device/event APIs, Native Ring Billing | Account linking, device/recording access, subscription billing | Ring Appstore Schedule & Program Requirements; user can disconnect or cancel anytime in Ring `My Apps` |

- **No Other Third Parties:** Zero analytics trackers, zero ad networks, zero third-party AI APIs, zero data brokers.
- **Can Users Restrict Third-Party Sharing?** Yes — Google Drive upload happens only after the customer explicitly completes Google OAuth consent, and the customer can revoke Google access or delete their Everkeep account at any time.

---

## 4. Ready-to-Paste Reviewer Notes (`Certify → Add Notes for Reviewer`)

Ring's portal provides **three exact text fields (each 20–4000 characters)**. Paste each block directly into the matching portal field.

### Field 1 — How can a Ring reviewer create an account on your platform?
```portal:reviewer-create-account
Everkeep uses passwordless one-way Ring account linking, so reviewers do not need to create an account manually or set a password.

When a Ring reviewer selects Everkeep in the Ring Appstore and starts linking, Ring sends the authorization code to POST /ring/token and sends the reviewer's browser to GET /ring/link with nonce and time parameters. The reviewer presses "Finish linking" on that page. Everkeep then verifies the HMAC-SHA256 nonce in constant time, reads the reviewer's Ring email server-side via GET /v1/users/me, creates the Everkeep account automatically, and signs the browser in with an HttpOnly session cookie that lasts 30 days.

This release has no separate email or password sign-in. Please complete the checks below in the browser used for linking.

Note on 0-day hard paywall (no free trial): Everkeep uses Native Ring Billing ($2.99/camera/month, no free trial). Please confirm whether Ring reviewers use an internal Ring test subscription/sandbox payment method during production review, or provide the reviewer's Ring accountId if staging allowlisting is needed (see open Ring Support Question #4). For the Google Drive backup step, reviewers can sign into any personal or test Google account; our Google OAuth app requests only the narrow drive.file scope.
```
*(1,285 / 4,000 characters.)*

### Field 2 — How can a Ring reviewer perform account linking?
```portal:reviewer-linking
1. Open the Ring Appstore from a US Ring account with an active Ring Protect plan (or trial on a private test build) and at least one camera or doorbell with video encryption off (if the Ring app offers to pause TAKE during linking, accept it).
2. Select Everkeep and subscribe to the "Automatic backup" plan ($2.99/camera/month, no free trial) via Native Ring Billing, then select the cameras to share with Everkeep.
3. Ring calls our Token Exchange URL (POST https://[domain]/ring/token) with form-encoded code and client_id; Everkeep exchanges the code at oauth.ring.com within 60 seconds, fetches the accountId, seals the tokens with AES-256-GCM, and returns HTTP 200.
4. Ring redirects the reviewer's browser to our Account Link URL (GET https://[domain]/ring/link?nonce=<nonce>&time=<time_ms>). The page is titled "Finish linking Ring". Press the "Finish linking" button.
5. The button posts to /api/link. Everkeep checks the timestamp (<= 600s) and the HMAC-SHA256 nonce against pending unclaimed tokens in constant time, verifies and completes the integration (POST + PATCH {"status":"completed"} on /v1/accounts/me/app-integrations), starts the signed session cookie, and redirects to our App Homepage URL (GET https://[domain]/ring/linked).
6. On /ring/linked, check the listed cameras, then choose your time zone (used for folder and file names) and connect Google Drive through standard Google OAuth (drive.file scope, returns to /api/drive/callback).
```
*(1,463 / 4,000 characters.)*

### Field 3 — How can a Ring reviewer test the end-to-end integration with your app?
```portal:reviewer-e2e
1. Subscription enforcement (0-day hard paywall):
   - With an active "Automatic backup" subscription: /clips shows the "Saving new clips" status and Google Drive; /settings shows "Active", "Automatic backup" and "Paid through <date>".
   - After cancelling in Ring My Apps, saving continues to the end of the paid period. Once the plan has ended, /clips shows "Saving is paused" and /settings shows "Saving is paused". Files already in Google Drive stay untouched.

2. Automatic plain-MP4 backup to Google Drive:
   - Trigger a motion event or doorbell press on a linked standard-encryption camera.
   - Ring sends a signed webhook to POST /webhooks/ring (verified via X-Signature HMAC-SHA256 over raw body; returns HTTP 200 within 5 seconds).
   - Once the recording finishes processing, Everkeep saves the MP4 (without audio) to the reviewer's Google Drive as "Everkeep/<Camera>/<YYYY-MM-DD>/HH-MM-SS Motion.mp4" (or "Doorbell.mp4") and records its SHA-256 hash.
   - Verify the new clip appears in /clips under its date with camera name and time, then use "Open in Google Drive" to confirm it plays without Everkeep. The picture carries the standard Ring overlay added by Ring.

3. Encrypted camera handling (optional check):
   - A camera with video encryption on is shown with "Video encryption is on, so Everkeep cannot save this camera." and steps to change that. The page warns that a paid camera that cannot be saved is still billed, and how to cancel in Ring My Apps. A camera with end-to-end encryption may not be listed at all.

4. Offline gaps, search, incidents & clear-record export:
   - On /clips, filter by Camera, Event, Show (for example "Camera offline") and From/To date; the "past 180 days" link lists older clips (empty on a new account).
   - On /incidents, create a folder, open it, pick a saved clip under "Add a Ring clip" and press "Add clip". Add a note if you like.
   - Optionally add a local test .mp4 under "Add your own MP4 clip" and confirm it is labeled "Added by you".
   - Press "Download case bundle (ZIP)": it holds the plain MP4s and a SHA-256 summary PDF that lists any recorded camera offline gaps. "Download case summary (PDF)" gives the PDF alone.

5. Account deletion & Ring My Apps billing separation:
   - Open /settings -> "Delete my account" (/account/delete). The page states: "Deleting your account does not stop Ring from charging you." and points to Ring My Apps.
   - Tick "Delete my Everkeep account", leave the Google Drive trash box unticked, and confirm. The session ends, Everkeep's server data (tokens, clip index, incidents) is erased, the Google Drive files remain, and signed-in pages no longer open.
   - Finally, remove Everkeep in Ring My Apps to verify billing cancellation and app_integration_removed webhook cleanup.
```
*(2,788 / 4,000 characters.)*

---

## 5. Pre-Submission Certification Gate Checklist

Complete every row before clicking **Start review process** in the Ring Developer Portal:

- [ ] **Code Merged:** PR #24 is merged into `main` and deployed.
- [ ] **Screenshots Match The Product:** Listing frames show sample data and a thumbnail grid. The PR #24 clips page is a text list without thumbnails. Ship the grid or replace those frames (A-2, B-4) before submitting.
- [ ] **Planned Controls Confirmed:** Every "PLANNED" answer in section 3 is true in production, or removed.
- [ ] **Public Pages:** Hosted, linked from the app, and re-read against the shipped features.
- [ ] **Preflight Checklist Run:** Fetch `https://developer.amazon.com/docs/ring/certify.html#preflight-checklist` (`ring_appstore_check.md`), run against production `main`, and clear all blockers/criticals.
- [ ] **Founder External Setup (`docs/CONNECTORS_AND_INFRA.md`):** Domain + TLS active, `support@`/`privacy@`/`abuse@` forwarding live, Google OAuth consent screen **In production** (`drive.file` only), AWS VM static IP live, Billing plan `Automatic backup` (`$2.99`, 0-day, Native Ring Billing) submitted, and Identity Verification (**IVV**) green.
- [ ] **Placeholder Sweep:** Zero remaining `[Company legal name]`, `[Postal address]`, `[Year]`, `[domain]`, `[Effective date]` or `[7 to 14 days]` brackets in portal text or live `/privacy`, `/terms`, `/delete-data`, `/support` pages.
- [ ] **Drive-Only Flag Verified:** `COMPANION_ENABLED` is unset / `false` in production unless Ring Support confirmed Question #1 in writing.
- [ ] **Production Settings Validated:** Run `Test → Validate account linking → Validate production settings` and confirm green **Validated** checkmark on the **Certify** page.
- [ ] **Real-Device End-to-End Smoke Test:** Verified on a live US Ring camera + real Google Drive account (including one-way linking, live MP4 save, incident ZIP/PDF export, and deletion).
