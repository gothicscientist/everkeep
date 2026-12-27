# Everkeep — Ring Developer Portal & Certification Submission Pack

- **Owner:** Product & Design Lead
- **Last Updated:** 2026-12-26
- **Hard External Deadline:** Submit for certification **by Feb 15, 2027 latest** (ship earlier to unlock Beta Rollout before the **March 1, 2027** launch)
- **Submit PC, NAS and Google Drive** with `COMPANION_ENABLED=true` and a matching `COMPANION_PACKAGES_DIR`. Use `short-pc` and `long-pc` below (DEC-005). If Ring objects, set `COMPANION_ENABLED=false`, use `short-drive` and `long-drive`, replace the main image and omit local saving from the remaining fields and reviewer steps.
- **Bracketed Placeholders:** Fill `[Company legal name]`, `[Postal address]`, `[Year]` and `[domain]` once Founder completes items 7–9 in `docs/CONNECTORS_AND_INFRA.md`. The public pages take the same values from the server's settings.
- **Code baseline:** Verified against `main` at `0ebf219`, where all 6 former certification build gaps are closed (#55, #56/#65, #57/#67, #58/#67, #59/#65, #60/#69), along with 44 px mobile touch targets (#70), security hardening (#72), and reliability/clarity fixes (#61, #62, #63, #66, #68, and #71). The listing pictures (section 1.2) are captured from the app code of #95 (`2a84be4`), after the Clean UI (#89, #91), and the button and status names in section 4 were read again in that code; the listing set remains **DO NOT SUBMIT** until frame 2 is retaken with watermarked stills from our own test cameras. Compare everything with the deployed app before submitting (section 5).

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

#### Short description for the Drive-only fallback (125 characters maximum)
```portal:short-drive
Keep camera clips past 180 days as plain MP4 files in your own Google Drive.
```
*(76 / 125 characters, 1 sentence.)*

#### Short description to submit (125 characters maximum)
```portal:short-pc
Keep new camera clips past 180 days as plain MP4 files on your PC, NAS or Google Drive.
```
*(87 / 125 characters, 1 sentence.)*

#### Detailed description for the Drive-only fallback (500 characters maximum)
```portal:long-drive
Everkeep copies new motion and doorbell clips to your own Google Drive. Plain MP4 files. Yours, even if you cancel.

Something happened? Group clips with offline gaps and download a clear record (MP4s + summary PDF) in one tap.

$2.99 per camera, per month. No free trial. Cancel any time.

Good to know: Everkeep starts with new clips, with sound if your camera records it. It cannot save cameras that use end-to-end or TAKE encryption.
```
*(437 / 500 characters.)*

#### Detailed description to submit (500 characters maximum)
```portal:long-pc
Everkeep saves new motion and doorbell clips to your PC, NAS or Google Drive. Install the saver for local copies. Keep the MP4 files even if you cancel.

Search by camera and date. Group clips and offline gaps in a PDF. Include MP4s from Google Drive in a ZIP.

$2.99 per camera, per month. No free trial. Cancel any time.

Saving starts when you link, with sound if recorded. Cameras using end-to-end or TAKE encryption cannot be saved.
```
*(437 / 500 characters.)*

#### App Category
- Select: **Home Security** / **Video Storage & Utilities** (choose the closest storage/security category available in the portal dropdown).

#### Latest Release *(max 300 characters)*
```portal:latest-release
Save new camera clips to your PC, NAS or Google Drive. Find clips by date, see when a camera was offline and group related clips into an incident. Export a PDF or download a ZIP with MP4s from Google Drive.
```
*(206 / 300 characters.)*

---

### 1.2 Media Assets Tab

**DO NOT SUBMIT THIS SET YET.** Additional image 1 (frame 2) still shows a SAMPLE clip picture. The set can go in only after that frame is retaken with watermarked stills from our own cameras.

One set, in this order. "Frame" is the number in the file name. All files are in `docs/design-boards/pine-v4-cert-pack/png/`, `1024×1024` PNG, under 2 MB.

| Portal Slot | File | What It Shows | Can It Be Submitted? |
|---|---|---|---|
| **Ring Appstore main image** (frame 1) | `swap-1-pc-nas-plain-mp4.png` | "Plain MP4s. On your PC." The Clips page with both destinations connected | Compare with the deployed page first |
| **Additional image 1** (frame 2) | `2-saves-itself.png` | "New clips save themselves." Two rows of the real Clips page | **DO NOT SUBMIT.** The clip pictures are samples, marked SAMPLE. Capture again with watermarked stills from our own test cameras, and whenever the Clips page changes |
| **Additional image 2** (frame 3) | `3-past-180-days.png` | "Keep clips past 180 days." The real status card on the Clips page. 153 clips is sample data. No clip ages | Yes, after the final review in section 5 |
| **Additional image 3** (frame 4) | `4-whole-case.png` | "One incident. One download." The real clip count, offline gap and download button on the incident page | Yes, after the final review in section 5. Capture again if the page changes |
| **Additional image 4** (frame 5) | `5-price.png` | "$2.99 per camera, per month". No app picture | Yes, once Ring approves the billing plan at this price |
| **Video (optional)** | 30s PC/NAS cut (see `docs/VIDEO_PRODUCTION_GUIDE.md`) | MP4, 1280 x 720, up to 30s and 5 MB | Not filmed yet |
| **Video thumbnail *(optional)*** | `1-plain-mp4.png` | Same file as the main image | Only together with the video |

- **Four additional images, not five:** the main image is not repeated in the additional images, so every picture says something new.
- Use the individual PNGs above. The contact sheets show the earlier Drive-only layout. Reserve `1-plain-mp4.png` for that fallback. Keep the actual clip rows in frame 2.
- **How to capture again:** one command photographs the app for frames 1 to 4 and the PC and NAS swaps: `node capture-app.mjs <app checkout> --pictures <folder>`. Then `node build.mjs`, `node render.mjs`, `node check.mjs` in `docs/design-boards/pine-v4-cert-pack/`. `captures/source.json` records which app commit was photographed (`2a84be4`) and whether the clip pictures are samples. The folder holds 320 × 180 JPEG stills from our own test cameras, with names that start with `front`, `drive` or `garage`. Without a folder, the pictures are marked SAMPLE.
- **Sample data:** the captures run the real app code with stand-ins for Ring and Google, so the household, cameras and 153 clips are samples.
- **Ring's watermark:** frame 2 shows clip pictures. The ones we submit must come from our own test cameras with Ring's watermark left in place. Do not submit stock or sample photos.

---

### 1.3 Compatibility Tab

#### Features *(bullet-point form, max 400 characters)*
```portal:features
- Save new motion and doorbell clips as MP4s on your PC, NAS or Google Drive
- Keep recordings past the 180-day limit with zero lock-in even if you cancel
- Searchable archive by camera, event and date, with offline-gap markers
- Group clips and notes in a PDF and include MP4s from Google Drive in a ZIP
```
*(304 / 400 characters.)*

#### Requirements *(max 500 characters)*
```portal:requirements
Requires a US Ring account, a compatible camera or doorbell and Ring Protect recordings. Choose Google Drive with free space or install the saver on a Windows PC, Mac or NAS with Docker Compose and the specified Node image. Keep the saver running for local copies. Adding MP4s and exporting video in a ZIP require Drive. New clips only, with sound if the camera records it. Cameras with end-to-end or TAKE encryption are excluded. Manage billing in Ring My Apps.
```
*(462 / 500 characters.)*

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
| **Health Check** *(internal/ops)* | `https://staging.[domain]/healthz` | `https://[domain]/healthz` | `GET /healthz`: the server is running (`src/app.ts`) |
| **Ready Check** *(internal/ops)* | `https://staging.[domain]/readyz` | `https://[domain]/readyz` | `GET /readyz`: 200 only when customers can be served, otherwise 503 with the reason (`src/app.ts`) |

**Key in-app web routes (all on `main`):**
- `GET /`: public start page; a signed-in customer goes to `/clips`. `GET /how-it-works`: public, three steps with pictures of the app (`src/routes/ui.ts`, `src/ui/front.ts`). Before the Ring keys exist, `/` shows the same start page with "Coming soon" and no sign-in
- `GET /clips`: saving status, clips by day with a picture, time, camera and length, closed "Search clips" filters, camera offline rows, and a card for cameras that are not backed up. `GET /clips/:id/picture.jpg`: the small picture, fetched from Ring when the page is opened (`src/routes/archive.ts`)
- `POST /api/cameras/check`, `POST /api/drive/connect`, `POST /api/drive/disconnect`, `POST /api/tour/seen`: camera check, Google Drive connection, and remembering that the first-visit tour opened (`src/routes/account.ts`)
- `GET /account/delete`, `POST /api/account/delete`, `GET /account/deleted`: two-step in-app deletion with a clear notice that Ring billing is cancelled in Ring `My Apps` (`src/routes/deletion.ts`)
- `GET /incidents`, `GET /incidents/:id`, `POST /api/incidents`, `POST /api/incidents/:id` (title and notes), and under `POST /api/incidents/:id`: `/delete`, `/clips`, `/clips/:clipId/remove`, `/upload`, `/manual/:manualId/remove`; downloads `GET /incidents/:id/summary.pdf` and `/export.zip`. Folders, timeline, owner-added MP4s ("Added by you"), case bundle and summary PDF (`src/routes/incidents.ts`)
- `GET /auth/sign-in`, `POST /auth/email`, `POST /auth/verify`, `GET` and `POST /auth/magic`, `POST /auth/sign-out`: email sign-in for customers who already linked Ring (`src/routes/auth.ts`). When email sending is unavailable, the page never claims an email was sent and directs customers to open Everkeep from the Ring app.
- `POST /api/link/email`, `POST /api/link/verify`: only when Ring shares no email. The customer types one and proves it with an emailed 6-digit code before anything is linked (`src/ring/emailProof.ts`)
- `GET /settings/emails`, `POST /api/alerts/preferences`, `GET` and `POST /alerts/unsubscribe`: per-type email alert choices, offline alert frequency (`Daily` or `Weekly`, with weekly emails counting and listing still-offline cameras), and one-click unsubscribe (`src/routes/alerts.ts`, `src/alerts/engine.ts`). `GET /alerts` redirects to `/settings/emails` (`src/routes/ui.ts`)
- `GET /settings`: plan ("Automatic backup", "Active", "Paid through <date>", "Manage or cancel anytime in Ring My Apps."), where clips are saved, cameras, email alerts, setup guide, delete my account (`src/routes/ui.ts`)
- `GET /settings/keep`, `POST /api/settings/keep`: how long clips are kept (Forever by default, 1 year, 6 months or 3 months). A shorter time shows how many clips go and asks once (`src/routes/keep.ts`)
- `GET /onboarding` (setup checklist), `/activity` (full 7-day saved and not-saved counts plus recent activity), `/help` (with replayable `Quick tour`), `/api/status` (`src/routes/ui.ts`)
- **Plain error pages (`src/app.ts`):** browser requests to missing routes or server faults show plain-word HTML pages with a next step (and keep signed-in navigation when signed in), rather than raw JSON.
- **Public pages:** `GET /privacy`, `/terms`, `/delete-data` and `/support` (`src/routes/publicPages.ts`, texts in `src/publicPages.ts`). On staging they answer 404 "This page is not published yet." until the six company settings are filled in (`.env.example`). The live server does not start without them.
- `/api/companion/*` is enabled. Signed-in owners can list packages, download a ZIP, approve a pairing and remove a computer. The saver starts and polls for pairing, then uses a revocable token for jobs. With the switch off these routes return 404.

---

## 3. 5-Tab Privacy & Legal Questionnaire (Pre-Filled Against Real `src/` Codebase)

Every answer below reflects what is **actually built in `src/`** (and explicitly notes deployment prerequisites to complete before flipping to live production).

**The answers are true while Everkeep cloud is off** (`EVERKEEP_CLOUD_ENABLED` is not `true`), as it is today. Do not submit them with the switch on.

#### If Everkeep cloud is switched on

Then we hold video ourselves. Change these answers before you submit, or give Ring notice if the app is already certified:

| Answer | What becomes true |
|---|---|
| Tab 1, features 1 and 3 | Clips, and MP4s the customer adds to an incident, can also be kept in Everkeep cloud, when the customer chooses it. |
| Tab 2, video recordings and customer-entered data | For customers who choose Everkeep cloud, video is stored in our private S3 bucket in the US while the plan runs. After the plan ends they have 30 days to download it, then it is deleted. For all others nothing changes. |
| Tab 4, "Zero Server Video Storage" | Remove it. Video in Everkeep cloud is encrypted in transit and at rest with our KMS key. It is **not** end-to-end encrypted. Only the server's role can read it, and links work for five minutes, after a check of owner and plan. |
| Tab 4, deletion | Deleting a clip, all clips or the account, or removing the app in Ring, deletes every copy, version and unfinished upload in the bucket. The customer gets a page that confirms it, and a record without personal details stays (`src/cloud/deletions.ts`). |
| Tab 5, AWS | Add: video of customers who choose Everkeep cloud. |
| Store text and reviewer notes | Do not say that clips are the customer's "even if you cancel", or kept only in their own places, without naming the difference. |

Setup and the full list before switching on: [CLOUD_STORAGE.md](CLOUD_STORAGE.md).

### Tab 1 — General
- **Company / Business Overview:** `[Company legal name]`, located at `[Postal address]`, operating since `[Year]`. Independent software developer building Everkeep, a privacy-first camera clip backup and incident record utility for US camera owners.
- **Core Features Provided Through Ring:**
  1. New motion and doorbell recordings from linking onward, as MP4s, with sound if the camera records it and the customer keeps Save sound on, in the customer's Google Drive (`drive.file`), on their own computer or NAS, or both.
  2. Searchable clip list that also shows when a camera was offline. Settings shows the plan ("Automatic backup", "Paid through <date>").
  3. Incident folders that put clips from several cameras on one timeline, with optional MP4 files the owner adds ("Added by you", up to 250 MB each, saved in the customer's Google Drive under `Everkeep/Added clips/<date>/`), and downloads: one case bundle (ZIP) and one summary (PDF).
  4. Owners download the optional saver from `/ring/linked`. Windows and Mac include Node. The NAS requires the owner to install a pinned official Node image separately. The programs have no automatic updater. See [delivery, test evidence and policy 2.4](SAVER_REVIEW.md).
- **Geographic Availability (Users Outside the US?):** **No.** Distributed exclusively in the **United States** via Ring Appstore geographic controls.
- **Directed to Children Under 13 (COPPA)?** **No.** Everkeep is an adult homeowner/property utility, never markets to children, and does not knowingly collect data from anyone under 13.

### Tab 2 — Data Processing
- **Exact Ring User Data Collected & Purpose (Mapped to `src/`):**

| Data Element | Source in Ring API | Where Used in `src/` | Storage / Retention |
|---|---|---|---|
| `accountId` & `email` | `GET /v1/users/me` during one-way link. If Ring shares no email, the customer enters one (next rows) | `src/ring/linking.ts`, `src/store/sqlite.ts` (`users`, `connections`) | Stored while account is active; erased on account deletion or `app_integration_removed` |
| Customer-entered data: time zone, whether to save sound, how long to keep clips, incident titles and notes, details of MP4s the customer adds (camera name, date, time, file name, size, SHA-256) | Entered in Everkeep | `src/routes/account.ts`, `src/routes/keep.ts`, `src/routes/incidents.ts` | Stored while account is active; erased on deletion/removal. The MP4 itself passes through memory to the customer's Google Drive |
| Email sign-in records (keyed HMAC-SHA256 digests of the 6-digit code and link, email, times, number of tries) | Created when a customer asks to sign in | `src/auth/emailAuth.ts`, `src/store/sqlite.ts` (`auth_challenges`) | Code and link stop working after 10 minutes; records older than 2 hours are cleared at the next sign-in request; erased on deletion/removal |
| Email typed while linking and a keyed HMAC-SHA256 digest of its 6-digit code | Entered in Everkeep, only when Ring shares no email | `src/ring/emailProof.ts`, `src/store/sqlite.ts` (`pending_links`) | Encrypted with the waiting Ring token; once linked, the email is the account email; an unfinished link stops working after 10 minutes and is cleared at the next link |
| Email alert choices (per type and daily/weekly offline frequency) and a log of alerts sent (camera names, gap times, why saving stopped) | Chosen in Everkeep; created when an alert is sent | `src/routes/alerts.ts`, `src/alerts/engine.ts` (`alert_prefs`, `alert_deliveries`) | Stored while account is active; erased on deletion/removal |
| Ring OAuth access & refresh tokens + `hardwareId` | `POST oauth.ring.com/oauth/token` | `src/ring/connections.ts`, `src/crypto.ts` | Encrypted with **AES-256-GCM**, bound to the account (`v1.<iv>.<tag>.<data>`); tokens of an unfinished link stop working after 15 minutes; erased on deletion/removal |
| Google OAuth tokens, and the IDs of the `Everkeep` folder and its files | Google, after the customer connects Drive | `src/drive/`, `src/crypto.ts` | Tokens encrypted the same way; erased on deletion/removal, and Everkeep asks Google to end its access |
| Device metadata (`deviceId`, name, location ID, camera modules, whether it is online, whether video encryption is on, whether motion detection is off, last check) and the online/offline history | Devices API & device status webhooks | `src/ring/client.ts`, `src/backup/coverage.ts` (`cameras`, `camera_status`) | Used for names, plan coverage, offline gaps and camera guidance; erased on deletion/removal |
| Computer name, pairing time, token digest, local copy status, when it last asked for clips and could last save, and one fixed word for how saving goes (working, folder missing, disk full, cannot write in the folder, cannot write to the drive) | Owner and paired saver | `src/routes/companion.ts`, `src/store/sqlite.ts` | Used to authorize transfers, track saved clips and tell the owner when saving has stopped. No path or file name on the computer is sent for this. Remove revokes access. Account erasure deletes server records. |
| Motion & doorbell events: event ID, time, type (motion, doorbell, and person, vehicle or package when Ring sends it), camera module | Ring HMAC webhooks (`src/webhooks/ringEvent.ts`) and Ring's event history | `src/webhooks/processor.ts`, `src/backup/worker.ts` | Clip list entry (time, length, camera, saving status and reason, file name, size, Drive file ID, SHA-256, and when and why its files were removed); erased on deletion/removal |
| How far each camera's event history was checked for missed clips (camera ID, times, Ring's page key) | Created by the server while it reads Ring's event history | `src/backup/historyCheck.ts`, `src/store/sqlite.ts` (`history_positions`) | Used only to go on from there; erased on deletion/removal |
| Subscription status (`deviceIds`, `locationIds`, `expiresAt`) | Ring Subscriptions API & `subscription_activated`/`deactivated` webhooks | `src/billing/ring.ts` | Cached entitlement state reconciled against Ring; erased on deletion/removal |
| Video recordings (MP4, with sound if the camera records it and Save sound is on) | Ring Media Download API | `src/backup/worker.ts`, `src/drive/destination.ts`, `src/routes/companion.ts` | Streamed through memory to the owner's Drive or paired saver. No server video archive. MP4s stay in the owner's Drive and on the owner's disk. Only if the owner chooses a shorter time under **Keep clips** do older ones go to the Google Drive trash and off the PC or NAS (`src/backup/keep.ts`). |
| Small clip pictures (one frame) | Ring image download, when the customer opens Clips or an incident | `src/routes/archive.ts` | Passed through memory, not stored on the server; the customer's own browser may keep a picture for up to 1 hour |
| Webhook `meta.request_id` | Webhook envelope | `src/webhooks/queue.ts`, `src/store/sqlite.ts` | Kept 4 days so no event is handled twice; the payload is cleared as soon as the event is handled |
| Deletion mark: a keyed code made from the account ID, the time, and who started it | Created when an account is deleted | `src/ops/deletionRecords.ts` | Kept with the backups for up to 14 days, so a restored backup deletes the account again; it does not show whose account it was |
| Server logs: Ring account ID, and the IP address of failed requests | Created by the server | `src/log.ts`, `deploy/caddy/Caddyfile`, `deploy/compose.yaml` | 14 days (`RetentionInDays` in `deploy/cloudformation.yaml`) |

- **Data Minimization Practices:** Only `Cameras and Doorbells` scope is requested (no Two-Way Talk, no Sensors, no Chimes). Everkeep asks Ring for a clip's sound so that the customer's copy is complete, and stops asking when the customer turns off **Save sound** in Settings. It never listens to, analyzes or keeps the sound. Google Drive uses the narrow `https://www.googleapis.com/auth/drive.file` scope, so Everkeep sees only files it created itself.
- **Used for AI Training?** **No.** Neither video frames, metadata, nor user notes are ever used to train AI or machine-learning models.
- **Secondary Uses (Ads, Profiling, Data Sales, Cross-Property Tracking)?** **None.** Zero advertising SDKs, zero third-party trackers in the authenticated app, zero data sales, zero cross-property tracking, zero biometrics.
- **Transparency Disclosures:** The app serves the pages and links to them from its start, linking, sign-in, Help and Settings screens. Before submitting, enter the URLs in the portal:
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
  - **Token Encryption at Rest (`src/crypto.ts`, `src/aws/kms.ts`):** All Ring and Google OAuth tokens are encrypted with **AES-256-GCM** using a 32-byte key and bound to their account, so one account's token cannot be used for another. The live server starts only with a token key that is itself encrypted by AWS KMS.
  - **Authentication & Sessions (`src/session.ts`, `src/ring/linking.ts`):** Passwordless one-way Ring linking verifies `Base64URL(HMAC-SHA256(key, "<time_ms>:<account_id>"))` in constant time (`timingSafeEqual`) within a 600-second window; browser cookies use `__Host-everkeep`, `HttpOnly`, `Secure`, `SameSite=Lax`, 30-day HMAC-SHA256 signature, and revocable `users.generation` invalidation (shipped on `main`).
  - **Returning Email Sign-In (`src/auth/emailAuth.ts`):** Works only for customers who already linked Ring. A 6-digit code or a link lasts 10 minutes and works once; only keyed digests are stored. Limits: 5 wrong tries per code, 5 emails per hour per address, 45 seconds between emails, and per IP address 20 requests and 30 code or link checks per 15 minutes. The answer is the same whether or not an email is known. Opening the link asks for a button press, so mail scanners cannot use it up.
  - **Webhook Security (`src/webhooks/ringEvent.ts`):** Checks `X-Signature: sha256=<hex>` over the raw request body in constant time before anything else. The event is saved in a durable SQLite queue, then Ring gets its 200, and the work happens afterwards (`src/webhooks/queue.ts`), well within Ring's 5-second rule.
  - **HTTP Hardening (`src/app.ts`):** `x-powered-by` disabled; strict headers on every response: `Content-Security-Policy: default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'` (the cameras page may also send its form on to Google's sign-in), `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` (`same-origin` on pages with forms), `Cache-Control: no-store` (except fonts, styles, icons and clip pictures). Error answers never repeat upstream details.
  - **Zero Server Video Storage:** Clips stream through memory straight to the customer's Google Drive; Everkeep stores no customer video archive.
- **Automated checks (in place, on every pull request):** ESLint, strict TypeScript, Vitest and the build on Node 22 and 24, `npm audit --audit-level=high`, a check that no `.env` file is committed, a lint of the AWS template, and a rehearsal of a release, a failed release and a restore (`.github/workflows/ci.yml`).
- **Production controls (PLANNED: confirm each one is live before submitting this answer):**
  - One AWS server in the US with a fixed outgoing IP address, HTTPS (TLS 1.2 or later), an encrypted disk, an AWS KMS key that AWS rotates every year and that locks the token key, and encrypted database backups in a private S3 bucket, gone within 14 days. All of this is written in `deploy/cloudformation.yaml` and `src/ops/`, and a restore is rehearsed on every pull request, but nothing is running live yet. The token key itself is not rotated, so do not claim that.
  - Amazon SES production sending. The code for sign-in, linking, alert and summary emails is on `main`, and when email sending is off `/auth/sign-in` says so plainly instead of claiming an email was sent (and points returning customers to open Everkeep from the Ring app). Live delivery requires `SES_FROM_EMAIL`, `COMPANY_POSTAL_ADDRESS`, and moving SES out of its sandbox (section 6.2). It was tested with a local simulator, not yet with real SES.
- **Access Controls, Monitoring & Audit:** In code today: app logs carry internal identifiers (such as account ID), never tokens, secrets, email addresses or request bodies (`src/log.ts`); the web server log adds the IP address of failed requests, without the part of the address that can hold a sign-in code (`deploy/caddy/Caddyfile`). An account deletion leaves one log line that does not say whose account it was. The AWS template has narrow server rights and alarms for failed Ring token refreshes, blocked Ring requests, server errors and missing backups (`deploy/cloudformation.yaml`). **Planned, confirm before submitting:** the template is live and its alarms reach a person, MFA on all developer, AWS and GitHub accounts, and a written rule that staff do not open customer data without consent.
- **Rights Management (Consent, Retention, DSARs, Deletion):**
  - Self-service in-app deletion (`Settings → Delete my account` / `POST /api/account/delete`) immediately erases the user profile, encrypted Ring and Google tokens, camera and clip lists, incident folders and notes, ends all sessions, and asks Google to end Everkeep's access. The customer can also choose to move the `Everkeep` folder to the Google Drive trash. The page says clearly that billing must be cancelled in Ring `My Apps` (one-way apps receive `403` on `DELETE app-integrations`).
  - Automatic erasure on Ring `app_integration_removed` webhook (`src/webhooks/processor.ts`).
  - On `/ring/linked`, use **Remove** to revoke a computer. Deleting the account also revokes all computers. Local files remain under the owner's control.
  - **Keep clips** in Settings removes older clips, only after the customer chose a time and confirmed. Clips in an incident and files the customer moved or changed stay. In Google Drive they go to the trash, never further.
  - Use **Disconnect Google Drive** on the same page to revoke Drive only (`POST /api/drive/disconnect`).
  - Deletion by email at `privacy@[domain]`: the public page promises a confirmation within 5 business days once ownership is checked. Encrypted database backups are gone within 14 days.

### Tab 5 — Third-Parties
- **Third-Party Sub-Processors Accessing Ring Data:**

| Third Party | Data Accessed | Purpose | Contractual & Revocation Safeguards |
|---|---|---|---|
| **Amazon Web Services (AWS — US Regions)** | Encrypted SQLite DB and its S3 backups, server logs, app memory while an MP4 passes through, emails via SES: sign-in and linking codes, first clip saved, saving stopped, added camera not in the plan, camera offline and back online, monthly summary (email address, camera names, the computer's name if it stopped saving, times and clip counts; no video) | Hosting, KMS encryption, backups, email delivery | AWS Customer Agreement & DPA; encrypted disk and KMS; customer deletion erases DB records immediately and encrypted backups are gone within 14 days |
| **Google LLC (Google Drive API)** | Customer's own MP4 clips and the MP4s they add to incidents, saved only in the customer's own Google Drive (`Everkeep` folder) | User-directed backup destination | Narrow `drive.file` OAuth scope; compliance with Google API Services User Data Policy (Limited Use); the customer can disconnect in Everkeep or in their Google Account anytime |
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

Coming back later: after linking, the reviewer can also sign in at https://[domain]/auth/sign-in with the email on their Ring account (or the one they confirmed while linking). We email a 6-digit code and a one-time link, both valid for 10 minutes. There is no password. This works only for an account that is already linked, so please link Ring first.

Use an active test subscription for paid features. For Drive tests use a Google account with free space. Only drive.file access is requested. Local backup also works without Google Drive.
```
*(1,192 / 4,000 characters.)*

### Field 2 — How can a Ring reviewer perform account linking?
```portal:reviewer-linking
1. Open the Ring Appstore from a US Ring account with an active Ring Protect plan (or trial on a private test build) and at least one camera or doorbell with video encryption off (if the Ring app offers to pause TAKE during linking, accept it).
2. Select Everkeep and subscribe to the "Automatic backup" plan ($2.99/camera/month, no free trial) via Native Ring Billing, then select the cameras to share with Everkeep.
3. Ring calls our Token Exchange URL (POST https://[domain]/ring/token) with form-encoded code and client_id; Everkeep exchanges the code at oauth.ring.com within 60 seconds, fetches the accountId, seals the tokens with AES-256-GCM, and returns HTTP 200.
4. Ring redirects the reviewer's browser to our Account Link URL (GET https://[domain]/ring/link?nonce=<nonce>&time=<time_ms>). The page is titled "Finish linking Ring". Press the "Finish linking" button.
5. The button posts to /api/link. If Ring does not share an email, the page asks for one and confirms it with an emailed 6-digit code. Everkeep checks the timestamp (<= 600s) and the HMAC-SHA256 nonce against pending unclaimed tokens in constant time, verifies and completes the integration (POST + PATCH {"status":"completed"} on /v1/accounts/me/app-integrations), starts the signed session cookie, and redirects to our App Homepage URL (GET https://[domain]/ring/linked).
6. At /ring/linked, check your cameras. For local storage, download the saver under PC or NAS and follow the steps below. To test both destinations, also connect Google Drive and return from /api/drive/callback. Change the time zone for file names in /settings.
```
*(1,613 / 4,000 characters.)*

### Field 3 — How can a Ring reviewer test the end-to-end integration with your app?
```portal:reviewer-e2e
1. Subscription enforcement (0-day hard paywall):
   - With an active subscription, check the plan in /settings and each connected destination in /clips.
   - Without a plan, nothing is saved. /clips shows "No plan", "Start your plan" and the price. /ring/linked shows the steps and a "Check my plan" button.
   - After cancellation, saving continues to the end of the paid period. Files already on disk or in Drive stay there.

2. Automatic plain-MP4 backup to Google Drive:
   - Trigger a motion event or doorbell press on a linked standard-encryption camera.
   - Ring sends a signed webhook to POST /webhooks/ring (verified via X-Signature HMAC-SHA256 over raw body; returns HTTP 200 within 5 seconds).
   - Once the recording finishes processing, Everkeep saves the MP4 (with sound if the camera records it and Save sound is on in Settings) to the reviewer's Google Drive as "Everkeep/<Camera>/<YYYY-MM-DD>/HH-MM-SS Motion.mp4" (or "Doorbell.mp4") and records its SHA-256 hash.
   - Verify the new clip appears in /clips under its date with camera name and time, then use "Open in Google Drive" to confirm it plays without Everkeep. The picture carries the standard Ring overlay added by Ring.

2a. Local backup, with or without Drive:
   - On /ring/linked choose Windows, Mac or NAS under PC or NAS. Extract the ZIP and follow Read me first. On Windows or Mac the download includes Node. If the OS warns or blocks setup, stop and report it. For NAS, install the exact official Node image separately before starting Compose. The saver never downloads updates. Owners replace it manually.
   - Choose a folder or mount the NAS clips folder. Enter the code from setup or the container log on /ring/linked. Trigger a new motion and play the MP4 from the dated folder. Stop and restart the saver to test catch-up while the clip is available.
   - Press Remove beside the computer. Verify a later event does not reach it and earlier files remain. Uninstall locally.

3. Encrypted camera handling (optional check):
   - A camera with video encryption on is shown with an "Encrypted" chip, and "How to enable encrypted cameras" opens the steps to change that. A camera with end-to-end encryption may not be listed at all.

4. Offline gaps, search, incidents & clear-record export:
   - On /clips, open "Search clips" (reload the page after the first clip to see it) and filter by Camera, Event, Show (for example "Camera offline") and From/To date. A "past 180d" link appears once there are older clips.
   - On /incidents, create a folder, open it, pick a saved clip under "Add a Ring clip" and press "Add clip". Add a note if you like.
   - Optionally add a local test .mp4 under "Add your own MP4 clip" and confirm it is labeled "Added by you".
   - Press "Download ZIP": it holds the plain MP4s and a summary PDF that lists the clips, a file check for each one, and any recorded camera offline gaps. "Summary PDF" gives the PDF alone.

5. Account deletion & Ring My Apps billing separation:
   - Open /settings -> "Delete my account" (/account/delete). The page states: "Deleting your account does not cancel Ring billing." and points to Ring My Apps.
   - Tick "Delete my Everkeep account", leave the Google Drive trash box unticked, and confirm. The session ends, Everkeep's server data (tokens, clip index, incidents) is erased, the Google Drive files remain, and signed-in pages no longer open.
   - Finally, remove Everkeep in Ring My Apps to verify billing cancellation and app_integration_removed webhook cleanup.
```
*(3,467 / 4,000 characters.)*

---

## 5. Pre-Submission Certification Gate Checklist

Complete every row before clicking **Start review process** in the Ring Developer Portal:

- [ ] **Code Deployed:** `main` with #95 merged, or later, is deployed. The pictures show its app code (`2a84be4`).
- [ ] **Screenshots Match The Product:** Compare every frame with the deployed app, side by side:
  - [ ] **Main image (frame 1)** matches the deployed Clips page with both destinations connected. Verify a real local MP4 plays.
  - [ ] **Frame 2:** matches the deployed Clips page. **DO NOT SUBMIT yet:** retake it with watermarked stills from our own test cameras, and check that no picture says SAMPLE. Event names and times look like a real day.
  - [ ] **Frame 3:** matches the status card on the deployed Clips page. No clip ages, and nothing that suggests a customer already has clips past 180 days.
  - [ ] **Frame 4:** matches the deployed incident page: the clip count, the offline gap, and a button that reads "Download ZIP".
  - [ ] **Frame 5:** price matches the approved billing plan. **Not checked yet:** needs the plan approved by Ring.
  - [ ] Use the PC main image exactly once and omit the alternative storage frame.
  - [ ] **Any clip picture:** comes from our own test camera and still has Ring's watermark.
- [ ] **Email Sign-In & Already-Linked Ring Deep-Link Verified For Real:** Amazon SES is out of its sandbox, and a test account received a code and signed in. Also confirm on a real Ring account what URL Ring opens when an already-linked customer launches Everkeep from Ring `My Apps` (the fallback named on `/auth/sign-in` when email sending is off). If SES is not live, remove the "Coming back later" paragraph from Reviewer Field 1.
- [ ] **Planned Controls Confirmed:** Every "PLANNED" answer in section 3 is true in production, or removed.
- [ ] **Public Pages:** Live on the real domain with the six company details (`COMPANY_LEGAL_NAME`, `COMPANY_POSTAL_ADDRESS`, `COMPANY_STATE`, `COMPANY_SINCE_YEAR`, `CONTACT_EMAIL_DOMAIN`, `PAGES_EFFECTIVE_DATE`) set, and re-read against the shipped features.
- [ ] **Preflight Checklist Run:** All 6 former build gaps from the earlier review of Ring's checklist (version 2.16.2) are closed on `main` (`0ebf219`; see section 6.1). Run the checklist again in full on the final live build: `https://developer.amazon.com/docs/ring/certify.html#preflight-checklist`.
- [ ] **Founder External Setup (`docs/CONNECTORS_AND_INFRA.md`):** Domain + TLS active, `support@`/`privacy@`/`abuse@` forwarding live, Google OAuth consent screen **In production** (`drive.file` only), AWS VM static IP live, Billing plan `Automatic backup` (`$2.99`, 0-day, Native Ring Billing) submitted, and Identity Verification (**IVV**) green.
- [ ] **Placeholder Sweep:** Zero remaining `[Company legal name]`, `[Postal address]`, `[Year]` or `[domain]` brackets in the portal text. (The server never shows brackets on the public pages.)
- [ ] **PC and NAS enabled.** Confirm `COMPANION_ENABLED=true`, all four authenticated downloads and the release manifest. Review [policy 2.4, installer warnings and remaining device tests](SAVER_REVIEW.md) against the exact release.
- [ ] **Production Settings Validated:** Run `Test → Validate account linking → Validate production settings` and confirm green **Validated** checkmark on the **Certify** page.
- [ ] **Real-Device End-to-End Smoke Test:** Verified on a live US Ring camera + real Google Drive account (including one-way linking, live MP4 save, incident ZIP/PDF export, and deletion).

---

## 6. Build Status & Remaining Live-Account Gates (`main` at `0ebf219`)

All six build gaps originally logged at `9dd2c5f` are now **built and locally verified on `main` (`0ebf219`)**. Only Founder-owned live accounts, real-camera media assets, company settings, and real-device checks remain before submission.

### 6.1 Closed Build Gaps (Built & Locally Verified on `main` `0ebf219`)

| # | Former Gap / Improvement | How It Is Fixed on `main` | PRs & Key Files |
|---|---|---|---|
| 1 | **Activity chart missed clips beyond 60 entries & hid missed counts in hover tooltips** | `/activity` tallies every clip across the full 7-day window in the customer's time zone, displays saved and not-saved totals visibly on the page (no hover-only counts), and fits 4-digit counts at 320 px. | #56, #65 (`src/routes/ui.ts`, `assets/ui/pine-v4.css`, `test/ui.test.ts`, `docs/design-boards/activity-privacy/`) |
| 2 | **Raw JSON error on missing routes or server faults** | Browser requests receive plain-word HTML error pages with a clear next step and keep signed-in navigation when signed in. API/JSON callers still receive clean JSON. | #57, #67 (`src/app.ts`, `test/app.test.ts`) |
| 3 | **Sign-in page could claim an email was sent when email sending was off** | `/auth/sign-in` and `POST /auth/email` check whether email sending is active; when off, they state plainly that sign-in emails cannot be sent and direct customers to open Everkeep from the Ring app (and production config requires `SES_FROM_EMAIL` + `COMPANY_POSTAL_ADDRESS` to send). | #58, #67 (`src/routes/auth.ts`, `src/config.ts`, `test/emailAuth.test.ts`) |
| 4 | **Privacy policy omitted Ring camera/event fields and had a long Ring wall of text** | `/privacy` and `docs/public-pages/privacy.md` (kept equal by test) now list Ring location ID, camera modules, encrypted Ring keys, online/offline history, motion-off status, encryption status, and event subtypes in 6 short bullets, and accurately say notes are on incidents. | #59, #65 (`src/publicPages.ts`, `docs/public-pages/privacy.md`, `test/publicPages.test.ts`) |
| 5 | **First-visit tutorial** | Three-step Pine v4 tour opens once per customer (`users.tour_seen`), can be skipped or closed via Escape at any step, opens on the first visit after linking in every plan and camera state and claims nothing that is not true before setup is done, moves keyboard focus to the first open setup step, and can be replayed from `/help`. | #55 (`src/ui/tour.ts`, `src/routes/account.ts`, `src/routes/ui.ts`, `src/store/sqlite.ts`, `test/tour.test.ts`, `docs/design-boards/first-tour/`) |
| 6 | **Offline alert frequency choice** | `/settings/emails` offers `Daily` or `Weekly` offline alert frequency (`alert_prefs.offline_every`); weekly emails count and list still-offline cameras from earlier alerts without triggering new alerts on their own. | #60, #69 (`src/routes/alerts.ts`, `src/alerts/engine.ts`, `src/email/templates.ts`, `test/alerts.test.ts`, `test/emailSes.test.ts`) |
| — | **Reliability & UX hardening also merged on `main`** | Post-restart camera status checks with a 3.5 s cap (#61, #68); faded open-end offline timeline bars and PDF "as of" wording (#62, #66); steady Clips scroll position on live refresh (#63); Google Drive 401 token refresh, transient retries, and streamed ZIP exports (#71). | #61, #62, #63, #66, #68, #71 |

### 6.2 Remaining Gates Requiring Founder Live Accounts, Assets, or Devices

Nothing below can be completed with local mocks alone; each requires Founder action or live external infrastructure:

| Gate | What Is Needed Before Submission | Blocks |
|---|---|---|
| **1. Live infrastructure & accounts** | Production AWS deployment (`deploy/cloudformation.yaml`: static IP, HTTPS/TLS, encrypted disk, KMS key, S3 backups, live alarms), real Ring Developer Portal staging/production credentials & IVV, Google OAuth consent screen **In production** (`drive.file` only), and Amazon SES out of sandbox. | Live deployment, real OAuth/webhook testing, Reviewer Field 1 email sign-in |
| **2. Six company details & portal placeholders** | Set `COMPANY_LEGAL_NAME`, `COMPANY_POSTAL_ADDRESS`, `COMPANY_STATE`, `COMPANY_SINCE_YEAR`, `CONTACT_EMAIL_DOMAIN`, and `PAGES_EFFECTIVE_DATE` in production env, set up `support@`/`privacy@`/`abuse@` email forwarding, and replace all `[Company legal name]`, `[Postal address]`, `[Year]`, and `[domain]` placeholders in section 1, 3, and 4 portal text. | Public legal pages (`/privacy`, `/terms`, `/delete-data`, `/support`) and portal submission |
| **3. Frame 2 real-camera retake & live listing checks** | Retake Additional image 1 (`2-saves-itself.png`) using watermarked stills from our own Ring test cameras (no `SAMPLE` placeholders). Compare all five frames with the deployed app, and frame 5 (`$2.99`) with the approved Ring billing plan. **Do not submit the listing media set until frame 2 is retaken.** | Section 1.2 Media Assets submission |
| **4. Ring already-linked deep-link confirmation (#58)** | On a real linked Ring account, verify the exact URL Ring opens when a customer launches Everkeep from Ring `My Apps` (confirming the sign-in fallback path used when email sign-in is off). | Reviewer sign-in fallback verification |
| **5. Real-device & cross-client smoke test** | End-to-end test on real US Ring camera + real Google Drive + real phone (Safari/iOS, Firefox, real screen reader, live email clients), Ring's `Validate production settings` green check, and filming the 30s/48s videos (`docs/VIDEO_PRODUCTION_GUIDE.md`, PR review deadline Feb 10, 2027). | Final certification submission (deadline Feb 15, 2027) |
