# Everkeep Paid & Organic Creative Kit (Ready-to-Load — Staged DRAFT)

**Status:** **STAGED DRAFT — DO NOT PUBLISH, POST, OR SPEND UNTIL RING APPROVAL & LAUNCH.**  
**Owner:** Growth & Paid Ads Lead  
**Locked Offer:** **"Own Your Ring Footage"** — Automatic plain MP4 backup to Windows PC/NAS + Google Drive, zero video library on Everkeep servers, searchable archive, honest gap logs, and 1-click incident ZIP export.  
**Locked Launch Price:** **`$2.99/camera/month`** via **Native Ring Billing (`"Ring bills customers"`)**, **0-day hard paywall**, sensors free, cancel anytime in Ring My Apps.

> **Critical Billing vs. Contest Cap Distinction (Verified against Ring Billing Docs & Board 001):**
> - **What Ring bills customers:** `$2.99 × selected_cameras` (e.g., 4 cameras = `$11.96/mo`, 8 cameras = `$23.92/mo`, 9 cameras = `$26.91/mo`, 10 cameras = `$29.90/mo`). Ring Native Billing uses **one fixed monthly price per device** with **no $25 customer billing cap**. **Never** advertise a "$25/mo customer cap" in ads or on the landing page.
> - **What the `$25.00/mo` cap is:** Strictly the internal **Ring Appstore Challenge Grand Prize MRR cap** (`min(active_devices × $2.99, $25.00)` per account counted toward the May 1, 2027 leaderboard — reaching full value at 8–9 cameras).

---

## 1. Live Pubstoop Market Verification & Compliance Guardrails

### 1.1 Pubstoop Live Delta Check (Verified 2026-12-25)
Checked live [`https://pubstoop.com/index.md`](https://pubstoop.com/index.md) and individual app pages against the cached Dec 24 snapshot (`C:\Users\Bharat\OpenBot\Shared\research\pubstoop-index.md`): **0 new apps and 0 price changes** (`PUBSTOOP_IDENTICAL`).

| Backup Rival (Pubstoop) | Published Price | 30-Day Clicks (Dec 1) | Accounts Linked (Dec 1) | Link Rate | Listing Positioning (Verified via Pubstoop App Pages) |
|---|---:|---:|---:|---:|---|
| [Footage Forever](https://pubstoop.com/apps/wueg8cus3zx6sn1e6hhw9/index.md) | `$2.99 / dev / mo` | 1,219 | 88 | 7.22% | Hosted searchable archive ("no 180-day limit"); no local PC/NAS or Drive advertised. |
| [Vault](https://pubstoop.com/apps/hpptyjvyefjaaha1z1dda/index.md) | `$1.99 / dev / mo` | 425 | 31 | 7.29% | Cloud storage or NAS (NAS requires public HTTPS S3 per Board 001); Claim Kit. |
| [VideoArchiver](https://pubstoop.com/apps/naaakm5ghavxmaixryt8q/index.md) | `$2.99 / dev / mo` | 183 | 4 | 2.19% | Cloud backup to Drive, Dropbox, OneDrive, or S3. |
| [Save To Google Drive](https://pubstoop.com/apps/mahavgymzsmocluwdbysy/index.md) | `$1.99 / dev / mo` | — | — | — | Google Drive backup only (newly listed; no PC/NAS, incident folder, or archive advertised). |

### 1.2 Hard Ring Marketing Rules (Apply to Every Asset Below)
- **Pre-Approval Silence (`Schedule §4`):** Zero live ads, zero public waitlist promotion, and zero public Ring app posts before Ring written confirmation or certification.
- **Approved Phrasing (`marketing-guidelines.md`):** `"Compatible with Ring cameras"`, `"Integrates with Ring devices"`, `"Available in the Ring Appstore"`, `"New to the Ring Appstore"` (first 3 months), always `"in the Ring Appstore"` (never `"on"`).
- **Prohibited Phrasing:** `"Powered with Ring"`, `"Built with Ring"`, `"Official"`, `"Exclusive"`, `"Best"`, `"First"`, `"Only"`, `"Guaranteed"`, `"24/7"`, `"Unaltered"`, `"Tamper-proof"`, `"Court-ready"`, `"Recover old/deleted clips"`, `"Free trial"`, `"$25 cap"`.
- **Competitor Rule (`marketing-guidelines.md`):** Never name or disparage competitors in paid ads, press releases, or Ring-PR videos. On `docs/growth/landing-page/index.html`, if Ring PR requests removing rival app names from the comparison table, flip `data-compare-mode="generic"` (or append `?compare=generic`).
- **PC/NAS Contingency:** If Ring declines the companion PC/NAS downloader, pause Google Search Ad Group 1 and remove PC/NAS phrasing from headlines/descriptions (shift 100% to Google Drive plain MP4 ownership + searchable archive + honest gap logs + 1-click incident ZIP).
- **Privacy Firewall (`Content Policy §4.1.2`):** Never pass Ring API, account, or device data to Google, Meta, or Reddit ad platforms.

---

## 2. Standardized UTM Schema & Attribution Math

### 2.1 UTM Taxonomy
Append to every destination URL (`https://everkeep.app/` or certified Ring Appstore listing URL):

`?utm_source=<channel>&utm_medium=<type>&utm_campaign=<sprint_bucket>&utm_content=<creative_id>&utm_term=<keyword_or_sub>`

| Channel | `utm_source` | `utm_medium` | `utm_campaign` | Example `utm_content` |
|---|---|---|---|---|
| Google Search (PC/NAS) | `google` | `cpc` | `search_pc_nas_us` | `rsa_local_mp4_v1` |
| Google Search (Drive / 180d) | `google` | `cpc` | `search_drive_180d_us` | `rsa_no_expiry_v1` |
| Google Search (Landlord/Inc.) | `google` | `cpc` | `search_multicam_incident_us` | `rsa_incident_zip_v1` |
| Meta Warm Retargeting | `meta` | `paid_social` | `retarget_lp_warm_us` | `angle_180d_v1` |
| Reddit Paid Test | `reddit` | `paid_social` | `reddit_test_ring_us` | `post_own_footage_v1` |
| Reddit Organic (Post-Launch) | `reddit` | `organic` | `launch_community_us` | `r_ring_launch_v1` |
| YouTube Creators | `youtube` | `creator` | `creator_wave1_us` | `<creator_handle>_pinned` |
| Landlord / STR Newsletters | `newsletter` | `sponsor` | `landlord_str_us` | `<pub_slug>_mar2027` |

### 2.2 Kill-Switch & Contest MRR Formulas
- **Cost per Paid Device (CPPD):** `Channel_Spend / Net_Activated_Paid_Devices`
  - **Hard Kill-Switch:** Pause any paid ad group or placement with **CPPD > `$9.00`** after **`$75`** of spend (~3.0-month gross / ~3.3-month net payback at `$2.99` gross / `$2.69` net).
- **Contest-Counted MRR (per surviving US account on May 1, 2027):**
  - `Counted_MRR = min(Active_Paid_Cameras × $2.99, $25.00)`
  - Sweet spot: **2–8 camera US households** with **2+ month old paid Ring plans** (`4 cams = $11.96`, `6 cams = $17.94`, `8 cams = $23.92`).

---

## 3. Google Search Ads Kit (`$750` Budget — Stage PAUSED Until Mar 1)

**Campaign Settings:** Search Network only (Search Partners OFF, Display OFF) · Location: **United States (Presence: People in or regularly in)** · Language: English · Bidding: **Manual CPC** (cap `$1.25–$2.00`, Enhanced CPC OFF) · Daily Budget: `$16/day` initial · Landing Page: `https://everkeep.app/?utm_source=google&utm_medium=cpc&utm_campaign=<ag>`

### Ad Group 1: Local PC & NAS Plain MP4 Backup *(Activate only if Ring confirms PC/NAS companion)*
- **Keywords (Exact & Phrase):**
  - `[backup ring camera to nas]`, `"backup ring camera to nas"`
  - `[save ring videos to synology]`, `"save ring videos to synology"`
  - `[ring camera local storage pc]`, `"ring camera backup to pc"`
  - `[auto download ring clips to computer]`, `"ring video backup to local drive"`
- **RSA Headlines (≤30 chars each):**
  1. `Own Your Ring Footage` (21)
  2. `Auto-Save Ring Clips to PC` (26)
  3. `Ring Backup to NAS & Drive` (26)
  4. `Plain MP4s. No 180-Day Limit` (28)
  5. `Keep Ring Clips Forever` (23)
  6. `$2.99/Camera/Mo via Ring` (24)
  7. `Compatible With Ring Cameras` (28)
  8. `Available in Ring Appstore` (26)
  9. `Zero Video on Our Servers` (25)
  10. `Your Files Stay Yours` (21)
- **RSA Descriptions (≤90 chars each):**
  1. `New Ring clips save automatically as plain MP4s to your PC, NAS, and Google Drive.` (82)
  2. `Keep copies past Ring's 180-day limit. Search clips & export incident ZIPs in one click.` (88)
  3. `$2.99/camera/month billed by Ring. No free trial. Forward-only from today; no E2EE.` (83)
  4. `Files stay on your drive even if you cancel in Ring My Apps. Honest gap logs included.` (86)

### Ad Group 2: Automatic Google Drive & 180-Day Ownership
- **Keywords (Exact & Phrase):**
  - `[auto backup ring videos to google drive]`, `"backup ring videos to google drive"`
  - `[backup ring videos automatically]`, `"save ring videos automatically"`
  - `[ring 180 day video backup]`, `"keep ring videos past 180 days"`
  - `[save ring videos permanently]`, `"own ring camera footage"`
- **RSA Headlines (≤30 chars each):**
  1. `Own Your Ring Footage` (21)
  2. `Your Copies Don't Expire` (24)
  3. `Auto-Backup Ring to Drive` (25)
  4. `New Clips Save Themselves` (25)
  5. `Beat Ring's 180-Day Limit` (25)
  6. `$2.99/Camera/Month` (18)
  7. `Plain MP4s You Control` (22)
  8. `Compatible With Ring Cameras` (28)
  9. `Available in Ring Appstore` (26)
  10. `Search Archive + Gap Logs` (25)
- **RSA Descriptions (≤90 chars each):**
  1. `Automatically save every new Ring motion & doorbell clip as plain MP4s to Google Drive.` (87)
  2. `Your copies never expire after 180 days and stay yours even if you cancel in Ring.` (82)
  3. `$2.99/camera/mo via Ring Appstore. No free trial. Forward-only; excludes E2EE/TAKE.` (83)
  4. `Includes searchable archive, honest gap logs when cameras go offline, & 1-click ZIPs.` (85)

### Ad Group 3: Multi-Camera Households, Landlords & Incident Downloads
- **Keywords (Exact & Phrase):**
  - `[ring camera backup for landlords]`, `"ring camera backup for landlords"`
  - `[airbnb ring camera backup]`, `"short term rental ring backup"`
  - `[ring video incident folder]`, `"organize ring videos for insurance"`
  - `[export multiple ring clips]`, `"backup multiple ring cameras"`
- **RSA Headlines (≤30 chars each):**
  1. `Whole Incident in One ZIP` (25)
  2. `Multi-Cam Ring Video Backup` (27)
  3. `Own Your Ring Footage` (21)
  4. `Ring Backup for Landlords` (25)
  5. `Plain MP4s + One-Page Log` (25)
  6. `$2.99/Camera/Month` (18)
  7. `Your Copies Don't Expire` (24)
  8. `Honest Camera Gap Logs` (22)
  9. `Available in Ring Appstore` (26)
  10. `Compatible With Ring Cameras` (28)
- **RSA Descriptions (≤90 chars each):**
  1. `Pull a full time window across all your Ring cameras into one plain MP4 incident ZIP.` (85)
  2. `Auto-save every new clip to your own drive. Built for multi-camera homes & landlords.` (85)
  3. `$2.99/camera/mo billed by Ring. Sensors free. No trial; forward-only; excludes E2EE.` (84)
  4. `Clear gap logs show offline cameras honestly. Cancel anytime in Ring My Apps.` (77)

### Campaign-Level Extensions & Mandatory Negative Keyword List
- **Sitelinks:** `Calculate Camera Price` (`/index.html#pricing`) · `See Honest Limits` (`/index.html#limits`) · `Incident ZIP Export` (`/index.html#incidents`) · `How It Works` (`/index.html#how-it-works`)
- **Callouts (≤25 chars):** `Plain MP4 Ownership` · `Zero Video on Our Servers` · `Honest Gap Logs` · `Cancel in Ring My Apps`
- **Negative Keywords (Mandatory — Prevents Day-0 Refunds & Non-Paid Trialists):**
  - *Retroactive recovery traps:* `recover`, `restore`, `deleted`, `lost`, `old videos`, `past`, `expired`, `history`, `download all`, `bulk download`, `lapsed`, `missing yesterday`, `retrieve`
  - *Non-paid / trial / hardware shoppers:* `free`, `free trial`, `without subscription`, `no subscription`, `no plan`, `cancel ring`, `bypass`, `hack`, `cheap`, `discount`, `coupon`, `setup`, `install`, `wiring`, `battery`, `chime`, `doorbell review`, `price of ring`, `login`, `app down`, `customer service`
  - *Other camera brands:* `wyze`, `arlo`, `blink`, `eufy`, `nest`, `google home`, `reolink`, `ubiquiti`, `unifi`, `simplisafe`

---

## 4. Meta Ads Kit (`$200` Budget — Warm Retargeting ONLY, Stage PAUSED)

**Strict Eligibility & Privacy Rules:**
- **Zero cold prospecting.** Activate ONLY once `everkeep.app` accumulates **≥500 consented website visitors** (30-day custom audience of visitors to `/#pricing` or `/#incidents` who did not click through to Ring Appstore).
- **Zero Ring API data (`Content Policy §4.1.2`):** Marketing website pixel with user consent only. Never upload Ring customer lists, device counts, or API events.
- **Geo:** United States · **Optimization:** Landing Page Views / Outbound Clicks · **Frequency Cap:** ≤2 impressions / 7 days.

### Retargeting Creative A — 180-Day Expiry vs. Ownership
- **Visual Direction (Design Board v2):** Crisp white 1080×1080 card (`#ffffff` / `#f4f6f4`), black headline *"Your copies don't expire."*, dashed amber 180-day divider line, green dot `"Day 245 · Still on your drive"`, unmodified Ring Appstore badge in subordinate corner (≥200px @2x, ≥1/4 height margin) at launch.
- **Primary Text:**
  > Ring deletes cloud recordings after up to 180 days. Everkeep automatically saves every new Ring motion and doorbell clip as plain MP4 files to your own Windows PC, NAS, and Google Drive — with zero video library on our servers.
  >
  > $2.99/camera/month billed through Ring. No free trial, cancel anytime in Ring My Apps, and keep every file you already saved. (Forward-only from the day you link; encrypted E2EE/TAKE cameras excluded.)
- **Headline (≤40 chars):** `Own your Ring footage forever` (29)
- **Description:** `$2.99/cam/mo in the Ring Appstore`
- **CTA Button:** `Learn More` → `https://everkeep.app/?utm_source=meta&utm_medium=paid_social&utm_campaign=retarget_lp_warm_us&utm_content=angle_180d_v1#pricing`

### Retargeting Creative B — Incident ZIP & Honest Gap Logs
- **Visual Direction:** Clean multi-camera timeline bar (green saved blocks + 1 amber hatched gap block `"Garage offline, 1:40–1:55 PM"`) + file list `Incident_2027-03-14.zip`.
- **Primary Text:**
  > Need three camera angles from a one-hour window for an insurance claim or landlord report? Everkeep automatically saves new Ring clips to your own drive and lets you export the whole incident in one ZIP — including an honest log of any camera gaps.
  >
  > $2.99 per camera, per month via Native Ring Billing. Sensors free. No free trial; forward-only; excludes E2EE/TAKE cameras.
- **Headline (≤40 chars):** `The whole incident in one download` (34)
- **Description:** `Plain MP4s + honest gap log`
- **CTA Button:** `Learn More` → `https://everkeep.app/?utm_source=meta&utm_medium=paid_social&utm_campaign=retarget_lp_warm_us&utm_content=angle_incident_v1#incidents`

### Retargeting Creative C — Radical Price & Limit Transparency
- **Visual Direction:** Deep forest green card (`#10352a`), large tabular `$2.99` / `per camera, per month`, crisp white lower band listing `"Before you subscribe"` limits cleanly (matching Design Board v2 Frame 5).
- **Primary Text:**
  > No hidden storage tiers. No lock-in vault. Everkeep saves every new Ring clip straight to your own PC, NAS, and Google Drive as plain MP4 files for $2.99/camera/month through the Ring Appstore.
  >
  > Full limits upfront: no free trial, forward-only starting today, audio off by default, Ring overlay retained, and E2EE/TAKE cameras excluded. Cancel anytime in Ring My Apps.
- **Headline (≤40 chars):** `$2.99/camera/mo — keep your MP4s` (32)
- **Description:** `Compatible with Ring cameras`
- **CTA Button:** `Learn More` → `https://everkeep.app/?utm_source=meta&utm_medium=paid_social&utm_campaign=retarget_lp_warm_us&utm_content=angle_price_v1#pricing`

---

## 5. Reddit Ads Kit (`$100` Optional Capped Test — Stage PAUSED)

**Activation Gate:** Run ONLY if Week 2–3 organic Reddit traction proves strong comment sentiment AND CPC stays **`< $0.60`** with CPPD **`< $9.00`**.
**Targeting:** United States · Subreddits: `r/Ring`, `r/homeautomation`, `r/smarthome`, `r/HomeSecurity`, `r/synology` · **Hard Campaign Cap:** `$100` · **Comments:** Enabled (Founder/Growth answers technical questions candidly within 4 hours).

### Promoted Post 1 — `r/Ring` & `r/HomeSecurity` (Ownership + Upfront Honesty)
- **Title:** `We built a Ring Appstore app that saves new clips as plain MP4s to your own PC/NAS & Google Drive ($2.99/cam/mo, zero server storage)`
- **Destination URL:** `https://everkeep.app/?utm_source=reddit&utm_medium=paid_social&utm_campaign=reddit_test_ring_us&utm_content=post_own_footage_v1`
- **Pinned First Comment (Transparent Limits):**
  > Answering the usual questions upfront:
  > - **Price:** `$2.99/camera/month` via Native Ring Billing (sensors free, no free trial, cancel anytime in Ring My Apps).
  > - **Storage:** Plain MP4 files in your own Google Drive and/or Windows PC/NAS folder (no port forwarding or public IP needed). Zero video library on our servers. Files stay yours if you cancel.
  > - **Limits:** Forward-only from the day you link (cannot pull old clips), cameras with Ring Video Encryption (E2EE/TAKE) cannot be backed up, audio is off by default, and clips carry Ring's standard overlay.

### Promoted Post 2 — `r/homeautomation`, `r/smarthome`, `r/synology` (Local NAS + Gap Log)
- **Title:** `Auto-backup Ring clips to your own NAS/PC folder + Google Drive without port forwarding or a cloud vault`
- **Destination URL:** `https://everkeep.app/?utm_source=reddit&utm_medium=paid_social&utm_campaign=reddit_test_ring_us&utm_content=post_local_nas_v1`

---

## 6. DRAFT Organic Community Post Templates (`DRAFT — DO NOT POST`)

> **HOLD NOTICE:** Do **NOT** publish any of these posts prior to Ring Appstore certification approval and official launch. Before approval, any participation on Reddit must be 100% non-promotional with zero mention of Everkeep or a Ring app.

### DRAFT Template 1 — `r/Ring` Launch Post
**Title:** `I built Everkeep (now in the Ring Appstore): auto-saves new Ring clips as plain MP4s to your own PC/NAS + Google Drive with gap logs and 1-click incident ZIPs`

**Body (DRAFT):**
> A lot of threads here ask for the same thing: *"I just want my Ring clips saved automatically as normal MP4s on my own drive so they don't vanish after 180 days, without paying another company to hold my video library."*
>
> We just launched **Everkeep** in the Ring Appstore to do exactly that:
> - **Own your files:** Every new motion/doorbell clip saves automatically as a plain MP4 to your Google Drive and a local folder on your Windows PC or home NAS (no router config or public IP needed). Zero video library on our servers. If you cancel, every file stays yours.
> - **Searchable archive + honest gap logs:** Filter by camera, date, and event type. If a camera goes offline or Wi-Fi drops, we log the missing window right in the timeline instead of pretending nothing was missed.
> - **1-click incident export:** Select a time window across multiple cameras and export one ZIP with numbered MP4s plus a one-page summary (including any logged gaps).
>
> **Price & Ring API limits upfront (no surprises):**
> - `$2.99/camera/month` billed through Native Ring Billing (sensors included free; cancel anytime in Ring My Apps; **no free trial**, so check the limits below before subscribing).
> - **Forward-only:** Saves new clips starting the day you link; cannot recover past or deleted clips.
> - **Encryption:** Cameras with Ring Video Encryption (TAKE or E2EE) are not accessible to Ring Appstore apps — leave those unselected so you don't pay for them.
> - **Audio & overlay:** Clips save up to 1080p without sound (audio off by default), keep Ring's standard overlay, and respect your Ring privacy zones.
>
> Link + camera price calculator: `https://everkeep.app/?utm_source=reddit&utm_medium=organic&utm_campaign=launch_community_us&utm_content=r_ring_launch_v1`
>
> Happy to answer technical questions on how the local folder sync or Ring permissions work.

### DRAFT Template 2 — `r/homeautomation` & `r/smarthome` / `r/synology` Post
**Title:** `Plain MP4 Ring backups to a local PC/NAS folder + Google Drive (no port forwarding, no hosted vault) — launched in the Ring Appstore`

**Body (DRAFT):**
> Sharing a utility we built for multi-camera Ring setups that want local file ownership without fragile scrapers or exposing a NAS to the public internet.
>
> **How it works:**
> 1. Link selected Ring cameras through the Ring Appstore (`$2.99/camera/month`, Native Ring Billing, sensors free, no free trial).
> 2. Connect Google Drive and/or install the lightweight Windows/NAS folder sync (outbound only — no port forwarding or public HTTPS endpoint required).
> 3. Every new motion/doorbell clip lands in dated folders as a standard `.mp4` you can open in Explorer, Finder, or VLC, plus a searchable timeline with explicit gap logs when a camera is offline and 1-click multi-camera incident ZIP export.
>
> **Platform caveats to know first:** Requires an active paid Ring plan, forward-only from day one, no E2EE/TAKE cameras, no audio by default, and Ring's standard overlay stays on the clip.
>
> Full details & limits: `https://everkeep.app/?utm_source=reddit&utm_medium=organic&utm_campaign=launch_community_us&utm_content=r_homeautomation_v1`

### DRAFT Template 3 — `r/HomeSecurity` & Landlord / Multi-Cam Post
**Title:** `How we made pulling multi-camera Ring footage for an incident take one click (while keeping plain MP4 backups past 180 days)`

**Body (DRAFT):**
> If you manage 3 to 8 Ring cameras across a home or rental property, two problems always show up at the worst time: Ring deletes clips after up to 180 days, and pulling a 1-hour window across three cameras means downloading files one by one.
>
> We built **Everkeep** (available in the Ring Appstore) around two simple workflows:
> 1. **Automatic own-storage backup:** Every new clip saves as a plain MP4 to your Google Drive and local PC/NAS folder — zero video stored on our servers, files stay yours even if you cancel.
> 2. **Whole incident in one download:** Pick a time range across your cameras, add brief notes in your own words, and download one ZIP with every clip plus a one-page summary that honestly lists any offline camera gaps.
>
> Pricing is `$2.99/camera/month` billed via Ring (no free trial; cancel anytime in Ring My Apps; forward-only; excludes E2EE/TAKE encrypted cameras; clips save without audio and keep Ring's overlay).
>
> Calculator & full limits: `https://everkeep.app/?utm_source=reddit&utm_medium=organic&utm_campaign=launch_community_us&utm_content=r_homesecurity_v1`

---

## 7. Landing Page Deployment Hookup (No New Founder Accounts Needed)

No brand-new accounts are required beyond `docs/GROWTH_PLAN.md` Section 6. When Ring confirms Schedule §4 in writing (or at certification launch), connect the waitlist form in `docs/growth/landing-page/index.html` using the existing Phase A setup items (routed via Chief of Staff):

| Task | Exact Clickable Setup URL | Exact Setting / Value | Exact Non-Secret Output Needed Back |
|---|---|---|---|
| **Static Hosting** | [Cloudflare Pages](https://dash.cloudflare.com/) or [Vercel New Project](https://vercel.com/new) | Deploy directory: `docs/growth/landing-page/` (zero build step, zero external CDNs). | Live preview URL (kept non-public until Ring Schedule §4 confirmation or launch). |
| **Waitlist Form Endpoint** | [Resend](https://resend.com/signup) / Cloudflare Worker / [Cloudflare Dashboard](https://dash.cloudflare.com/) | Create `POST /api/waitlist` JSON endpoint accepting `{email, camera_count, storage_pref, paid_ring_standard, utm_*}` and set `data-waitlist-endpoint="https://..."` on `#waitlist-form`. | Public POST endpoint URL (no API keys in chat/HTML). |
| **Launch Flip** | [Ring Developer Console — Apps](https://developer.amazon.com/ring/console/apps) & [Badge Kit ZIP](https://m.media-amazon.com/images/G/01/AmazonKey/2026/RingAppstore3p/RingAppstore_Badge_US_EN.zip) | Switch `<body data-stage="launch">`, place unmodified Ring Appstore badge with UTM link to live listing. | Verified live US Ring Appstore listing URL. |
