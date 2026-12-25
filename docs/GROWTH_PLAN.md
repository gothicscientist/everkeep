# Everkeep Growth Engine & Paid Acquisition Plan (v3 — Locked Positioning & Pricing)

**Owner:** Growth & Paid Ads Lead  
**Active Team:** Chief of Staff (single point of contact for all Founder approvals/updates), Product & Design Lead, Core Engineer, Growth Lead. *(No separate Compliance role; Growth Lead self-enforces Ring marketing, trademark, and PR approval rules directly.)*  
**Target Outcome:** Maximize audit-proof **May 1, 2027 (11:59:59 PM ET) Monthly Recurring Revenue (MRR)** from US Ring camera owners with **2+ month old paid Ring plans**, resilient through the **May 1–15, 2027 two-week refund/cancel clawback window** ($250,000 Ring Appstore Challenge Grand Prize).  
**Total Cash Envelope:** **$3,000** (shared across paid acquisition, growth tooling, and Core Engineering infra).

**Locked Product & Pricing Baseline (Founder Decisions):**
- **Headline Positioning (LOCKED):** **"Own Your Ring Footage"** — automatic backup of new Ring clips as plain MP4s to your own **Windows PC/NAS and/or Google Drive** (permanent ownership, no expiration, zero video library stored on Everkeep servers), with **lightweight incident folders & packet export** as the built-in differentiator.
- **Primary Pricing Target (LOCKED — Plan A):** **$4.99/account/month FLAT across all cameras**, **0-day hard paywall**, pursuing Ring's `"You bill customers"` Stripe billing option (`dev_portal/billing.md`, 0% Ring fee, ~2-day Stripe settlement, full tax/refund handling via Stripe).
- **Contingency Pricing (Plan B Fallback):** If Ring declines `"You bill customers"`, fall back seamlessly to **$2.99/camera/month** via Ring Billing (`10%` Ring fee, ~30-day payout lag, $25/account contest cap at 8 cameras). All channel budgets and calculators below include both Plan A (primary) and Plan B (fallback) levers.

---

## 1. Executive Thesis: Why "$4.99 Flat — Own Your Ring Footage" Unlocks Volume

Four structural levers drive how we deploy $3,000 to clear the **100-unique-paying-account minimum** and maximize May 1 MRR:

1. **The Flat-Rate Category Wedge (Massive Hard-Paywall Advantage).**  
   Every Ring Appstore backup rival bills **per camera** (`Footage Forever` $2.99/cam, `VideoArchiver` $2.99/cam, `Vault` $1.99/cam). A 4-camera homeowner pays **$7.96–$11.96/mo** on per-camera competitors — versus **$4.99/mo total for ALL cameras** on Everkeep, while keeping plain MP4 files on their own PC, NAS, or Google Drive. This directly matches what `r/Ring` owners explicitly requested (*"automatic backup to a computer or NAS at $5 a month: Yes, that would be great!"*, PR #3) and eliminates the per-camera sticker shock that kills 0-day hard-paywall conversion.
2. **Off-Appstore Volume Is Mandatory.**  
   Per PR #3's Ring Appstore organic math (`Footage Forever` ≈ 2,480 clicks over 61 days → ~151 links at 6.09%), Ring Appstore browsing alone will not clear 100 surviving paying accounts. Direct off-Appstore US Ring owner channels must generate the vast majority of signups.
3. **Account Volume Is King Under Plan A ($4.99 Flat).**  
   - **Under Plan A ($4.99/account flat):** Every qualifying US account = **$4.99 MRR** (101 accounts clears both the 100-account and $500 MRR gates simultaneously). Our North Star metric is **Cost per Unique Paying Account (CAC)** — and targeting **multi-camera (2–8+ cam) homeowners, Synology/NAS/self-hosted users, and landlords/STR hosts** dramatically lowers CAC because their perceived savings vs. per-camera apps is 2× to 5×!
   - **Cash-Flow Bonus Under Plan A:** Unlike Ring Billing's ~30-day payout lag, direct Stripe payouts settle in ~2 business days. Early March net revenue can optionally reinforce proven winning channels in April (strictly keeping our $3,000 cash envelope as the base cap unless Chief of Staff approves reinvestment).
   - **Under Plan B Fallback ($2.99/cam Ring Billing):** Metric shifts back to dual-gate **Cost per Paid Device (CPPD)** + **≥140 unique accounts**, prioritizing 3–8 camera households right up to the $25/account contest cap.
4. **Honest Ring API Boundaries = Near-Zero Hard-Paywall Refunds.**  
   Because we charge on Day 0 (no free trial), **every expectation mismatch causes an immediate refund/clawback**:
   - **Forward-only saving:** Ring blocks pre-link clips → always say **"starts backing up new clips from today"** (NEVER target or promise *"recover deleted videos"* or *"export your past Ring history"*).
   - **TAKE / E2EE encryption pre-check:** Ring's TAKE/E2EE encryption currently makes video unreadable to all Ring Appstore apps. Disclose clearly on `everkeep.app` and the Ring listing *before* payment so encrypted-camera owners don't pay and immediately refund.
   - **Exact capture scope:** Motion & doorbell recordings only (never `"24/7"`), up to 1080p, audio off by default in MVP, Ring's permanent overlay disclosed plainly (never `"unaltered"` or `"court-ready"`).
   - **2+ month paid Ring plan filter:** Exclude new hardware buyers and 30-day Ring trialists via negative keywords (`setup`, `install`, `free`, `without subscription`, `no plan`).

```mermaid
flowchart LR
    A["Pre-Approval (ASAP)<br/>Problem-Led SEO + Footage Risk & TAKE Check<br/>(Zero Ring App Promotion)"] --> B["Waitlist Segmented by<br/>Camera Count, Storage (PC/NAS/Drive)<br/>& 2+ Mo Paid Tenure"]
    C["Launch (Mar 1, 2027)<br/>YouTube Smart-Home/NAS Creators<br/>+ High-Intent Google Search<br/>+ Reddit/NAS/Landlord Organic"] --> D["Everkeep Landing Page<br/>'Own Your Ring Footage' ($4.99 Flat)<br/>PC/NAS + Drive Demo + TAKE Pre-Check"]
    B -->|"Post-Approval Launch Email"| D
    D -->|"Ring Appstore Badge + UTM<br/>(Never 'Connect Ring')"| E["Ring Appstore Listing<br/>& Account Link Flow<br/>($4.99 Flat Stripe / $2.99 Fallback)"]
    E -->|"Day-0 Auto-Backup to<br/>Google Drive / PC / NAS"| F["Everkeep App<br/>First MP4 Saved Proof<br/>+ Weekly Ownership Digest"]
    F --> G["May 1, 2027 MRR Snapshot<br/>(11:59:59 PM ET)<br/>+ May 1-15 Clawback Defense"]
```

---

## 2. $3,000 Budget Allocation & Channel Ranking Matrix

### 2.1 Total $3,000 Cash Envelope Breakdown

*Coordinates with Core Engineering's AWS base cost (~$30–$36/mo), Drive egress cushion, and code signing (~$10/mo) via Chief of Staff. Keeps **$2,500** dedicated to direct US Ring-owner acquisition.*

| Budget Bucket | Allocation | % of Total | Purpose & Cash Discipline |
|---|---:|---:|---|
| **1. YouTube Smart-Home, Ring & NAS/Self-Hosted Creators** | **$850** | 28.3% | 5–6 targeted US micro-creators (10k–100k subs) demonstrating plain MP4 auto-backup to PC/NAS + Google Drive for **$4.99 flat across all cameras** + pinned UTM link. |
| **2. Google Search Ads (High-Intent Forward-Looking Backup)** | **$750** | 25.0% | US-only exact/phrase search targeting automatic Ring backup to PC, NAS, Synology, and Google Drive, plus permanent clip ownership and incident export. |
| **3. Landlord, STR & Multi-Cam Community / Newsletters** | **$300** | 10.0% | Targeted placements in US landlord/Airbnb newsletters + direct founder outreach where flat $4.99 pricing for 4–10 cameras is an instant no-brainer. |
| **4. Warm Retargeting (Meta + YouTube)** | **$200** | 6.7% | Strictly consented visitors to `everkeep.app` who viewed pricing/demo without completing signup (zero cold prospecting; zero Ring API data). |
| **5. Reddit, NAS & Self-Hosted Community Growth (+ Optional Test)** | **$100** | 3.3% | High-leverage organic launch in `r/Ring`, `r/synology`, `r/selfhosted`, `r/homelab`, `r/homeautomation`, `r/unRAID`, `r/DataHoarder`, `r/Landlord` + optional capped Reddit Ads test only if CPC < $0.60. |
| **6. Dynamic Scaling Reserve (Weeks 5–7)** | **$300** | 10.0% | Locked until March 22 attribution review; deployed 100% into the #1–#2 lowest-CAC winning channels. |
| **7. Growth Tooling & Shared Infra Reserve** | **$500** | 16.7% | Domain, email ESP, privacy-first analytics, demo/listing polish, plus shared cushion for Core Eng AWS/egress/code signing (reconciled via Chief of Staff). |
| **TOTAL** | **$3,000** | **100.0%** | **100% cash-funded; optional Stripe reinvestment in April only on Chief of Staff sign-off.** |

> **Kill-Switch Guardrail:** Pause any paid ad group exceeding **$15 CAC per Unique Paying Account** (Plan A) or **$10 CPPD** (Plan B fallback) after $75 of spend, and move remaining funds to the Dynamic Scaling Reserve.

---

### 2.2 Channel Ranking Matrix (Modeled Planning Estimates — Plan A: $4.99/Account Flat)

*All CAC, conversion, and volume figures below are **modeled planning targets** (not measured actuals). Note how **"Own Your Ring Footage (PC/NAS + Drive) — $4.99 Flat for All Cameras"** opens massive organic & creator pools (`r/synology`, `r/selfhosted`, NAS YouTubers) that backup-only per-camera apps cannot tap.*

| Rank | Channel | Budget | Est. CAC / Paid Acct | Multi-Cam Appeal | Hard-Paywall Conv. Likelihood | 2+ Mo Paid Ring Plan Match | Primary Risk & Mitigation |
|---:|---|---:|---:|---|---|---|
| **1** | **Organic Reddit, NAS, Self-Hosted & Smart-Home Communities** (`r/Ring`, `r/synology`, `r/selfhosted`, `r/homelab`, `r/unRAID`, `r/homeautomation`, `r/Landlord`) | $100 (optional ad test) | **$0 – $3** | **Extreme** (NAS/homelab & multi-cam owners hate per-cam fees and cloud lock-in) | **Very High** ($4.99 flat to local plain MP4s is the exact product `r/Ring` requested) | **Very High** | Subreddit self-promo rules → build authentic karma ASAP; post transparent, no-hype demos following each sub's rules. |
| **2** | **YouTube Smart-Home, Ring & Synology/NAS Micro-Creators** | $850 | **$8 – $16** | **Very High** (viewers see local MP4 folders + Google Drive sync live) | **High** (live proof + flat $4.99 hook overcomes 0-day paywall) | **Very High** | **10–12 business day Ring PR approval** on videos featuring a Ring app → submit Wave 1 cuts by **Feb 9–11, 2027**. |
| **3** | **Google Search Ads (Forward-Looking Own-Storage Backup)** | $750 | **$12 – $22** | **High** (owners actively searching PC/NAS/Drive Ring backup) | **High** (acute intent at exact moment of search) | **High** | Refund risk if catching *past* clip recovery queries → strict negative keywords (`recover`, `deleted`, `old`, `free`, `no plan`). |
| **4** | **Landlord, STR & Small-Business Outreach / Newsletters** | $300 | **$12 – $20** | **Extreme** (4–10 cameras for $4.99 total + incident folders for claims) | **High** (trivial business expense vs. 1 saved dispute) | **Very High** | Smaller raw volume → use high-ROI targeted newsletters + direct founder posts on BiggerPockets/LinkedIn. |
| **5** | **Warm Retargeting (Meta / YouTube)** | $200 | **$8 – $15** (incremental) | **High** (recovers demo/pricing visitors) | **Medium-High** | **High** | Ring `Content Policy §4.1.2` forbids Ring API data in ad platforms → consented LP pixel only once ≥500 visitors. |
| **—** | **Cold Meta / TikTok / Broad Display Ads** | **$0 (Excluded)** | $35 – $80+ | Low | **Very Low** (0-day paywall burns cold impulse clicks) | **Low** | **Rejected** to protect the $3,000 budget. |

---

### 2.3 Channel Execution Blueprints

#### Channel 1: Organic Reddit, NAS, Self-Hosted & Smart-Home Communities ($0 Organic + $100 Optional Test)
- **Why #1 Breakout Channel Under "$4.99 Flat + Plain Local MP4":**
  - In PR #3 research, `r/Ring` rejected `$2.99/cam` per-device apps, while specifically upvoting **automatic local PC/NAS backup around $5/month flat**.
  - Leading with **"I built an official Ring Appstore app that auto-saves your new Ring clips as plain MP4s to your own PC, NAS, or Google Drive for $4.99/mo flat (all cameras included) — with 1-click incident folders"** turns `r/Ring`, `r/synology`, `r/unRAID`, `r/selfhosted`, `r/homelab`, `r/homeautomation`, `r/smarthome`, `r/DataHoarder`, `r/Landlord`, and `r/AirBnB_Hosts` into a zero-CAC acquisition engine.
- **Execution Rules:**
  - Age clean Founder/Brand account (`u/EverkeepApp` or Founder's real account) ASAP with genuinely helpful non-promotional replies (zero Ring app mention before Ring approval!).
  - Post-approval (Mar 1+), publish candid, hype-free launch posts with screenshots of real dated MP4 folders + Incident Packet ZIP and radical honesty about Ring API limits (forward-only, TAKE/E2EE note, Ring overlay).
  - Optional $100 Reddit Ads micro-test on `r/Ring` + `r/synology` ONLY if CPC < $0.60 and tracked conversions beat Search.

#### Channel 2: YouTube Smart-Home, Ring & NAS Micro-Creators ($850)
- **Expanded Creator Pool:** Target BOTH **Ring/smart-home reviewers** AND **Synology/NAS/home-lab YouTubers** (e.g., 10k–100k US subscribers; $125–$175 per 60–90s live integration or dedicated tutorial).
- **Hook:** *"Stop letting Ring auto-delete your footage — automatically save plain MP4s to your own NAS, PC, or Google Drive for $4.99 flat across every camera you own."*
- **Wave Plan:**
  - **Wave 1 (3 creators, ~$500):** Live **Mar 1–5, 2027** (submitted to Ring PR by **Feb 9–11, 2027**).
  - **Wave 2 (2 creators, ~$350):** Live **Mar 18–25, 2027** (submitted to Ring PR by **Mar 2, 2027**), scaling Wave 1's winning angle.
- **Compliance Brief:** Ring Appstore badge in opening & closing frames, `"in the Ring Appstore"`, pinned UTM link, FTC `#ad`/`#sponsored`, no competitor hardware in the same visual frame, explicit **"starts saving new clips from today"** + **TAKE/E2EE note**.

#### Channel 3: Google Search Ads — Forward-Looking Own-Storage Backup ($750)
- **Campaign Structure (US Only, Exact & Phrase Match, Manual CPC Cap `$1.00–$1.75`):**
  - **Ad Group A — Local PC / NAS Backup (Feature ONLY once Ring confirms companion app; otherwise pause A and push B+C):** `"backup ring camera to nas"`, `"save ring videos to synology"`, `"ring camera local storage pc"`, `"auto download ring clips to computer"`, `"ring video backup to local drive"`.
  - **Ad Group B — Google Drive & Permanent Ownership:** `"auto backup ring videos to google drive"`, `"backup ring videos automatically"`, `"save ring videos permanently"`, `"ring 180 day video backup"`, `"own ring camera footage"`.
  - **Ad Group C — Multi-Cam / Landlord / Incident Folders:** `"ring camera backup for landlords"`, `"airbnb ring camera backup"`, `"organize ring video for insurance claim"`, `"ring video incident folder"`.
- **Mandatory Negative Keyword List (Protects 2+ Month Paid Tenure & Prevents Refunds):**
  - **Retroactive recovery traps:** `recover`, `restore`, `deleted`, `lost`, `old videos`, `past`, `expired`, `history`, `download all`, `bulk download`, `lapsed`.
  - **Non-paid / trial / hardware shoppers:** `free`, `without subscription`, `no subscription`, `no plan`, `cancel ring`, `bypass`, `hack`, `cheap`, `discount`, `coupon`, `setup`, `install`, `wiring`, `battery`, `chime`, `review`, `vs wyze`, `vs arlo`, `vs blink`, `vs eufy`, `login`, `app down`.
- **Ad Copy Guardrails (`dev_portal/marketing-guidelines.md`):**
  - Approved: `"Compatible with Ring Cameras"`, `"Available in the Ring Appstore"`, `"New to the Ring Appstore"`, `"Own Your Ring Footage — $4.99 Flat"`, `"Plain MP4s to Your PC, NAS or Drive"`.
  - Prohibited: `"Powered with Ring"`, `"Built with Ring"`, `"Official"`, `"Best"`, `"First"`, `"Only"`, `"Court-ready"`, `"Unaltered"`, `"24/7"`, `"Recover old clips"`, or naming/disparaging competitors.

#### Channel 4: Landlord, STR & Multi-Cam Outreach ($300)
- $200 for 2 targeted classified/sponsor slots in US landlord / Airbnb host newsletters; $100 for outreach support + organic LinkedIn & BiggerPockets posts.
- **Pitch:** *"All your properties' Ring cameras backed up as plain MP4s to your own Drive or PC — plus 1-click incident folders for damage/insurance claims — for $4.99/month total, not per camera."*

#### Channel 5: Warm Retargeting — Meta & YouTube ($200)
- Activates once `everkeep.app` hits ≥500 consented visitors. Retargets LP visitors who viewed the folder/packet preview or pricing comparison.
- **Privacy Firewall (`Content Policy §4.1.2`):** Marketing LP pixel only with user consent; zero Ring API/device data ever touches Meta or Google ad networks.

---

### 2.4 Modeled Unit Economics & Scenarios (Plan A vs. Plan B Fallback)

*All numbers below are **modeled planning targets** assuming **$2,500** deployable acquisition cash and **85% net retention** through May 1 + May 15 clawback.*

#### Plan A (Primary — Locked Target): `$4.99/account/month` Flat via Stripe ("You bill customers")

| Scenario | Blended Paid CAC / Acct | Paid Accts Acquired | Organic (Reddit/NAS/Waitlist) Accts | Surviving Accts on May 1 (85% Net) | 100-Acct & $500 Gate | Est. May 1 Gross MRR (@ $4.99 flat) |
|---|---:|---:|---:|---:|---|---:|
| **Conservative** | $18.00 | 139 | 60 | **169** | **Pass (+69 accts)** | **$843** |
| **Base Target** | $12.50 | 200 | 150 | **298** | **Strong Pass (+198)** | **$1,487** |
| **Stretch (Reddit/NAS Viral Hit)** | $9.00 | 278 | 300 | **491** | **Prize Contender** | **$2,450** |

*Note: Under Plan A, if March Stripe payouts (~$600–$1,000 net settling within 2 business days) are approved by Chief of Staff for April reinvestment into a proven <$10 CAC channel, May 1 accounts can compound by an additional +60 to +100 accounts.*

#### Plan B (Contingency Fallback — Only if Ring Declines External Billing): `$2.99/camera/month` via Ring Billing

| Scenario | Blended Paid CAC / Acct | Paid + Organic Accts | Surviving Accts (85% Net) | Avg. Counted Cams / Acct (Cap 8) | Est. May 1 Counted Gross MRR |
|---|---:|---:|---:|---:|---:|
| **Conservative** | $22.00 | 145 | **123** | 2.6 | **$956** |
| **Base Target** | $15.00 | 240 | **204** | 3.2 | **$1,952** |
| **Stretch** | $11.50 | 330 | **281** | 3.8 | **$3,193** |

---

## 3. Compliant Pre-Launch Waitlist & Content Strategy (ASAP → Ring Approval)

### 3.1 Self-Enforced Ring Marketing & Compliance Checklist (Verified via `ring-appstore-knowledge` MCP)

Because there is no separate Compliance Lead, Growth Lead enforces these hard Ring rules directly before shipping any page, ad, email, or creator brief:

- [ ] **Pre-Approval Silence (`Ring Appstore Schedule §4`):** ZERO public promotion, listing links, badges, or "Coming soon to Ring Appstore" claims before Ring approves Everkeep.
- [ ] **10–12 Business Day PR Approval (`marketing-guidelines.md`):** Submit every video featuring Everkeep + a Ring device (our hero/setup video + sponsored YouTube creator videos) and any Ring-focused press release to `rbks-pr-team@amazon.com` + primary Ring contact **10–12 business days** before publishing.
- [ ] **Trademarks (`Program Requirements §3`):** Zero `"Ring"` or `"Amazon"` in app name, plan name, domain name, or logo.
- [ ] **Copy Rules (`marketing-guidelines.md`):** Say `"in the Ring Appstore"` (never `"on"`), spell out `"Ring Appstore"`, allowed phrases `"Compatible with Ring cameras"` / `"New to the Ring Appstore"` (first 3 months); NEVER say `"with Ring"` implying endorsement, `"associate"`, `"best"`, `"first"`, `"only"`, Ring stats/exec quotes, or disparage competitors.
- [ ] **Badge & Visual Rules:** Exactly 1 unmodified Ring Appstore badge per layout/video (opening & closing video frames; ≥100px 1× / 200px 2×; ≥1/4 height margin; linked with UTMs). Official `ring.com/press` device renders only; zero competitor products in the same frame.
- [ ] **Ad-Data Privacy Firewall (`Content Policy §4.1.2`):** Zero Ring camera/device/API data ever sent to Google, Meta, Reddit, or third-party ad networks.
- [ ] **Truthful API Scope:** Always state **"starts backing up new clips from today"**, **motion/doorbell clips only**, **TAKE/E2EE encryption limit**, **no audio by default in MVP**, and **plain MP4s carry Ring's standard overlay**.

### 3.2 Compliant Problem-Led Waitlist (Launch ASAP — Zero Ring App Mention)

1. **Neutral Pre-Approval Positioning (`everkeep.app`):**
   > *"Own your security camera footage forever. Automatically save new clips as plain MP4s to your own PC, NAS, or Google Drive — with 1-click incident folders whenever something happens."*
2. **Interactive Lead Magnet: "Own-Your-Footage Readiness Check"** (5 fast questions):
   - *How many security cameras do you run?* (`1`, `2–3`, `4–8`, `9+`)
   - *Where do you want your plain MP4 backups stored?* (`Windows PC`, `NAS / Synology / unRAID`, `Google Drive`, `Both local + Drive`)
   - *How long have you paid for cloud camera storage?* (`Under 2 months`, `2–12 months`, `1+ year`, `No paid plan` → tags **2+ month paid tenure**!)
   - *Which camera platform(s) do you use?* (Multi-select: Ring, Nest, Arlo, Wyze, Eufy → identifies Ring owners without promoting an unapproved Ring app!)
   - *Is end-to-end / zero-knowledge encryption (e.g., Ring TAKE or E2EE) turned on?* (`Yes`, `No`, `Not sure` → screens TAKE compatibility early!)
   - **Reward:** Downloadable **Sample Plain-MP4 Folder Layout + Incident Packet ZIP Preview** + launch notification opt-in.
3. **Problem-Led SEO Content (Ship ASAP to warm domain & Google Ads Quality Score):**
   - *How to Automatically Back Up Cloud Security Camera Clips to a Synology NAS or PC (Plain MP4s)*
   - *Why Cloud Camera Subscriptions Auto-Delete Your Footage — And How to Own Permanent Copies*
   - *Google Drive vs. Local PC/NAS Backup for Home Security Cameras (Cost & Privacy Guide)*
   - *How to Package Security Camera Clips Into an Organized Incident Folder for Insurance or Police*
4. **Beta Rollout (Up to 10 Real Users, `dev_portal/publish.md`):** Immediately upon certification approval, invite up to **10 qualified US Ring owners** (mix of PC/NAS + Google Drive users) via Ring's Beta Enrollment URL to validate real checkout, plain MP4 backup speed, and gather genuine launch testimonials (zero reimbursement schemes or fake accounts).

### 3.3 Hard External Milestone Calendar (Zero Artificial Internal Dates)

Internal tasks run **ASAP** in dependency order. Track ONLY hard external Ring competition milestones:

| Hard External Milestone | Date (2027) | Required Growth Action |
|---|---|---|
| **Ring PR Approval Cutoff (Mar 1 Launch Videos)** | **Tue–Thu, Feb 9–11, 2027** *(12 business days before Mar 1, accounting for Presidents' Day Feb 15)* | Submit Everkeep hero/setup video + Wave 1 YouTube creator cuts (+ optional press release) to `rbks-pr-team@amazon.com` and primary Ring contact. |
| **Ring Recommended Submission Deadline** | **Mon, Feb 15, 2027** | Listing copy, screenshots, privacy/deletion URLs, and 30s walkthrough video finalized with Product & Core Eng. |
| **Ring PR Cutoff (Wave 2 Creator Videos)** | **Tue, Mar 2, 2027** | Submit Wave 2 YouTube creator cuts for Mar 18–23 release. |
| **Official Public Launch (US Nationwide)** | **Mon, Mar 1, 2027** | Flip `everkeep.app` to approved `"Own Your Ring Footage — Now available in the Ring Appstore"` copy + official badge/UTMs; fire segmented waitlist blast; start Search, organic Reddit/NAS launch, and Wave 1 creators. |
| **Cold Paid Acquisition Cutoff** | **Sun, Apr 25, 2027** | Pause cold paid ads to prevent late buyer's remorse before the clawback window. |
| **Challenge MRR Snapshot** | **Sat, May 1, 2027 (11:59:59 PM ET)** | Final audit-proof active paid accounts (≥100) and MRR. |
| **Post-Snapshot Clawback Window** | **Sun, May 2 – Sat, May 15, 2027** | Zero non-critical deploys; white-glove support & pre-renewal ownership digests to defend every account. |

---

## 4. Landing Page & Ring Appstore Listing CRO (Hard-Paywall Architecture)

1. **Above-the-Fold Hero ("Own Your Ring Footage"):**
   - Headline: **"Own Your Ring Footage Forever — $4.99/mo Flat for All Your Cameras."** *(Auto-switches to "$2.99/camera/mo" if Plan B fallback triggers.)*
   - Subhead: *"Automatically save every new Ring clip as a plain MP4 to your Windows PC, NAS, or Google Drive. Zero video stored on our servers. Built-in 1-click incident folders when you need to share with an insurer, landlord, or police."*
   - Visual: Side-by-side clean folder view (`2027-03-14 / Front-Door_14-15.mp4` playing offline with no Everkeep app required) + 1-click downloadable Sample Incident Packet ZIP.
2. **Flat-Rate Value Contrast (Without Disparaging Named Rivals):**
   - Interactive calculator: *"Got 4 Ring cameras? Per-camera backup services add up fast. Everkeep is one flat $4.99/month for your entire account — sensors included, cancel anytime."* (Zero competitor brand names or disparagement per `marketing-guidelines.md`.)
3. **Honest Pre-Checkout Compatibility Box (Zero Refund Surprises):**
   - *"Starts backing up new motion & doorbell clips from today. Requires an active paid Ring plan and standard Ring cloud storage (cameras with TAKE / End-to-End Encryption are not yet supported by Ring Appstore apps). Audio is off by default; clips include Ring's standard overlay."*
4. **Correct Ring Handoff:** Never show a `"Connect Ring"` button on `everkeep.app`. Link via the official **Ring Appstore badge** + UTM parameters directly to our Ring Appstore listing (for one-way passwordless linking; if `"You bill customers"` Stripe checkout runs immediately after Ring account link, show exact 3-step visual flow so zero users are surprised by the Stripe payment step!).

---

## 5. March 1 – April 25 MRR Sprint & May 1–15 Anti-Clawback Playbook

### 5.1 Sprint Execution Cadence (2027 Verified Dates)

| Sprint Phase | Dates (2027) | Budget Deployed | Execution Focus | Target Gate |
|---|---|---:|---|---|
| **Phase 1: Launch Shockwave** | **Mon Mar 1 – Sun Mar 14** (Weeks 1–2) | ~$725 ($500 Wave 1 Creators + $225 Search) | Full US Rollout live. Fire segmented waitlist blast (non-TAKE 2+ mo Ring owners first). Launch organic posts in `r/Ring`, `r/synology`, `r/selfhosted`, `r/homeautomation`, `r/Landlord`. Wave 1 creators publish Mar 1–5. Start Google Search ($16/day). Daily real-time Stripe/webhook + UTM audit. | LP→Store CTR ≥18%; Link→Paid conversion monitored daily; fix any onboarding friction within 24h. |
| **Phase 2: Channel Pruning & Outreach Blitz** | **Mon Mar 15 – Sun Mar 28** (Weeks 3–4) | ~$750 ($350 Wave 2 Creators + $200 Search + $200 Landlord/STR) | **Mar 18 Kill-Switch:** Cut any keyword/ad group with CAC > $15 (Plan A) or CPPD > $10 (Plan B). Wave 2 creators go live (Mar 18–23). Landlord/STR newsletters & BiggerPockets/LinkedIn blitz. Activate warm retargeting once LP ≥500 consented visitors. Monitor Mar 1 cohort renewals (Mar 25–31). | Month-1 retention ≥85%; pace past **120+ unique paid accounts** by Mar 28. |
| **Phase 3: Peak Scale & Reserve Deployment** | **Mon Mar 29 – Sun Apr 11** (Weeks 5–6) | ~$725 ($225 Search + $100 Landlord/STR + $100 Retargeting + $300 Reserve) | Deploy **$300 Dynamic Scaling Reserve** into the #1–#2 lowest-CAC channels (plus any Chief-of-Staff-approved Stripe reinvestment under Plan A). Publish follow-up organic case study ("How 1,000+ Ring clips stay backed up on a home NAS/Drive"). | Pass **200+ unique paid accounts** (strong cushion above 100-account floor). |
| **Phase 4: High-Intent Finish & Cutoff** | **Mon Apr 12 – Sun Apr 25** (Weeks 7–8) | ~$300 ($100 Search + $100 Retargeting + $100 Reddit/Re-engagement) | Final high-intent Search + warm retargeting + waitlist non-converter follow-up (never mention the contest or May 1 deadline). **Sun Apr 25: Pause all cold paid spend** so late impulse signups don't cause May 1–15 refunds. | Maximize clean, activated accounts saving real MP4s before snapshot. |
| **Phase 5: Snapshot & Clawback Lockdown** | **Mon Apr 26 – Sat May 15+** | **$0 Paid Ads** | Release freeze on non-critical changes. 4-hour support response SLA. Proactive sync-health checks and Day-25 pre-renewal ownership summaries for every April subscriber. Reconcile final May 1 + May 15 ledger across Stripe + Ring Reports. | **≥90% retention** through May 15; **<2% refund/clawback rate**; 100% audit-proof ledger. |

### 5.2 Retention & Anti-Clawback Defense (Mapped to Ring's 7 Cancellation Reasons)

| Cancellation Risk (`dev_portal/reports.md`) | Everkeep Proactive Defense |
|---|---|
| **Reliability** (*missed events / lost connection*) | Silent background OAuth refresh; real-time sync monitor for Google Drive / PC companion failures; always-visible health line (*"Last MP4 saved 8 min ago"*); 4-hour human support intervention. |
| **Accuracy** (*not accurate enough*) | Plain MP4 files verified with file size + SHA-256 checksums; honest gap logs (*"NOT SAVED: camera offline"*); human-readable Ring camera names. |
| **Redundancy** (*Ring already does this*) | Weekly Ownership Digest highlights what Ring does **not** do: **permanent plain MP4 copies on your own PC/NAS/Drive** that never expire + 1-click incident folders. |
| **Engagement** (*didn't use it enough*) | Proactive **Weekly Ownership Digest** (*"142 new Ring clips (1.1 GB) saved to your PC/Drive this week — 100% owned by you"*), strictly ≤1 routine email/day with granular opt-down & 1-click CAN-SPAM unsubscribe (`ux-design-guide.md`). |
| **Price vs. value** (*too expensive*) | Flat **$4.99/mo for all cameras** beats per-camera alternatives effortlessly; **Day-25 Pre-Renewal Receipt** (5 days before renewal) recaps total clips & GB safely owned. |
| **Setup friction** (*hard to set up*) | Passwordless Ring linking, 2-tap mobile Google Drive backup first (PC/NAS setup right after with simple 1-click installer + short code), **Day-0 "First MP4 Saved" confirmation**, and automated 2-hour rescue help email if 0 clips saved. |
| **TAKE / E2EE Surprise** | Pre-checkout TAKE warning + instant in-app **"Not being saved (encrypted)"** badge with neutral guidance + <4h support via `support@everkeep.app`. |
| **Cascading Cancellation** | Exclude Ring trialists in acquisition; if Ring plan lapses, show clear guidance directing the user to reactivate in the Ring app. |

### 5.3 Audit-Proof Attribution & Billing Reconciliation (Critical Under Plan A Stripe Billing)

Ring weekly reports (`dev_portal/reports.md`) publish **Thursday 10 PM PST** (5-day lag) and do not show external Stripe transaction details if using `"You bill customers"`. Therefore:
1. **Unified Real-Time Ledger:** Strict UTM taxonomy across every link (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`) + privacy-first LP funnel analytics + live **Stripe subscription webhooks** (Plan A) or **Ring `subscription_activated` webhooks + daily Subscriptions API snapshots** (Plan B), mapping each Stripe/Ring subscription cleanly to its Ring directed account ID, status, start date, renewal date, and zero-refund/chargeback state.
2. **Optional 1-Click Attribution Prompt:** Inside Everkeep onboarding (*"How did you find Everkeep?"* — Reddit / YouTube / Google Search / Ring Appstore / Landlord group / Friend) to close mobile redirect attribution gaps.
3. **Challenge Audit Readiness Package:** Archive weekly Ring Developer Portal PDFs (`ring-appstore-report-week-of-<yyyy-mm-dd>.pdf`), Stripe payout/subscription/refund exports, marketing invoices, creator agreements, and Ring PR approval emails (zero fake accounts, bots, or reimbursed subscriptions).

---

## 6. Setup Requests Routed via Chief of Staff (ASAP vs. Pre-Launch vs. Launch)

*All Founder setup items route exclusively through **Chief of Staff** (`agent-6fd6c73e-8281-4a1b-a43f-c82220e42d5e`), sequenced by dependency with zero artificial internal dates.*

### Phase A: Needed ASAP (Unblocks Pre-Launch Site, Waitlist & Certification Prep)

| # | Item | Specific Tool / Account | Why Needed ASAP | Est. Cost | Key Note |
|---:|---|---|---|---:|---|
| **1** | **Primary Domain & DNS** | Cloudflare Registrar (neutral name, e.g., `everkeep.app`) | Shared with Core Eng (PR #2) for pre-launch site, Ring OAuth URLs, privacy/deletion pages, and email DNS (SPF/DKIM/DMARC). | ~$12–$20/yr | Zero `"Ring"` or `"Amazon"` in domain (`Program Requirements §3`). |
| **2** | **Branded Email Inboxes** | Google Workspace / Cloudflare Routing (`support@`, `privacy@`, `abuse@`, `partners@`) | Ring Appstore support contact, Ring PR submissions, and YouTube creator outreach. | $0–$7/mo | Configure SPF/DKIM/DMARC before sending waitlist emails. |
| **3** | **Billing Account Setup (Plan A + Plan B Ready)** | **Stripe Standard Account** (for `"You bill customers"` $4.99/account flat + Stripe Tax) **AND** Ring Portal W-9 / Stripe Connect ready as fallback | Required before certification; Ring reviews `"You bill customers"` apps (`dev_portal/billing.md`). | $0 setup (~2.9% + $0.30/txn) | Confirm Ring approval of `"You bill customers"` early; keep Plan B (`$2.99/cam`) ready only if declined. |
| **4** | **Landing Page Hosting** | Cloudflare Pages or Vercel | Hosts pre-launch problem-led site, Readiness & TAKE Check quiz, Sample MP4/Incident Packet preview, and SEO guides. | $0 (Free tier) | Fast edge HTTPS; zero server ops. |
| **5** | **Privacy-First Web Analytics** | PostHog (Free tier) or Plausible | Tracks LP funnel, quiz segmentation, and UTM clicks without Ring API data leakage. | $0–$9/mo | Strictly isolated from Ring API data (`Content Policy §4.1.2`). |
| **6** | **Email ESP** | Resend (Free/Pro), Loops/Brevo, or AWS SES (coordinated with Core Eng) | Waitlist capture + Day-0 / Weekly / Day-25 ownership digests with 1-click CAN-SPAM opt-out & opt-down preferences. | $0–$20/mo | Enforce ≤1 routine email/day (`ux-design-guide.md`). |
| **7** | **Brand Reddit Account** | Reddit (`u/EverkeepApp` or Founder's account) | Build authentic non-promotional karma in `r/Ring`, `r/synology`, `r/selfhosted`, `r/homeautomation` ASAP before March 1. | $0 | Zero Ring app promotion before Ring approval. |

### Phase B: Needed Pre-Launch (Prior to Feb 9–11 PR Cutoff & Mar 1 Launch)

| # | Item | Specific Tool / Account | Why Needed Pre-Launch | Est. Cost | Hard External Dependency |
|---:|---|---|---|---:|---|
| **8** | **Ring PR Approval Thread** | Email to primary Ring contact + `rbks-pr-team@amazon.com` | Mandatory **10–12 business day** approval for hero/setup video and Wave 1 YouTube creator videos. | $0 | Submit no later than **Feb 9–11, 2027** for Mar 1 launch. |
| **9** | **Official Ring Creative Kit** | Ring Developer Portal (`RingAppstore_Badge_US_EN.zip`) + `ring.com/press` renders | Required for compliant LP badge, video frames, and creator kits. | $0 | Needed before video editing / Feb 9–11 submission. |
| **10** | **Google Ads Account** | Google Ads (US billing + Advertiser Verification) | Verification takes 3–7 business days; pre-stage campaigns **PAUSED** for instant Mar 1 launch. | $0 setup ($750 spend) | Keep all Ring-mentioning campaigns paused until approval + Mar 1. |
| **11** | **Meta Business Manager** | Meta Business Suite (warm LP retargeting only) | Account verification + LP pixel QA on `everkeep.app` only. | $0 setup ($200 spend) | Marketing site pixel only; zero Ring API data. |
| **12** | **Creator Payout Method** | 1-page creator brief/agreement + PayPal/ACH/Stripe | Auditable invoices for Wave 1 & Wave 2 micro-creators. | Within $850 creator budget | Contract requires Ring PR approval + FTC disclosure. |

### Phase C: Launch Activation (Mar 1, 2027)

| # | Item | Action Required |
|---:|---|---|
| **13** | **Production Ring Appstore URL** | Pull live URL from `Publish → View in Appstore` and bind UTMs across LP, emails, ads, and creators. |
| **14** | **Ring Weekly Reports + Stripe Reconciliation** | Confirm `Reports` tab is active (`Administrator`/`Developer` role) and reconcile weekly PDFs + Stripe exports every Friday. |
| **15** | **Optional Reddit Ads Account** | Activate only if Week 2–3 organic traction justifies a capped $100 test. |
