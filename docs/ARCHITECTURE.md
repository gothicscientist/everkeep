# Everkeep technical architecture (spike)

**Status:** proposal for review. No application code exists yet. Feature work waits for Design Board v1 approval.
**Checked:** 2026-12-25 against the `ring-appstore-knowledge` MCP, Ring's [certification page](https://developer.amazon.com/docs/ring/certify.html) (preflight checklist), and Ring's two public sample repos. Nothing here has been run against a Ring account or the Ring Emulator.

## 1. Recommendation in short

- One **TypeScript server** (API, account linking, webhooks, scheduled jobs, web dashboard) on a single AWS virtual machine with a **fixed outbound IP address**, with DynamoDB, SQS, KMS and SES.
- A small **sync agent** for Windows PCs and NAS boxes (Docker) that downloads clips **straight from Ring to the customer's own disk** and encrypts them there.
- Everkeep's servers **do not store video**. This keeps cost, privacy obligations and breach impact low.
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
| Rate limits | On 429 honor `Retry-After` with exponential backoff. | `error_handling.md` |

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
| Clip download | `POST /v1/devices/{id}/media/video/download` with `timestamp` (ms) and `duration` (1 to 900000 ms). Optional codec `avc`/`hevc`, frame rate 1 to 25, resolution up to 1920x1080, `audio_enabled` (default **false**), one component. |
| Response | `303` to a pre-signed URL. The URL itself needs no authentication. |
| **No backfill** | Time must be within the last **180 days and after the consent date** (`403 TIME_RANGE_NOT_AUTHORIZED`). Video from before linking cannot be fetched. |
| What gets recorded | Only motion and doorbell events create recordings. |
| Errors to handle | `416` no media, `425` not ready (back off 5, 10, 20, 30 s; give up 2 min after the range ends), `422` corrupt, `503`. |
| Full clip | Use history `start`/`end` (start already includes pre-roll): wait up to 2 min after the end, download, re-check at 5 min. |
| Snapshot | `POST /v1/devices/{id}/media/image/download` with `type: at_timestamp`, returns `303`. |

### 2.4 Live video, watermark, encryption

| Topic | Fact |
|---|---|
| Live | WHEP (WebRTC) `POST /v1/devices/{id}/media/streaming/whep/sessions`, or RTSPS. Sessions cap at **30 s on battery, 60 s on wired** devices. Live is not a backup source for us. |
| Watermark | Every clip, snapshot and live stream carries a server-side overlay: Ring logo top-left; **device ID, app name and timestamp** top-right. It cannot be removed. |
| E2EE / TAKE | Customers using Ring video encryption modes cannot be served: video is unreadable or the device is not returned. Also check `GET /v1/devices/{id}/configurations` for `e2e_encryption.enabled` and explain it in the UI instead of failing. |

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
6. **Audio is off by default.** Turning it on needs a Compliance decision.
7. **Price is per device, monthly, locked.** No bundles, annual plans, tiers or in-app cancel.
8. **The PC or NAS must be on** to receive backups. It can catch up later, within 180 days and whatever Ring still retains.
9. **"Delete my account" cannot unlink Ring.** The screen must send the customer to Ring My Apps.
10. **Required screens:** link confirmation, device list with status, subscription states, activity log, notification settings, tutorial, empty and error states, account deletion.

## 4. Recommended stack

```mermaid
flowchart LR
  R[Ring API and webhooks]
  subgraph AWS[AWS us-east-1, fixed IP]
    S[Caddy + Node/TypeScript server]
    Q[SQS queue]
    D[(DynamoDB)]
    K[KMS and SES]
  end
  B[Web dashboard]
  A[Sync agent on PC or NAS]
  F[(Encrypted clips on customer disk)]
  R -- link + signed webhooks --> S
  S -- tokens, API calls --> R
  S <--> Q
  S <--> D
  S --> K
  B <--> S
  A -- poll jobs, get download link --> S
  A -- download clip --> R
  A --> F
```

| Layer | Choice | Why |
|---|---|---|
| Server | Node.js 22 + TypeScript + Express, one codebase, Docker on one EC2 `t4g.small` with an Elastic IP and Caddy for TLS | Ring's Watchtower sample is Express and MIT-0, so linking, signature and refresh code can be adapted. Fixed IP for Ring support. |
| Database | DynamoDB, encrypted, point-in-time recovery on | Managed, cheap at this size, Watchtower already shows the conditional writes for token rotation and dedupe. |
| Queue | SQS with a dead-letter queue | Webhooks answer fast and no job is lost on restart. |
| Secrets and tokens | SSM Parameter Store for app secrets; Ring tokens encrypted with a KMS key before storage; machine IAM role, no stored AWS keys | Preflight TOK-01, AUTH-10. |
| Dashboard | Vite + React + TypeScript, served by the same server | Same origin, so no cross-origin (CORS) risk. |
| Sync agent | Go, single program. Windows installer and a Docker image for NAS. Encryption with the `age` format | Small, easy to ship, runs on common NAS boxes with Docker. macOS later. |
| Email | Amazon SES (sign-in codes, lifecycle mail) | Keeps Ring-derived data with one processor. |
| Marketing site | Static host chosen by Growth (see `GROWTH_PLAN.md`), no Ring data | Separate from the app. |
| CI/CD | GitHub Actions: lint, types, tests, dependency audit; deploy with short-lived OIDC credentials | No long-lived keys in GitHub. |

**Alternatives considered**

| Option | Why not now |
|---|---|
| Lambda + API Gateway exactly like Watchtower | No fixed outbound IP without extra networking (NAT gateway) and its monthly cost. Revisit after launch. |
| Small VPS with its own Postgres | Cheaper, but we would own database encryption, backups and recovery. |
| Store video in our cloud | Storage and transfer cost, larger deletion and breach duties. Customers can point the agent at a folder their own cloud tool syncs. |
| Browser-only download | Works only while a tab is open. Keep as a fallback if Ring rejects a companion program. |

**Known trade-off:** one machine is a single point of failure. Ring retries webhooks for over an hour and dead-letters for 72 h, DynamoDB and SQS are managed, and automatic instance recovery plus an uptime alarm are enough for launch.

### 4.1 Cost

| Item | Monthly (USD) | Basis |
|---|---|---|
| EC2 `t4g.small` | about 12.26 | Third-party price trackers; confirm in the AWS calculator |
| Public IPv4 address | about 3.65 | AWS rate of 0.005 per hour |
| Disk, DynamoDB, SQS, KMS, SES | about 3 to 8 | Our estimate at beta scale |
| Windows code signing | about 10 | Microsoft Q&A answer, not checked on the price page |
| Domain | about 1 to 2 | Growth plan estimate |

About **30 to 36 USD a month**, or roughly **150 to 200 USD for January to May**. This fits inside the 350 USD infrastructure and tooling reserve in the Growth plan, which also has to cover that plan's analytics and email tools. A macOS build would add Apple's yearly developer fee.

## 5. Key flows

**Account linking**
1. `POST /oauth/token`: exchange code, call `/v1/users/me`, store tokens **unclaimed** (encrypted, 15 min expiry), then return 200. Any failure returns non-2xx.
2. `GET /ring/link`: reject `time` older than 600 s or in the future.
3. `POST /api/link` with only `nonce` and `time`: re-check freshness, constant-time match, read email, create or find the account.
4. Ring `POST` then `PATCH`. Only after both succeed: claim the token and set a secure, http-only session cookie.
5. Show a confirmation screen with the linked email and devices.
6. Returning sign-in: emailed one-time code, with attempt cap, resend cooldown and IP rate limit.

**Token refresh:** daily job plus on-demand. One refresh at a time per customer (lock + conditional write), because refresh tokens rotate. Alert on failure and ask the customer to relink.

**Webhook to backup**
1. Verify signature over raw bytes. Invalid: 401.
2. Record `request_id`, put the event on SQS, return 200. If queuing fails, release the ID and return 500 so Ring retries. Unknown event types get 200.
3. Worker waits for the recording, reads event history for exact bounds, creates a backup job.
4. The paired agent polls for jobs. The server asks Ring for the download and hands the agent the pre-signed URL. The agent downloads, encrypts, writes, and reports a checksum.

The URL handoff keeps video off our servers. It is **our design and needs checking**: URL lifetime, whether it works from a different IP, and Ring's view. Fallback: stream through the server in memory, never writing to disk.

**Agent pairing:** the agent shows a short code, the signed-in customer approves it in the dashboard, and the agent receives a revocable Everkeep token stored in the OS keychain. The agent never receives Ring tokens.

**Encryption keys:** generated on the customer's machine. We never hold them. Losing the key means losing the files, so onboarding must make the customer save a recovery copy.

**Removal and deletion**
- `app_integration_removed`: stop jobs, delete tokens and all server data, revoke agent tokens.
- In-app "delete my account": same deletion, confirmation, audit record without personal data, then instructions to remove the app in Ring My Apps.
- Files on the customer's own disk stay under their control. The agent offers "also delete local backups". **Compliance to confirm** that the "all copies" rule does not require more.

**Reconcile (daily):** device list and subscriptions, to repair missed or silent changes.

## 6. Data model

| Table or item | Holds |
|---|---|
| `users` | internal ID, Ring account ID (stable key), email, consent versions |
| `ring_tokens` | encrypted tokens, state unclaimed/claimed, expiry, refresh lock |
| `devices` | Ring device ID, name, components, status, encryption flag |
| `events` | event ID, device, type, start, end |
| `backup_jobs` | event, state, attempts, checksum, size |
| `agents` | pairing, last seen, revocation |
| `entitlements` | per device: source (Ring), status, expiry |
| `webhook_receipts` | `request_id`, short expiry |
| `audit_log` | deletions, sign-ins, access to the customer's data (also feeds the activity page) |

## 7. Entitlements, early access and tracking

**Entitlement** comes from Ring only: webhooks first, daily API reconciliation second. Only covered devices are backed up.

Three lists, kept apart:

| List | Purpose | Rules |
|---|---|---|
| Waitlist (marketing site) | Demand and attribution | Email, consent time and wording version, self-reported camera count, UTM source, referral code, one-click unsubscribe. No Ring data. No paid or reimbursed sign-ups, no fake accounts or bots. |
| Testers | Who uses which Ring test route | Private app (5), staging (10), beta rollout (10). Record consent and dates. |
| Test entitlement override (**staging only**) | Lets our own test accounts use paid features where Ring returns no subscription | Keyed by Ring account ID, with reason, owner and expiry. The server refuses to start if an override exists in production. A test enforces this. |

Production never grants paid features outside Ring Billing. How Ring reviewers pass a hard paywall during certification is **not documented**: ask Ring and explain it in the reviewer notes.

Growth plan asks, confirmed feasible: passwordless server-verified linking, real-time subscription event logging, daily subscription reconciliation, lifecycle email triggers (at most one routine message a day, with per-type controls). No Ring data goes to advertising platforms. Matching a waitlist email to a linked account needs consent.

## 8. Ring sample repos

| Repo | Reuse | Do not copy |
|---|---|---|
| [ring-appstore-watchtower-sample](https://github.com/AmazonAppDev/ring-appstore-watchtower-sample) | Passwordless linking, raw-body signature check, durable dedupe, refresh lock, email-code sign-in, deletion, privacy policy template | It refreshes tokens only on demand (its own documented gap, TOK-02). Lambda hosting has no fixed IP. It has no clip download. |
| [ring-api-helloworld](https://github.com/AmazonAppDev/ring-api-helloworld) | API exploration scripts using a short-lived Developers Playground token | Its webhook route checks an optional bearer token, **not** `X-Signature`, and dedupes in memory. |

## 9. Path to certification

The preflight checklist (from the certification page) treats these as **blockers**: linking identity and nonce errors, unencrypted tokens, secrets in code or logs, unverified webhook signatures, endpoints that trust client-supplied IDs, and prohibited categories. Critical items include proactive refresh, privacy policy and in-app deletion. It scores `READY` only at 90% or more with no blockers or critical issues. We run it before every submission.

Build order after Design Board approval:

1. CI, infrastructure, secrets, static IP.
2. Linking, tokens, refresh job, webhooks, with unit tests.
3. Devices, subscriptions, deletion.
4. Backup jobs and sync agent.
5. Dashboard screens, then preflight, then submission.

**Proposed target dates (not estimates):** Design Board v1 by January 8; link, webhook and clip working on staging by January 22; preflight ready by January 29; certification submitted by **February 1**, leaving room for a failed review before beta and March 1.

## 10. Not verified yet (resolve before building on it)

1. Ring allows a companion PC/NAS program as part of a certified app. Program rules bar apps from downloading executable code at run time; a separately installed program is not addressed.
2. The written pivot approval covers automated download and backup (not seen by Core Engineer).
3. Pre-signed URL lifetime and use from another IP.
4. Whether the Emulator serves clip downloads for virtual devices.
5. Whether our cloud IP gets blocked, and how to register it.
6. How reviewers test behind a hard paywall.
7. Rate limits for media download, and clip retention per Ring plan.
8. Appstore Challenge Official Rules were not reviewed here.
