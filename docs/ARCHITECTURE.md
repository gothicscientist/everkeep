# Everkeep technical architecture (spike)

**Status:** proposal for review, updated to match [Design Board v1](https://github.com/gothicscientist/everkeep/pull/3). Design-independent foundation code is being built in separate pull requests; screens and pricing wait for the board's approval.
**Checked:** 2026-12-25 against the `ring-appstore-knowledge` MCP, Ring's [certification page](https://developer.amazon.com/docs/ring/certify.html) (preflight checklist), and Ring's two public sample repos. Nothing here has been run against a Ring account or the Ring Emulator.

## 1. Recommendation in short

- **Backup first** ("own your Ring footage"): automatic copies the customer keeps, plus a searchable archive. Incident folders, gap notes and case export are a light layer on top.
- One **TypeScript server** (API, account linking, webhooks, scheduled jobs, web dashboard) on a single AWS virtual machine with a **fixed outbound IP address**, with a SQLite database file, KMS and SES.
- Owners can save to Google Drive, a Windows PC, a Mac or a NAS. Local saving requires the companion program.
- Local files are **normal MP4s by default**, so they open without Everkeep. Extra encryption is a later option.
- Everkeep's servers keep **no video library**. Drive uploads pass through server memory and are not saved.
- **Everything needed for the May 1 MRR snapshot must be in the certified version** (see 3.1).

## 2. Verified Ring capabilities and limits

"Source" paths are documents in the `ring-appstore-knowledge` MCP.

### 2.1 Sign-in, tokens, account linking

| Topic | Fact | Source |
|---|---|---|
| Token exchange | `POST https://oauth.ring.com/oauth/token`, form-encoded. Grants: `authorization_code`, `refresh_token`. | `amazon_vision_api/authentication/` |
| Token life | Access token 4 h (`expires_in` 14400). Refresh token about 30 days and **rotates** on every use. Expired means the customer must link again. One-way auth code lives 60 s. | same |
| Refresh job | Refresh every customer about every 24 h, plus ~5 min before expiry and once on a 401. | same, preflight TOK-02/03/05 |
| Credentials | Client ID, Client Secret, HMAC signing key. Shown **once**. Same across staging and production. Rotation is by support ticket. | `architecture/app-deployment.md` |
| Linking model | One-way. Ring `POST`s a code to our Token Exchange URL (we answer 200 only after tokens are stored), then sends the browser to our Account Link URL with `nonce` and `time`. Partner-initiated OAuth is invite-only and for free apps. | `authentication/account_linking.md` |
| Nonce | `Base64URL-no-padding(HMAC-SHA256(key, "<time_ms>:<account_id>"))`, valid 600 s, compared in constant time against **unclaimed** tokens only. | same |
| Identity | Passwordless (recommended): match the nonce, then read the email server-side with `GET /v1/users/me`. Never trust an email or ID from the browser. | `users.md`, preflight AUTH-04, AUTH-14 |
| Finish linking | `POST /v1/accounts/me/app-integrations` (masked email + nonce), then **mandatory** `PATCH` `{"status":"completed"}`. | `app_integrations.md` |
| Unlink | `DELETE` app-integrations returns **403 for one-way apps**. Only the customer can remove the app, in the Ring Appstore. We then get `app_integration_removed` and tokens are already revoked. | `app_integrations.md`, `notifications/app_integration_removed.md` |
| Required headers | `User-Agent: Everkeep/<version>` and `Hardware_Id: <stable UUID per user and device>`. Missing headers can cause HTTP 406. | public API Reference, `error_handling.md` |
| Cloud IPs | Requests from datacenter IPs **may** get 406. The documented fix is to give Ring support a **static egress IP**. | `error_handling.md` |
| Rate limits | On 429 honor `Retry-After` with exponential backoff and jitter. We add 0 to 1 s at random on top, never less than `Retry-After`. | `error_handling.md`, onboarding kit |

### 2.2 Devices, events, webhooks

| Topic | Fact |
|---|---|
| Discovery | `GET /v1/devices` (optional `include=status,capabilities,location,configurations`). IDs are opaque; show `name` only. Multi-lens cameras have `components`, needed on every media download. |
| Signature | `X-Signature: sha256=<hex>` = HMAC-SHA256 of the **raw body** with the HMAC key. |
| Timing and retries | Answer within 5 s. 5xx or timeout retries at 1 s, 5 s, 30 s, 2 min, 10 min, 1 h, then dead-letter for 72 h. 4xx is not retried, and repeated 4xx can disable the webhook. |
| Idempotency | `meta.request_id`. Match customers by `meta.account_id`. |
| Events | `motion_detected`, `button_press`, `device_added`, `device_removed`, `device_online`, `device_offline`, `subscription_activated`, `subscription_deactivated`, `app_integration_added`, `app_integration_removed`, sensor events. |
| Gap | Deleting a device from the Ring account does not send `device_removed` (Ring FAQ). We reconcile the device list daily. |
| History | `GET /v1/history/devices/{id}/events`, only for time **after consent**. Stop paging on an empty page. `button_press` history can lag up to 12 min. |

### 2.3 Recorded media (the backup engine depends on this)

| Topic | Fact |
|---|---|
| Clip download | `POST /v1/devices/{id}/media/video/download` with `timestamp` (ms) and `duration` (1 to 900000 ms). Optional codec `avc`/`hevc`, frame rate 1 to 25, resolution up to 1920x1080, `audio_options.audio_enabled` (default **false**), one component. |
| Response | `303` to a pre-signed URL. The URL itself needs no authentication. |
| **No backfill** | Time must be within the last **180 days and after the consent date** (`403 TIME_RANGE_NOT_AUTHORIZED`). Video from before linking cannot be fetched. |
| What gets recorded | Only motion and doorbell events create recordings. |
| Errors to handle | `416` no media, `425` not ready (back off 5, 10, 20, 30 s; give up 2 min after the range ends), `422` corrupt, `503`. |
| Full clip | Use history `start`/`end` (start already includes pre-roll): wait up to 2 min after the end, download, re-check at 5 min. |
| Snapshot | `POST /v1/devices/{id}/media/image/download` with `type: at_timestamp`, returns `303`. The watermark has a fixed pixel size, so a small picture is mostly watermark; the kit advises 1920x1080. We ask for 1280x720, about half the data. |

### 2.4 Live video, watermark, encryption

| Topic | Fact |
|---|---|
| Privacy zones | Ring applies privacy zones to video **before partners receive it**, so we do not mask clips. We must not expose zone coordinates. Source: preflight UX-20. |
| Live | WHEP (WebRTC) `POST /v1/devices/{id}/media/streaming/whep/sessions`, or RTSPS. Sessions cap at **30 s on battery, 60 s on wired** devices. Live is not a backup source for us. |
| Watermark | Every clip, snapshot and live stream carries a server-side overlay: Ring logo top-left; **device ID, app name and timestamp** top-right. It cannot be removed. |
| E2EE / TAKE | Customers using Ring video encryption modes cannot be served: video is unreadable or the device is not returned. Also check `GET /v1/devices/{id}/configurations` for `e2e_encryption.enabled` and explain it in the UI instead of failing. |
| Motion settings | The same configuration has `motion_detection.enabled` as the text `on` or `off` (null on sensors, and only one module's value on multi-camera devices). Everkeep warns about a covered camera only when it is `off`. Ring has no API for Smart Alerts, so the cameras page and Help only explain them, with Motion Zones. All of it can only be changed in the Ring app. Source: preflight UX-13. |

### 2.5 Subscriptions and billing

| Topic | Fact |
|---|---|
| Query | `GET /v1/accounts/me/subscriptions`: `sub_type` paid/trial, `status` active/inactive, `plan_id`, `expires_at`, related devices. |
| Webhooks | `subscription_activated` carries the covered devices and `expires_at`. `subscription_deactivated` has no expiry: revoke at once, then confirm by API for other coverage. |
| Cascade | Cancelling the Ring subscription cancels partner subscriptions. |
| Staging | Subscription step is skipped, no subscription webhooks, API returns nothing. Ring says to allowlist your own test accounts and say so in reviewer notes. |
| Emulator | Virtual users, cameras and doorbells; runs the link; sends motion, button, offline and subscription events. |
| Plan rules | Ring bills: needs a **US legal entity and US bank account**, W-9 and Stripe Connect. One plan, one monthly USD price per device, no annual or tiers. 0-day trial is allowed. Fee 10%. Plan cannot be edited after submission; a price change takes 45 days or more. Payout is about 30 days after a sale. |
| Management | Customers manage and cancel only in Ring My Apps. The app must show state for active paid, active trial, cancelled trial, no plan and cancelled (preflight UX-16). |

When motion or a doorbell press reaches Everkeep before Ring confirms a purchase, the worker may already have declined it as unpaid. Within the one-hour confirmation window, a signed activation can requeue those unmatched events from the notification time onward. The subscription ID and camera must match the current active, unexpired Ring listing. A later cancellation takes precedence. The worker still checks access and encryption before saving.

### 2.6 Certification, release, policy

- Certification needs validated production settings, a privacy and legal questionnaire, reviewer notes and identity verification. Ring estimates 1 to 2 business days. Billing option cannot change once review starts.
- Release options: gradual, **beta (max 10 users, real checkout)**, full. US only.
- Private apps: up to **5** Ring accounts, no certification. Staging: up to **10** test users.
- Privacy policy, in-app account deletion with confirmation and an audit log, and deletion of all server copies and backups are required (content policy 4.1).
- No "Ring" or "Amazon" in name, domain or logo. No "official" or endorsement claims.
- No watchlists, cross-account tracking or facial recognition in scope. Law-enforcement sharing only when the customer starts each instance.
- Support: 24 h for requests Ring marks critical, otherwise 5 business days (Appstore Schedule section 9). An abuse reporting channel is required (Program Requirements 2.14).

### 2.7 Where Ring's documents disagree

| Topic | Conflict | What we do |
|---|---|---|
| Trial conversion | Public UX guide: converts automatically. MCP copies: not necessarily. | We have no trial. If that changes, follow the public guide. |
| HTTP 406 | Public reference: missing headers. MCP page: also IP blocks. | Send headers **and** use a static IP. |
| E2EE devices | One document says they are not returned, another exposes a flag. | Handle both. |

## 3. Constraints for the Product Lead

1. **Freeze at certification.** A material change (adding or removing a material feature, or changing how we use Ring) needs **45 days' notice** to Ring and may need approval. From March 1 to May 1 is 61 days. Plan the certified build as the MRR build.
2. **Backup starts at linking.** Never promise "save your history" or "recover last month's clips".
3. **Only motion and doorbell recordings.** Not continuous recording. Clip availability also depends on the customer's Ring plan (retention per plan not checked).
4. **Watermark stays**, including the app name. Do not market clips as "original" or "court-ready". Final name matters before certification.
5. **Encrypted-video (E2EE/TAKE) customers are excluded.** Say so on the listing and in onboarding.
6. **Clips are saved with sound** (DEC-015) if the camera records it, with one **Save sound** switch in Settings. Ring leaves sound out unless asked. If Ring refuses a clip with sound, the clip is saved without it.
7. **Ring bills, per camera.** Decided in Design Board v1: one monthly price per camera or doorbell, no free trial, **$2.99 (locked by the Founder)**. The plan cannot be edited after it is submitted.
8. **A PC or NAS must be on** to receive its copy. It can catch up later, within 180 days and whatever Ring still retains. Google Drive does not need a PC.
9. **"Delete my account" cannot unlink Ring.** The screen must send the customer to Ring My Apps.
10. **Required screens:** link confirmation, device list with status, subscription states, activity log, notification settings, tutorial, empty and error states, account deletion.
11. **Outside files from a phone** need a place to go. With a PC-only destination they wait for the PC, or need Google Drive. This needs a product decision.

## 4. Recommended stack

```mermaid
flowchart LR
  R[Ring API and webhooks]
  subgraph AWS[AWS us-east-2, fixed IP]
    S[Caddy + Node/TypeScript server]
    D[(SQLite file: data and webhook queue)]
    K[KMS and SES]
  end
  B[Web dashboard]
  G[(Customer's Google Drive)]
  A[Companion on PC or NAS]
  F[(MP4 files on customer disk)]
  R -- link + signed webhooks --> S
  S -- tokens, API calls, clips --> R
  S <--> D
  S --> K
  B <--> S
  S -- upload, not stored --> G
  S -. only if switched on and chosen .-> C[(Everkeep cloud: private S3 bucket)]
  A -- poll for jobs --> S
  S -- stream MP4 --> A
  A --> F
```

| Layer | Choice | Why |
|---|---|---|
| Server | Node.js 22 or later + TypeScript + Express, one codebase, Docker on one EC2 `t4g.small` with an Elastic IP and Caddy for TLS | Ring's Watchtower sample is Express and MIT-0. Fixed IP for Ring support. |
| Database | SQLite (built into Node) in one file, on an encrypted disk, with an encrypted copy in S3 every 6 hours, kept at most 13 days | No extra service, cost or credentials, and every write is tested locally. The code reaches it through a small interface, so DynamoDB can replace it if we ever need a second server. |
| Queue | A table in the same database | A webhook is saved before Ring gets its answer, so no job is lost on restart. Failures are retried. |
| Secrets and tokens | SSM Parameter Store for app secrets; Ring and Google tokens encrypted (AES-256-GCM) with a key that only KMS can unlock, at startup; machine IAM role, no stored AWS keys | Preflight TOK-01, AUTH-10. |
| Dashboard | Vite + React + TypeScript, served by the same server | Same origin, so no cross-origin (CORS) risk. |
| Google Drive backup | Narrow `drive.file` permission, resumable uploads | Ships alongside local saving. Works from a phone and is the fallback if Ring rejects a companion program. |
| Everkeep cloud (off) | Private S3 bucket behind a small adapter (`src/cloud/`), our KMS key, five-minute signed links | For customers with no Google Drive and no computer. We hold this video, so it has its own [deletion steps and limits](CLOUD_STORAGE.md). |
| Local saving | ZIP with Node.js for Windows and Mac. NAS uses Docker Compose with a separately installed, pinned Node.js image. | [Package delivery and review risks](SAVER_REVIEW.md) |
| Email | Amazon SES (sign-in codes, lifecycle mail) | Keeps Ring-derived data with one processor. |
| Marketing site | Static host chosen by Growth (see `GROWTH_PLAN.md`), no Ring data | Separate from the app. |
| CI/CD | GitHub Actions: lint, types, tests, dependency audit, a practice release and restore. The server fetches and builds a release itself (`deploy/`) | GitHub holds no AWS access at all. |

**Alternatives considered**

| Option | Why not now |
|---|---|
| Lambda + API Gateway exactly like Watchtower | No fixed outbound IP without extra networking (NAT gateway) and its monthly cost. Revisit after launch. |
| Small VPS with its own Postgres | Cheaper, but we would own database encryption, backups and recovery. |
| Store video in our cloud **for everyone** | Storage and transfer cost, larger deletion and breach duties. It is built as an optional third place, [Everkeep cloud](CLOUD_STORAGE.md), and stays off until the Founder accepts [the cost](CLOUD_COSTS.md). |
| Go for the companion | Smaller program, but packet and naming code would be written twice. |

**Known trade-off:** one machine is a single point of failure, and we own the backups. Ring retries webhooks for over an hour and dead-letters for 72 h; automatic instance recovery, database copies in S3 and an uptime alarm are enough for launch. The alarm checks from the same AWS Region, so it stays silent if the whole Region is down. A restore brings back older Ring tokens, so customers whose token has rotated since would have to link again. It repeats the account deletions made since that copy by itself. Copies are gone within 14 days, as the privacy page promises, so there are no disk snapshots.

### 4.1 Cost

| Item | Monthly (USD) | Basis |
|---|---|---|
| EC2 `t4g.small` | about 12.26 | Third-party price trackers; confirm in the AWS calculator |
| Public IPv4 address | about 3.65 | AWS rate of 0.005 per hour |
| Disk, backups, KMS, SES, uptime check | about 3 to 8 | Our estimate at beta scale |
| Windows code signing | about 10 | Microsoft Q&A answer, not checked on the price page |
| Domain | about 1 to 2 | Growth plan estimate |

Base cost is about **30 to 36 USD a month**. A macOS build would add Apple's yearly developer fee.

**Google Drive traffic is extra** (modeled in Design Board v1): 20 clips a day at 7.5 MB is about 4.5 GB per camera per month, or about **0.40 USD per camera** at an assumed 0.09 USD per GB after AWS's 100 GB free allowance. Busy cameras could cost several times more. Measure real clip sizes on staging.

**Storage per camera and month: about 4.6 GB** (assumed, not measured on a real camera).
- Assumed: 20 clips a day of 30 seconds, and 7.5 MB per clip, which is 2 Mbit/s of picture. Over 30 days that is 4.5 GB. Sound at an assumed 64 kbit/s adds about 0.14 GB.
- Ring documents MP4 in H.264 or H.265, up to 1920×1080 and 25 frames a second, but no bitrate and no number of clips. A busy camera or a higher bitrate needs several times more.
- One camera fills Google's free 15 GB in a little over 3 months, and 3.5 cameras in about 4 weeks.

| Keep clips | 1 camera | 3.5 cameras |
|---|---|---|
| 3 months | 14 GB | 49 GB |
| 6 months | 28 GB | 97 GB |
| 1 year | 56 GB | 195 GB |

In Google Drive add up to one more month: the trash counts until Google empties it after 30 days.

## 5. Key flows

**Account linking**
1. `POST /oauth/token`: exchange code, call `/v1/users/me`, store tokens **unclaimed** (encrypted, 15 min expiry), then return 200. Any other failure returns non-2xx.
   - Ring's code works once, so when only `/v1/users/me` fails for a passing reason (network, 429, 5xx), we wait 3 seconds and try a second round. If that fails too, Ring gets a non-2xx (AUTH-11): the token is not stored, so a 200 would be untrue. Ring then fails the link and the customer starts again from the Ring app. The token is still kept in memory for the same 15 minutes, for a customer who reaches the link page anyway. Step 3 then asks Ring again whose token it is, stores it as above and goes on; while Ring still fails, the customer sees "Try again". It is not written to disk because an account deletion could not find a token without an owner. A server restart in those minutes loses it, which is why Ring is never told that it worked.
2. `GET /ring/link`: reject `time` older than 600 s or in the future. A link that already linked an account of the signed-in customer shows "Already linked" at any age (preflight UX-07); nobody else sees that, and a link Ring made later still shows the form.
3. `POST /api/link` with only `nonce` and `time`: re-check freshness, constant-time match, read the email from Ring, create or find the account. If that read fails, use the email Ring gave with the token, or the one on file when this Ring account was linked before.
   - Ring shares no email at all (preflight UX-06): the customer types one, and `POST /api/link/email` sends a 6-digit code to it. `POST /api/link/verify` checks the code and finishes the link. The code is asked for every time, also for a new customer, so a typed email never signs anyone in by itself and never shows who is a customer. It ends with the link (10 minutes) or after 5 wrong tries. A new code for the same address can be sent 45 seconds after the last one, also when the tries are used up: until then the page shows the wait and no code field. With under a minute left, the page and the email say "less than a minute". A link sends at most 5 codes, an address gets at most 5 an hour, and both steps have an IP limit. The typed email is stored encrypted and the code as a keyed hash, inside the waiting token. Needs SES; without it the page says so and offers another try.
   - Ring fails during a step: a page with "Try again", not an error code.
4. Ring `POST` then `PATCH`. Only after both succeed: claim the token and set a secure, http-only session cookie.
5. Show a confirmation screen with the linked email and devices.
6. Returning sign-in: emailed one-time code, with attempt cap, resend cooldown and IP rate limit.

**Token refresh:** daily job plus on-demand. One refresh at a time per customer (lock + conditional write), because refresh tokens rotate. Alert on failure and ask the customer to relink.

**Webhook to backup**
1. Verify signature over raw bytes. Invalid: 401.
2. Save `request_id` and the job in one write, return 200. If saving fails, return 500 so Ring retries. Unknown event types get 200.
3. Worker waits for the recording, reads event history for exact bounds, creates a backup job.
4. **Google Drive job:** the server downloads the clip and uploads it to the customer's Drive, holding it only in memory, then records size and SHA-256. Up to 8 customers at once, one recording at a time each, with at most 512 MB of video (estimated from its length) in memory together. A customer's clips of the past hour go first, then the backlog from the oldest on. When a Drive is full, each new clip is still tried once, but of the clips already refused only one or a few are downloaded again per hour, not all of them, because Ring's request limit is shared by all customers.
5. **Local backup.** The paired saver polls Everkeep. The server streams the recording from Ring through memory to the saver, which writes a dated MP4 and reports size and SHA-256.

The server keeps the Ring download URL private. Local saves use server bandwidth, like Drive uploads.

The customer can remove a computer from `/ring/linked`. This revokes the token and leaves existing files on disk.

**When a PC or NAS stops saving** (`src/companion/status.ts`)
- With each question for jobs the saver sends one word: `ok`, `folder_missing`, `disk_full`, `read_only` or `drive_failing`. No path, file name or error text. A saver from before this sends none, which counts as `ok`, and so does a word that the server does not know; with a missing folder it does not ask at all, so it shows as Off.
- The page shows Working, Off, Folder missing, Disk full, Can't save to folder or Can't save to drive. Off means that nothing was heard for 35 minutes, because one large download can take 30. It turns red only after three days, since computers sleep. The other four are red at once.
- **Failing drive (`drive_failing`):** writing fails for a reason other than room or permission. A broken download never counts. After a clip that could not be written, the saver writes a small file through to the drive: if that fails too, it is the drive. If it works, one clip alone says nothing, but two or more with none written do. The next write that works clears it.
- One email goes out when none of the customer's computers could save for three days and a clip at least that old is saved nowhere, also not in Google Drive. No second one until a computer has worked again. None without an active plan or after the computer was removed.
- **Why three days:** a weekend off is about 63 hours. Ring keeps clips for 1 to 180 days, as the customer set there, and does not tell us which. With 7 days, four are left to fix it. With 1 or 3 days the email is too late.

**Keep clips** (`src/backup/keep.ts`, `src/routes/keep.ts`)
- One setting per customer: Forever (default, stored as no value), 1 year, 6 months or 3 months. A shorter time shows how many clips go and is stored only after a yes. A longer one counts at once.
- "Older" means before midnight, that many calendar months ago, in the customer's time zone.
- **What is always checked:** the choice, the age, an active Ring link, a paid plan that Ring confirmed since the server started, and that the clip is in no incident. The last step is one database statement (`claimRemoval`) right before each file. While it holds (2 minutes at most, table `removals`), the clip cannot be added to an incident.
- **Google Drive:** once a day per account. The file must have our ID, mark, name, size and SHA-256, belong to the customer, have a plausible date and still be in its day, camera and `Everkeep` folder. That top folder must still be called `Everkeep` and be directly in My Drive; if the customer moved or renamed it, every clip in it stays. `drive.file` does not let us look up My Drive itself, so we let Google compare (`'root' in parents`). A renamed camera or day folder also keeps its clips. Each folder carries a fingerprint of the name we gave it (`everkeep_name`), so a camera renamed in Ring does not count as the customer's change. A folder from before that fingerprint is compared with the camera's name when the clip was saved. No clear answer keeps the clips. Then it goes to the trash, never further. The `drive.file` permission is enough. A clip with several files goes as a whole or not at all.
- **PC or NAS:** the server lists old clips only for a saver that asks with `?can=remove`, so an older saver keeps everything. The saver checks age, date folder and SHA-256 itself, asks again right before it deletes, and compares its clock with the server's. The folder must still be where it was when the customer chose it, and the file must not be behind a link (`placeOf` and `isInside` in `src/companion/folder.ts`). Only a choice in the saver's own settings writes down a new place, so anything else is a move and keeps the clips. It makes room before it copies, also on a full disk.
- **Anything uncertain keeps the file:** it is looked at again after 30 days. A clock that is a day or more off stops the account until the next run.
- **Stopped halfway:** the intention is written down first (`removals`, or `removing` in the saver's own file). The next run finds out what became of the file and records it, also after a change back to Forever. The saver writes down each file and its folder after the server's yes, right before that file goes. It then looks in that same folder, also when another one was chosen since. A file counts as removed only if it was written down, is gone, and its date folder is still there; empty date folders go only once the server knows. When the first folder is not connected, the clip stays listed as saved and the saver looks again the next time it starts.
- The clip stays in the list as "Removed after 3 months", without a picture or link, once no copy is left.

**Case download (ZIP)**
1. Ask Google Drive for the size and SHA-256 of every video in the incident. If they match what we recorded while saving, the CRC-32 from that moment is good for the ZIP. If not, or for older records without one, read the video once to work it out.
2. Write the summary PDF, which says what is missing or changed. From here the exact size of the ZIP is known.
3. Pass the videos on from Google Drive to the customer in small pieces, never faster than the customer takes them. Memory use does not grow with the case (measured: 1.7 GB and 4.6 GB both peaked at about 140 MB above idle). A lost connection to Google is picked up where it stopped.
4. Check every video on the way. If one is not what its header promised, the connection is cut, so that the browser reports a failed download instead of keeping a damaged ZIP.

**Videos that a customer adds (up to 250 MB)**
1. The form fields come before the file. Date, camera and Google Drive are checked before any of the video is read.
2. The video goes on to Google Drive in parts of 8 MB while it still arrives, never faster than Google takes it. At most 32 at once, 4 of them from one customer; the rest wait their turn, and those of a customer who already has 4 do not hold up others. Measured with 249 MB videos against a local stand-in for Google: 76 MB above idle for one, 409 MB for 32 at once.
3. SHA-256, CRC-32, duration and size are worked out on the way. The last part is held back until the whole file is here and is an MP4 within the limit. Google makes a file only from a finished upload, so a wrong file or a lost connection leaves nothing in the customer's Drive.
4. Such a request may take up to 60 minutes, but not 60 seconds without a byte. All other requests must arrive within 5 minutes, which was the limit for videos too: too short for 250 MB below about 7 Mbps.

- The program never gets a Ring or Google token. It asks for jobs, downloads from Everkeep and reports size and SHA-256.
- It writes each MP4 under a temporary name and renames it when complete. It never overwrites a file the customer changed.
- The submission sets `COMPANION_ENABLED=true` and publishes matching downloads from `COMPANION_PACKAGES_DIR`. Use `false` for the Drive-only fallback.
- Windows protects the token with DPAPI for the current user. Mac and NAS store it in a restricted file.

**Pairing.** The owner enters the short code on the signed-in page. Only the paired saver receives its revocable Everkeep token.

**Encryption:** tokens and incident details are encrypted on our side. Local MP4s are not encrypted by Everkeep (the PC's own disk encryption still applies), because a lost key would mean lost evidence. Optional encryption can come later.

**Google sign-in:** the Google consent screen must be set to "In production". In "Testing", Google expires refresh tokens after 7 days.

**Removal and deletion** (built)
- One database step erases every row of the Ring account, its queued webhooks and, with the last Ring account, the customer. The list of tables comes from the schema, so a new table with an `account_id` column is covered by itself.
- Work already under way cannot write data back: inserts need a linked account, everything else only changes rows that still exist. Work that waits for Ring or Google before it creates a link or a Drive connection asks afterwards whether the account was erased meanwhile (`watchErasures`, in memory only, so nothing about a deleted customer is kept).
- `app_integration_removed` runs this. Ring can deliver it late, so the step compares times inside the transaction. Everything from before the removal goes. An unfinished link stays only if Ring issued its token after the removal, and never protects older data. If the customer has already finished linking again, that link stays and everything made before it goes.
- Times that are compared come from one clock. Ring's: the removal, the event, the link confirmation (`confirmedAt`, signed by Ring) and the token (`grantedAt`, the `Date` header of Ring's answer). Ours: when we made a row and when the link was stored.
- A motion event from before the current link was confirmed is never recorded.
- "Delete my account" erases all the customer's Ring accounts in one transaction, then withdraws Google access and signs the browser out. If asked, it first moves the Drive folders to the trash; when Google fails, the deletion continues and the customer is told that a folder is left. It says before and after that Ring keeps charging until the customer cancels in Ring My Apps.
- `deletions` records when and who asked (customer or Ring), and never whose data it was.
- A restored backup does not bring deleted customers back. The erasing step also writes a keyed mark of the Ring account (`unsent_deletions`), which leaves within seconds for a file beside the backups and in the bucket (`src/ops/deletionRecords.ts`). A restore erases every account that a mark matches, before the database is put in place, with the same time rules as the first time, so a newer link stays. The files go with the backups, within 14 days.
- Clips in the customer's Drive or on their disk stay theirs. Deletion offers to move the Everkeep Drive folder to the trash. It cannot remove files from a PC or NAS. Ring's "all copies" wording against customer-owned files is still to be checked.

**Returning sign-in and email alerts** (built, off until SES is set up)
- `/auth/sign-in` emails a 6-digit code and a one-time link to a linked customer. Both last 10 minutes and work once; five wrong codes end them. Only keyed hashes are stored. The link asks for a click, because mail scanners open links by themselves.
- The answer is the same, and equally fast, for unknown addresses. The email goes out after the answer. Limits: one email per 45 seconds and 5 an hour per address, 20 requests per 15 minutes per IP address (needs `TRUSTED_PROXY_COUNT` behind a proxy).
- A new Ring link or deletion ends open codes. Unsubscribe links survive a new Ring link and end with the account.
- Every 5 minutes the server looks for alerts: the Ring link ended, Drive disconnected or full, a camera offline for 15 minutes (one email for cameras that drop together, at most one a day), back online, and a monthly summary. `alert_deliveries` stops repeats.
- After a plan ends, the monthly summary still comes for the last month with an active plan or a saved clip, then not again until a plan is active. A month that is left out is remembered in `alert_deliveries` (`month_without_plan`), so a new plan does not bring its summary later.
- Routine emails (back online, monthly summary, first clip, added camera) go out at most once a day per customer, across all their Ring accounts (UX-22). "Saving stopped" and offline alerts are not held back by the others in this limit, except as said below. Back-online news is sent last, waits its turn, leaves out a camera that is offline again, and names each camera once. An alert is recorded after SES accepts it, so a crash in between can repeat one but never lose one.
- "Your first clip is saved" goes out once per customer, for a copy in Google Drive, within three days of the save. It has no switch: it is sent while any email is on, and its unsubscribe link stops them all. It and the offline alert never go out within a day of each other, and the monthly summary waits a day for it.
- "Yard is not being saved" goes out once for a camera added after the plan began, 30 minutes to seven days after we first see it. Cameras added together share one. Right before it is sent, Ring is asked again about the plan. Cameras the customer already had when we first saw the plan are remembered in `alert_deliveries` (`camera_seen`) and never mentioned. It uses the "Saving stops" switch, shares the daily limit, and waits while saving has stopped altogether. The offline alert and the monthly summary wait a day for it.
- Offline alerts come at most once a day, or once a week if the customer chooses that in Settings, Email alerts. A weekly email names and counts every camera that is offline then. One that an earlier email named is listed as "still offline", and never causes an email by itself. "Saving stopped" has no such choice: it always comes right away.
- Each other kind has its own switch at `/settings/emails` and a one-click unsubscribe (RFC 8058).

**Reconcile (every 6 h and at startup):** device list and subscriptions, to repair missed or silent changes.

**Missed clips (after each reconcile, `src/backup/historyCheck.ts`):** reads Ring's event history per camera, one request at a time, and queues motion and doorbell events without a saved or queued clip (lost webhook, server downtime, Google Drive disconnected). It never looks before the current link, further back than 179 days (Ring hands out media of the last 180), or across removal or encryption. A plan lapse stops discovery of older events. `history_positions` keeps how far each camera was checked, so a pass normally costs one request per camera. A 429 ends the pass and the next one goes on from there. Relinking Ring starts from the new link. Connecting Google Drive or a computer, for the first time or again, gets that customer the same check within a minute, so clips given up while there was neither do not wait for the next pass. A clip that was queued again and given up a second time is looked at again after 7 days, or as soon as Google Drive or a computer is connected or a full Drive took a newer clip. One that Ring did not list always waits the 7 days.

**The first hour** (rehearsed in `test/firstHour.test.ts`, with a failure at every step)
- Customers who linked in the past 24 hours and have no saved clip get the reconcile and the missed-clip check every 30 minutes, so one lost webhook costs minutes and not hours.
- Ring's list can leave out a plan that `subscription_activated` just announced. For an hour the event is tried again, pages say "Unconfirmed" and "Do not pay again" instead of "Start your plan", and clips wait. Nothing is saved until Ring lists the plan.
- When a check failed, the next page view asks Ring again after a minute.
- A 403 on the subscriptions or the device list is retried for a day. A 403 on one camera's events or video ends that clip.

**The second month and later** (rehearsed in `test/secondMonth.test.ts`)
- Ring says when a plan ends. A plan that runs out without that word is probably renewed, with Ring's notice or list late. For a day, clips wait, the missed-clip check does not skip the time, pages say "Unconfirmed", and the plan is read again every 30 minutes. Nothing is saved until Ring lists the plan. `subscription_deactivated` ends this at once. The day is our guess, not from Ring's docs.
- Ring's docs give 400 for a bad code and 401 for a wrong client ID or secret. The live server answers 401 to both (checked 2026-12-26), and only the JSON `error` differs: `invalid_grant` for a bad code or token, `unauthorized_client` for wrong keys. A made-up refresh token gets `invalid_grant` with a wrong secret too, so on a refresh that word alone does not clear us.
- `invalid_grant` on a refresh ends the customer's link at once when Ring also accepts our keys (asked with a made-up code) and the token was issued to our current client ID. When Ring refuses our keys, or the token belongs to another client ID, no link ends, however long it lasts. When the cause stays unclear, such as a 401 without a word, the link ends after an hour in which others were refreshed, or after 3 days. A 400 without a word ends it at once.
- "Ring is signed out" and "Reconnect Google Drive" are sent again after 7 days and then every 30, while the problem lasts and the plan is paid. The same goes for a paid customer without Google Drive or a computer, one hour after the first clip that waits.
- After a plan lapse, only known clips that were already waiting for a destination while paid can cross the lapse. The history check remembers a separate retry date per camera. It needs current coverage and a destination again, and it cannot recover previously discarded eligibility.

**Cameras, offline gaps and the archive** (built)
- `cameras` holds each camera's name, modules and encryption setting. A camera that Ring no longer lists is marked as removed, so its clips keep a name. Sensors are left out: a camera is a device with video codecs or camera modules.
- `camera_status` is a history of what we learned: Ring's `device_online` and `device_offline` events at the time they happened, and the daily check when it says something new. The view `offline_gaps` works the gaps out from it, so late, repeated and swapped events need no repair. A time that comes from a check is shown as "or earlier". A gap without an end reads "since" only while Ring answers; otherwise it reads "end not known", also on incident pages and in the Case Summary PDF. The first page after a restart asks Ring and waits at most 3.5 seconds; without an answer by then it opens the same way, while the check goes on in the background.
- Ring's status can lag behind its own events. A check less than 5 minutes after an event does not contradict it. The 5 minutes are our guess, not from Ring's docs.
- `/clips` lists clips and gaps together, newest first, with filters for camera, event, place and time in the customer's time zone. "Past 180 days" means saved clips older than the longest time Ring keeps videos. Clips of cameras outside the plan show only under "Not saved".
- The camera page counts covered cameras and says how many events an uncovered one missed in 7 days. The encryption steps appear only when a camera is encrypted, with a button that asks Ring again right away.

## 6. Data model

| Table or item | Holds |
|---|---|
| `users` | internal ID, Ring account ID (stable key), email, consent versions |
| `drive_connections` | encrypted Google tokens, folder ID, health |
| `ring_tokens` | encrypted tokens, state unclaimed/claimed, expiry, refresh lock |
| `devices` | Ring device ID, name, components, status, encryption flag |
| `events` | event ID, device, type, start, end |
| `backup_jobs` | event, state, attempts, checksum, size |
| `companions` | pairing, last seen, last word about saving, revocation |
| `entitlements` | per device: source (Ring), status, expiry |
| `webhook_receipts` | `request_id`, short expiry |
| `audit_log` | deletions, sign-ins, access to the customer's data (also feeds the activity page) |

## 7. Entitlements, early access and tracking

**Entitlement** comes only from Ring: the Subscriptions API, refreshed by Ring's subscription webhooks and a regular re-check. It covers the devices in the customer's Ring subscription. Everkeep takes no payments and holds no card data.

Three lists, kept apart:

| List | Purpose | Rules |
|---|---|---|
| Waitlist (marketing site) | Demand and attribution | Email, consent time and wording version, self-reported camera count, UTM source, referral code, one-click unsubscribe. No Ring data. No paid or reimbursed sign-ups, no fake accounts or bots. |
| Testers | Who uses which Ring test route | Private app (5), staging (10), beta rollout (10). Record consent and dates. |
| Test entitlement override (**staging only**) | Lets our own test accounts use paid features where Ring returns no subscription | Keyed by Ring account ID, with reason, owner and expiry. The server refuses to start if an override exists in production. A test enforces this. |

Production never grants paid features outside Ring billing. How Ring reviewers pass a hard paywall during certification is **not documented**: ask Ring and explain it in the reviewer notes.

Growth plan asks, confirmed feasible: passwordless server-verified linking, real-time subscription event logging, daily subscription reconciliation, lifecycle email triggers (at most one routine message a day, with per-type controls). No Ring data goes to advertising platforms. Matching a waitlist email to a linked account needs consent.

## 8. Ring sample repos

| Repo | Reuse | Do not copy |
|---|---|---|
| [ring-appstore-watchtower-sample](https://github.com/AmazonAppDev/ring-appstore-watchtower-sample) | Passwordless linking, raw-body signature check, durable dedupe, refresh lock, email-code sign-in, deletion, privacy policy template | It refreshes tokens only on demand (its own documented gap, TOK-02). Lambda hosting has no fixed IP. It has no clip download. |
| [ring-api-helloworld](https://github.com/AmazonAppDev/ring-api-helloworld) | API exploration scripts using a short-lived Developers Playground token | Its webhook route checks an optional bearer token, **not** `X-Signature`, and dedupes in memory. |

## 9. Path to certification

The preflight checklist (from the certification page) treats these as **blockers**: linking identity and nonce errors, unencrypted tokens, secrets in code or logs, unverified webhook signatures, endpoints that trust client-supplied IDs, and prohibited categories. Critical items include proactive refresh, privacy policy and in-app deletion. It scores `READY` only at 90% or more with no blockers or critical issues. We run it before every submission.

Build order. There are no internal target dates: ship as soon as each step works.

1. Now: CI, linking, tokens, webhooks, subscriptions, Drive connector and test harness.
2. Now as accounts arrive: infrastructure, secrets, static IP, Emulator and staging runs.
3. After Design Board approval: incident file, evidence packet, dashboard screens.
4. Include PC and NAS saving in certification alongside Google Drive.
5. Preflight, then submission.

Ring's own dates (as cited in Design Board v1): submission recommended by February 15, certified and live by March 1, 2027.

## 10. Not verified yet (resolve before building on it)

1. Ring's assessment of the [separately installed savers under policy 2.4](SAVER_REVIEW.md).
2. The written pivot approval covers automated download and backup (not seen by Core Engineer).
3. Real-camera transfers on Windows, Mac and NAS.
4. Whether the Emulator serves clip downloads for virtual devices.
5. Whether our cloud IP gets blocked, and how to register it.
6. How reviewers test behind a hard paywall.
7. Rate limits for media download, and clip retention per Ring plan.
8. Appstore Challenge Official Rules were not reviewed here.
9. Google's app verification steps for our domain.
