# Everkeep Growth Engine & Paid Acquisition Plan (v5 — Native Ring Billing)

**Owner:** Growth & Paid Ads Lead  
**Active Team:** Chief of Staff (single point of contact for all Founder approvals, requests, and updates), Product & Design Lead, Core Engineer, Growth Lead.  
**Target Outcome:** Maximize audit-proof **May 1, 2027 (11:59:59 PM ET) Monthly Recurring Revenue (MRR)** from US Ring camera owners with **2+ month old paid Ring plans**, resilient through the **May 2–15, 2027 two-week refund/cancel clawback window** ($250,000 Ring Appstore Challenge Grand Prize).  
**Total Cash Envelope:** **$3,000** (shared across paid acquisition, growth tooling, and Core Engineering infrastructure).

**Locked Product & Pricing Baseline:**
- **Product Positioning (LOCKED):** **"Own Your Ring Footage"** — automatic backup of every new Ring clip as plain MP4 files to the customer's own **Windows PC/NAS and Google Drive** (permanent ownership, no expiration, zero video library stored on Everkeep servers, files stay usable even if they cancel), with searchable archive and **lightweight incident folders & honest gap logs** as the built-in differentiator.
- **Billing Model (LOCKED):** **Native Ring Billing (`"Ring bills customers"`)**, **per-device (camera/doorbell) monthly**, **0-day hard paywall**, priced **up to `$3.99/device/month`** (modeled at **`$2.99` and `$3.99/device/month`**; sensors included free; single fixed USD monthly plan; `10%` Ring fee; Ring handles checkout, US sales tax, refunds, and Ring My Apps cancellations; payouts settle ~30 days post-sale via Stripe Connect; price locks on Submit and changes take 45+ days).
- **Contest Qualification & Cap (`ring.com/appchallenge`):** Minimum **100 unique paying accounts AND $500 MRR**, with **$25/month per-account Contest MRR cap**:
  - At **`$2.99/device/month`**: 100 typical accounts (~2.54 cams) = ~$755 MRR; **$25 cap hits at 8 cameras** ($23.92/mo; 9th camera hits $25 cap).
  - At **`$3.99/device/month`**: 100 typical accounts (~2.54 cams) = ~$978 MRR; **$25 cap hits at 6 cameras** ($23.94/mo; 7th camera hits $25 cap).

---

## 1. Executive Thesis: Cost per Paid Device + Multi-Camera Households (2–6 Cams)

Four structural mechanics dictate how we deploy $3,000 under Native Ring Billing and a 0-day hard paywall:

1. **North-Star Metric = Cost per Paid Device (CPPD) + ≥100 Unique Paying Accounts Floor.**  
   Under per-device Native Ring Billing, **multi-camera Ring households (2–6 cameras) and landlords/STR hosts (up to 6–8 cameras)** are our highest-leverage acquisition target:
   - Acquiring **one 4-camera homeowner or 6-camera landlord** generates **4× to 6× the MRR** of a 1-doorbell owner (`$15.96–$23.94/mo` at `$3.99/dev` or `$11.96–$17.94/mo` at `$2.99/dev`) for roughly the same household CAC!
   - At both `$2.99` and `$3.99/device/month`, 100 typical accounts already clear $500 MRR easily — meaning **100 surviving unique paying accounts** is the hard qualifying floor (operational target: **≥140 gross paying accounts** pre-snapshot to clear May 2–15 clawback with margin), while **average cameras per account (2–6+)** is the Grand Prize multiplier right up to the $25/account cap!
   - **Zero-CAC Expansion Lever:** Prompting existing 1–2 camera subscribers who have uncovered Ring cameras to protect all their cameras in Ring My Apps increases counted MRR per account at $0 incremental CAC.
2. **Off-Appstore Acquisition Is Mandatory.**  
   Per PR #3's Ring Appstore benchmark (`Footage Forever`: 1,219 clicks / 30 days ≈ 2,480 clicks over our 61-day sprint → ~151 linked accounts at 6.09%), **~78% of linked accounts would have to pay** just to survive at 100 accounts. Ring Appstore discovery is incremental upside; **direct off-Appstore US Ring owner channels must carry the sprint**.
3. **Why "Own Your Ring Footage" Wins at `$2.99–$3.99/Device` Under a 0-Day Paywall.**  
   To justify `$2.99–$3.99/device/month` beside `Vault` ($1.99/dev) and `Footage Forever` / `VideoArchiver` ($2.99/dev) with **no free trial**, every landing page, ad, and creator demo must highlight our concrete, visible value stack:
   - **Plain MP4 files on your own Windows PC or NAS** (no router setup or public IP needed) **AND Google Drive simultaneously** — files stay yours forever even if you cancel.
   - **Zero video library stored on Everkeep servers.**
   - **Built-in searchable archive, honest gap logs, and 1-click incident folders/ZIP export** for insurers, landlords, or police.
   - **Radical honesty about Ring API limits (kills Day-0 refunds):** Forward-only backup (*"saves every new Ring clip starting today"* — NEVER promise recovering past clips), clear pre-checkout **TAKE / E2EE encryption disclosure**, areas hidden by a customer's Ring privacy zones remain hidden in saved clips (per Ring preflight check UX-20; to confirm with a staging test clip), motion/doorbell clips only (never `"24/7"`), up to 1080p, audio off by default, and Ring's standard overlay disclosed plainly (never `"unaltered"`, `"tamper-proof"`, or `"court-ready"`).
4. **2+ Month Paid Ring Tenure Filter & 30-Day Payout Lag.**  
   Contest qualifying MRR requires US Ring owners with **2+ month old paid Ring plans**, and Ring's **cascading cancellation** (`dev_portal/ux-design-guide.md`) auto-deactivates Everkeep if a customer cancels their Ring plan. Exclude new hardware buyers and 30-day Ring trialists via strict negative keywords. Because Ring settles payouts **~30 days after sale** via Stripe Connect (`ring-appstore-schedule.md §6.d`), March revenue cannot fund March ads and April revenue arrives too late for April spend — the **$3,000 cash pool must self-fund the entire sprint**.

```mermaid
flowchart LR
    A["Pre-Approval (Staged Privately)<br/>Draft SEO, Sample MP4 Folder & Quiz<br/>(HOLD Live Waitlist Ads Until Ring<br/>Confirms Schedule §4 in Writing)"] --> B["Written Ring Confirmation<br/>OR Post-Certification Launch"]
    C["Launch (Mar 1, 2027)<br/>YouTube Smart-Home/NAS Creators<br/>+ High-Intent Google Search<br/>+ Landlord/STR & Reddit/NAS Organic"] --> D["Everkeep Landing Page<br/>'Own Your Ring Footage'<br/>Per-Camera Calc + Sample Folder + TAKE Note"]
    B -->|"Approved Waitlist / Launch Email"| D
    D -->|"Ring Appstore Badge + UTM<br/>(Never 'Connect Ring')"| E["Ring Appstore Listing<br/>Native Ring Billing ($2.99-$3.99/cam)<br/>Multi-Camera Selection (2-6 Cams)"]
    E -->|"Passwordless Link +<br/>Google Drive / PC / NAS Setup"| F["Everkeep App<br/>Day-0 First-MP4 Proof<br/>+ Uncovered-Camera Expansion Nudge"]
    F --> G["May 1, 2027 MRR Snapshot<br/>(11:59:59 PM ET | $25/Acct Cap)<br/>+ May 2-15 Clawback Defense"]
```

---

## 2. $3,000 Budget Allocation & Channel Ranking Matrix

### 2.1 Total $3,000 Cash Envelope Breakdown

*Coordinates with Core Engineering's AWS base cost (~$30–$36/mo), Drive egress cushion, and Windows code signing (~$10/mo) through Chief of Staff. Keeps **$2,500** dedicated to direct US Ring-owner acquisition.*

| Budget Bucket | Allocation | % of Total | Purpose & Cash Discipline |
|---|---:|---:|---|
| **1. YouTube Smart-Home, Ring & NAS/Self-Hosted Creators** | **$850** | 28.3% | 5–6 US micro-creators (10k–100k subs) demonstrating plain MP4 auto-backup to PC/NAS + Google Drive + 1-click incident folders with pinned UTM Ring Appstore links. |
| **2. Google Search Ads (High-Intent Forward-Looking Backup)** | **$750** | 25.0% | US-only exact/phrase search targeting automatic Ring backup to PC, NAS, Synology, and Google Drive, 180-day loss prevention, and landlord/insurance video documentation. |
| **3. Landlord, STR & Multi-Cam SMB Newsletters / Outreach** | **$350** | 11.7% | Targeted US landlord/Airbnb newsletters + direct founder outreach focused squarely on **3–6+ camera multi-property accounts** (highest MRR per household under $25 cap). |
| **4. Warm Retargeting (Meta + YouTube)** | **$200** | 6.7% | Strictly consented visitors to `everkeep.app` who viewed pricing/sample folder without completing Ring Appstore checkout (zero cold prospecting; zero Ring API data). |
| **5. Reddit, NAS & Self-Hosted Community Growth (+ Optional Test)** | **$100** | 3.3% | High-credibility organic launch in `r/Ring`, `r/synology`, `r/selfhosted`, `r/homelab`, `r/homeautomation`, `r/unRAID`, `r/Landlord`, `r/AirBnB_Hosts` + optional capped Reddit Ads test only if CPC < $0.60. |
| **6. Dynamic Scaling Reserve (Weeks 5–7)** | **$250** | 8.3% | Locked until March 22 attribution review; deployed 100% into the #1–#2 channels with lowest proven **Cost per Paid Device (CPPD)** while pacing cleanly past 140 unique accounts. |
| **7. Growth Tooling & Shared Infra Reserve** | **$500** | 16.7% | Domain, email ESP, privacy-first analytics, listing/demo assets, plus shared cushion for Core Eng AWS/egress/code signing (reconciled via Chief of Staff). |
| **TOTAL** | **$3,000** | **100.0%** | **Zero reliance on Ring's 30-day Stripe Connect payout lag.** |

> **Kill-Switch Guardrail:** Pause any paid ad group exceeding **$9.00 Cost per Paid Device (CPPD)** (at `$2.99/dev`, ~3-month payback) or **$12.00 CPPD** (at `$3.99/dev`, ~3-month payback) after $75 of spend, and move remaining funds to the Dynamic Scaling Reserve.

---

### 2.2 Channel Ranking Matrix (Modeled Planning Estimates — Native Ring Billing Per Device)

*All CAC, camera density, and CPPD figures below are **modeled planning targets** (not measured actuals), optimized for **2–6 camera households** (capped at $25/account MRR: 8 cams @ `$2.99`, 6 cams @ `$3.99`) under a **0-day hard paywall**.*

| Rank | Channel | Budget | Est. Household CAC | Avg. Counted Cams / Acct (2–6+ Target) | Est. Cost / Paid Device (CPPD) | Hard-Paywall Conv. Likelihood | 2+ Mo Paid Ring Plan Match | Primary Risk & Mitigation |
|---:|---|---:|---:|---:|---:|---|---|---|
| **1** | **YouTube Smart-Home, Ring & Synology/NAS Micro-Creators** | $850 | $14 – $24 | 3.5 – 4.5 | **$3.50 – $6.00** | **High** (seeing plain MP4 folders + Google Drive + incident export live kills 0-day trial fear) | **Very High** (viewers actively upgrading existing Ring setups) | **10–12 business day Ring PR approval** on videos featuring a Ring app → submit Wave 1 cuts by **Feb 9–11, 2027**. |
| **2** | **Landlord, STR & Multi-Cam SMB Newsletters / Outreach** | $350 | $18 – $32 | 4.5 – 6.0+ | **$3.50 – $6.50** | **High** (1 saved damage/liability claim pays for years of per-camera fees) | **Very High** (multi-property owners keep paid Ring plans active long-term) | Smaller total account count → pair with YouTube/Search/Reddit to stay comfortably above the 100-account minimum. |
| **3** | **Organic Reddit, NAS & Self-Hosted Communities** (`r/Ring`, `r/synology`, `r/selfhosted`, `r/homelab`, `r/homeautomation`, `r/Landlord`) | $100 (optional ad test) | $0 – $8 | 3.0 – 4.0 | **$0.00 – $2.50** | **Medium-High** (plain local PC/NAS MP4s + incident folders answers `r/Ring`'s per-cam skepticism) | **Very High** (`r/Ring` and NAS owners skew heavily multi-camera) | `r/Ring` scrutinizes per-camera fees → lead visibly with local PC/NAS plain MP4s, zero server storage, gap logs, and honest limits. |
| **4** | **Google Search Ads (Forward-Looking Own-Storage Backup)** | $750 | $20 – $34 | 3.0 – 4.0 | **$5.50 – $9.50** | **High** (captures acute pain at moment of search) | **High** (owners fixing 180-day loss / NAS backup already have mature Ring plans) | Refund risk on retroactive-recovery queries → strict negative keywords (`recover`, `deleted`, `old`, `free`, `no plan`). |
| **5** | **Warm Retargeting (Meta / YouTube)** | $200 | $12 – $22 (incremental) | 3.0 – 4.0 | **$3.50 – $6.50** | **Medium-High** (recovers visitors who used the camera calculator / sample folder) | **High** (inherits tenure quality of Search/YouTube/Creator traffic) | Ring `Content Policy §4.1.2` forbids Ring API data in ad platforms → consented marketing LP pixel only once ≥500 visitors. |
| **—** | **Cold Meta / TikTok / Broad Display Ads** | **$0 (Excluded)** | $45 – $90+ | 1.2 – 1.8 | **$28.00 – $65.00+** | **Very Low** (0-day hard paywall burns cold impulse clicks) | **Low** (heavy mix of 1-cam/trial/non-paid users) | **Rejected** to preserve the $3,000 war chest. |

---

### 2.3 Channel Execution Blueprints

#### Channel 1: YouTube Smart-Home, Ring & NAS Micro-Creators ($850)
- **Why #1:** Watching a creator link 3–4 Ring cameras in 30 seconds, see plain MP4s land automatically in a dated PC/NAS folder + Google Drive, and export a 1-click incident packet eliminates buyer hesitation under a 0-day hard paywall.
- **Target Pool:** Both **Ring/smart-home reviewers** and **Synology/NAS/home-lab YouTubers** (10k–100k US subs; $125–$175 per dedicated spotlight or 60–90s live integration).
- **Wave Plan:**
  - **Wave 1 (3 creators, ~$500):** Live **Mar 1–5, 2027** (cuts submitted to Ring PR by **Feb 9–11, 2027**).
  - **Wave 2 (2 creators, ~$350):** Live **Mar 18–25, 2027** (cuts submitted to Ring PR by **Mar 2, 2027**), scaling Wave 1's winning hook.
- **Creator Brief Guardrails:** Ring Appstore badge in opening & closing frames, `"in the Ring Appstore"`, pinned UTM link to Ring Appstore listing, transparent per-camera pricing disclosure, FTC `#ad`/`#sponsored`, no competitor cameras in the same visual asset, and explicit **"starts saving new clips from today"** + **TAKE/E2EE note**.

#### Channel 2: Landlord, STR (Airbnb/VRBO) & Multi-Cam SMB Outreach ($350)
- **Why Highest MRR/Household:** A landlord with **6 Ring cameras** produces **$23.94/mo counted MRR at `$3.99/dev`** (or **$17.94/mo at `$2.99/dev`**) — right at the **$25/account contest cap** — and treats backup + incident documentation as a minor insurance expense.
- **Tactics:** $250 for 2–3 classified/newsletter sponsor placements in US short-term rental host digests, landlord newsletters, and local REI bulletins; $100 for outreach support + organic LinkedIn (`marketing-guidelines.md` explicitly supports LinkedIn) & BiggerPockets posts.

#### Channel 3: Organic Reddit, NAS & Self-Hosted Communities ($0 Organic + $100 Optional Test)
- **Navigating `r/Ring` Per-Camera Skepticism:** In PR #3 research, a rival's `$2.99/cam` backup-only post drew pushback because it offered only cloud-copying with no local ownership or incident tools. Our post-approval launch posts in `r/Ring`, `r/synology`, `r/unRAID`, `r/selfhosted`, `r/homelab`, `r/homeautomation`, `r/Landlord`, and `r/AirBnB_Hosts` must lead transparently with:
  1. **Plain MP4s saved automatically to your own Windows PC or NAS (no router/port-forwarding) + Google Drive** — files stay yours even if you cancel,
  2. **Zero video library on Everkeep servers + built-in searchable archive, honest gap logs, and 1-click incident folders**, and
  3. **Upfront Ring API honesty** (forward-only from today, TAKE/E2EE note, standard Ring overlay, per-camera Ring Appstore billing).
- **Execution:** Age clean brand/founder account (`u/EverkeepApp` or Founder's real account) with non-promotional helpful posts (zero Ring app mention before approval). Optional $100 Reddit Ads micro-test on `r/Ring` + `r/synology` ONLY if CPC < $0.60 and CPPD < $9.

#### Channel 4: Google Search Ads — Forward-Looking Own-Storage Backup ($750)
- **Campaign Structure (US Only, Exact & Phrase Match, Manual CPC Cap `$1.25–$2.00`):**
  - **Ad Group A — Local PC / NAS Backup** *(activate once Ring confirms companion PC/NAS program; otherwise shift budget to B+C)*: `"backup ring camera to nas"`, `"save ring videos to synology"`, `"ring camera local storage pc"`, `"auto download ring clips to computer"`, `"ring video backup to local drive"`.
  - **Ad Group B — Google Drive & Permanent Ownership:** `"auto backup ring videos to google drive"`, `"backup ring videos automatically"`, `"save ring videos permanently"`, `"ring 180 day video backup"`, `"own ring camera footage"`.
  - **Ad Group C — Multi-Cam / Landlord / Incident Folders:** `"ring camera backup for landlords"`, `"airbnb ring camera backup"`, `"organize ring video for insurance claim"`, `"ring video incident folder"`.
- **Mandatory Negative Keyword List:**
  - **Retroactive recovery traps (prevent Day-0 refunds):** `recover`, `restore`, `deleted`, `lost`, `old videos`, `past`, `expired`, `history`, `download all`, `bulk download`, `lapsed`.
  - **Non-paid / trial / hardware shoppers (protect 2+ month paid tenure):** `free`, `without subscription`, `no subscription`, `no plan`, `cancel ring`, `bypass`, `hack`, `cheap`, `discount`, `coupon`, `setup`, `install`, `wiring`, `battery`, `chime`, `review`, `vs wyze`, `vs arlo`, `vs blink`, `vs eufy`, `login`, `app down`.
- **Ad Copy Rules (`dev_portal/marketing-guidelines.md`):**
  - Approved: `"Compatible with Ring Cameras"`, `"Available in the Ring Appstore"`, `"New to the Ring Appstore"`, `"Own Your Ring Footage"`, `"Plain MP4s to Your PC, NAS & Drive"`.
  - Prohibited: `"Powered with Ring"`, `"Built with Ring"`, `"Official"`, `"Best"`, `"First"`, `"Only"`, `"Guaranteed"`, `"Never lose a clip"`, `"Tamper-proof"`, `"Court-ready"`, `"Unaltered"`, `"24/7"`, `"Recover old clips"`, `"Flat rate"`, or naming/disparaging competitors.

#### Channel 5: Warm Retargeting — Meta & YouTube ($200)
- Activates once `everkeep.app` accumulates ≥500 consented visitors. Retargets LP visitors who used the per-camera calculator or sample folder preview without completing checkout.
- **Privacy Firewall (`Content Policy §4.1.2`):** Marketing website pixel only with user consent; zero Ring API/device data ever sent to ad networks.

---

### 2.4 Modeled Unit Economics & May 1 MRR Scenarios (`$2.99` vs. `$3.99/device/month`)

*All figures below are **modeled planning targets** assuming **$2,500** deployable acquisition cash, **Native Ring Billing** (`10%` Ring fee, 0-day hard paywall, **$25/account Contest MRR cap**), and **85% net retention** through May 1 + May 15 clawback.*

#### Scenario Table A: At `$2.99/device/month` *(Contest Cap = 8 cameras / $23.92; Net 90% = $2.69/dev)*

| Scenario | Blended Paid CPPD | Paid Devices (Paid Channels) | Organic / Waitlist / Expansion Devices | Surviving Active Devices (85% Net) | Surviving Unique Accounts (Est. @ 3.2–3.8 Cams) | 100-Acct Gate | Est. May 1 Counted Gross MRR |
|---|---:|---:|---:|---:|---:|---|---:|
| **Conservative** | $8.50 | 294 | 110 | **343** | **107** *(3.2 avg cams)* | **Pass (+7)** | **$1,026** |
| **Base Target** | $6.00 | 417 | 220 | **541** | **155** *(3.5 avg cams)* | **Strong Pass (+55)** | **$1,618** |
| **Stretch (Multi-Cam Hit)** | $4.25 | 588 | 380 | **823** | **217** *(3.8 avg cams)* | **Prize Contender** | **$2,461** |

#### Scenario Table B: At `$3.99/device/month` *(Contest Cap = 6 cameras / $23.94; Net 90% = $3.59/dev)*

| Scenario | Blended Paid CPPD | Paid Devices (Paid Channels) | Organic / Waitlist / Expansion Devices | Surviving Active Devices (85% Net) | Surviving Unique Accounts (Est. @ 3.0–3.6 Cams) | 100-Acct Gate | Est. May 1 Counted Gross MRR |
|---|---:|---:|---:|---:|---:|---|---:|
| **Conservative** | $10.50 | 238 | 95 | **283** | **94** *(risk below 100!)* | **Watch Gate!** | **$1,129** |
| **Base Target** | $7.50 | 333 | 190 | **445** | **135** *(3.3 avg cams)* | **Pass (+35)** | **$1,776** |
| **Stretch (Multi-Cam Hit)** | $5.25 | 476 | 320 | **677** | **188** *(3.6 avg cams)* | **Prize Contender** | **$2,701** |

> **Pricing & Pacing Insight for Chief of Staff:** At `$3.99/device/month`, per-device revenue is **33% higher** than `$2.99`, and a 6-camera household hits `$23.94/mo` (almost the full `$25` contest cap!). However, the Conservative case shows why **unique paying accounts (≥100 surviving)** must be tracked alongside CPPD every day: if `$3.99/dev` is locked, we must ensure total gross signups cross **130–140+ accounts** (not just high-cam landlords) so the 100-account qualifying gate is never at risk.

---

## 3. Compliant Pre-Launch Strategy & Strict Schedule §4 Waitlist Hold

### 3.1 Ring Marketing & Policy Self-Check (Verified via `ring-appstore-knowledge` MCP)

Growth Lead enforces these hard Ring rules directly on every page, ad, email, and creator brief:

- [ ] **Pre-Approval Silence (`Ring Appstore Schedule §4`):** ZERO selling, making available, or promoting a Ring In-App Product prior to Ring approval.
- [ ] **HARD HOLD on Live Pre-Approval Waitlist Ads & Waitlist Page:** **Keep all live pre-approval waitlist ads and public waitlist promotion strictly on hold until Ring confirms in writing whether a waitlist page is permitted under Schedule §4.**
- [ ] **10–12 Business Day PR Approval (`marketing-guidelines.md`):** Submit every video featuring Everkeep + a Ring device (hero/setup video + sponsored YouTube creator videos) and any Ring-focused press release to `rbks-pr-team@amazon.com` + primary Ring contact **10–12 business days** before publishing.
- [ ] **Trademarks (`Program Requirements §3`):** Zero `"Ring"` or `"Amazon"` in app name, plan name, domain name, or logo.
- [ ] **Copy & Badge Rules (`marketing-guidelines.md`):** Say `"in the Ring Appstore"` (never `"on"`), spell out `"Ring Appstore"`, use `"Compatible with Ring cameras"` / `"New to the Ring Appstore"` (first 3 months). Never imply Ring endorsement (`"Powered with Ring"`, `"Built with Ring"`, `"Exclusive to Ring"`, `"associate"`), make unsubstantiated claims (`"best"`, `"first"`, `"only"`), quote Ring executives/stats, or disparage competitors. Exactly 1 unmodified Ring Appstore badge per layout/video (opening & closing video frames; ≥100px 1× / 200px 2×; ≥1/4 height safe margin; linked with UTMs). Official `ring.com/press` device renders only; no other companies' products in the same visual asset.
- [ ] **Ad-Data Privacy Firewall (`Content Policy §4.1.2`):** Zero Ring camera/device/API data ever sent to Google, Meta, Reddit, or third-party ad networks.
- [ ] **Truthful API Scope:** Always state **"saves new clips starting today"**, **motion/doorbell clips only**, **TAKE/E2EE encryption limit**, **areas hidden by a customer's Ring privacy zones remain hidden in saved clips**, **audio off by default**, and **Ring's standard overlay on plain MP4s**.

### 3.2 What We Stage Privately Now vs. Launch After Ring Written Confirmation

- **Staged Privately Now (Zero Public Promotion, Zero Schedule §4 Risk):**
  - Build `everkeep.app` landing page, **Sample Plain-MP4 Folder + Incident Packet preview**, interactive **Per-Camera Price Calculator + Footage & TAKE Readiness Quiz** (capturing camera count, storage preference PC/NAS/Drive, 2+ month paid tenure, and TAKE encryption status), and 4 problem-led educational guides on staging/private repo.
  - Compile US YouTube smart-home & NAS creator shortlist (30+ targets) and draft PR-compliant creator briefs + ad copy + negative keyword lists.
  - Age clean Reddit account (`u/EverkeepApp` or Founder's account) via genuine non-promotional community participation (zero mention of Everkeep or any Ring app).
- **Trigger 1 — If Ring Confirms Waitlist Permitted in Writing:** Publish the neutral, problem-led `everkeep.app` waitlist + educational SEO guides immediately (still zero Ring Appstore badges or unapproved Ring app claims until certified) and capture segmented leads (2–6+ cam non-TAKE owners first). *(Live waitlist ads remain off unless Ring explicitly approves and Chief of Staff clears spend.)*
- **Trigger 2 — If Ring Declines Pre-Approval Waitlist (or Does Not Confirm Before Certification):** Keep the waitlist unpublished until certification approval, then flip `everkeep.app` straight to live launch mode on March 1 with 100% of the $2,500 acquisition budget preserved for direct Day-0 paid conversions.
- **Beta Rollout (Up to 10 Real Users, `dev_portal/publish.md`):** Immediately upon certification approval, enroll up to **10 qualified multi-camera US Ring owners** via Ring's Beta Enrollment URL to test real Native Ring Billing checkout, `subscription_activated` webhooks, plain MP4 saving to Drive & PC/NAS, and gather authentic launch quotes (zero reimbursement schemes or fake accounts).

### 3.3 Hard External Competition Deadlines (Zero Artificial Internal Dates)

All internal work executes **ASAP** in dependency order. Track ONLY hard external Ring dates:

| Hard External Milestone | Date (2027) | Required Growth Action |
|---|---|---|
| **Ring Developer Office Hours** *(if support questions unanswered)* | **Fri Jan 8 & Wed Jan 13, 2027** | Clarify companion PC/NAS app permission, TAKE support ETA, and pre-approval waitlist rule under Schedule §4. |
| **Ring PR Video / Press Release Cutoff (Mar 1 Launch)** | **Tue–Thu, Feb 9–11, 2027** *(12 business days before Mar 1, accounting for Presidents' Day Feb 15)* | Submit Everkeep hero/setup walkthrough video + Wave 1 YouTube creator cuts (+ optional press release) to `rbks-pr-team@amazon.com` and primary Ring contact. |
| **Ring Recommended App Submission** | **Mon, Feb 15, 2027** | Finalize Ring Appstore listing copy, screenshots, privacy/deletion links, and 30s walkthrough video with Product & Core Eng. |
| **Ring PR Cutoff (Wave 2 Creator Videos)** | **Tue, Mar 2, 2027** | Submit Wave 2 YouTube creator cuts for Mar 18–23 release. |
| **Official Public Launch (US Nationwide)** | **Mon, Mar 1, 2027** | Flip `everkeep.app` live with official Ring Appstore badge/UTMs; fire waitlist blast (if active), organic Reddit/NAS launch, Google Search, and Wave 1 creators. |
| **Cold Paid Acquisition Cutoff** | **Sun, Apr 25, 2027** | Pause cold paid ads to eliminate late buyer's remorse before the clawback window. |
| **Challenge MRR Snapshot** | **Sat, May 1, 2027 (11:59:59 PM ET)** | Final audit-proof active paid accounts (≥100) and counted MRR (capped at $25/account). |
| **Post-Snapshot Clawback Window** | **Sun, May 2 – Sat, May 15, 2027** | Release freeze on non-critical changes; white-glove support & pre-renewal ownership digests to defend every paid device. |

---

## 4. Landing Page & Ring Appstore Listing CRO (Hard-Paywall + Multi-Cam Architecture)

1. **Above-the-Fold Hero ("Own Your Ring Footage"):**
   - Headline: **"Own Your Ring Footage Forever — Plain MP4s Saved to Your PC, NAS & Google Drive."**
   - Subhead: *"Automatically back up every new Ring clip to storage you control. Files stay yours even if you cancel. Zero video library on our servers, plus searchable archive, honest gap logs, and 1-click incident folders."*
   - Visual Proof: Browseable sample dated MP4 folder (`2027-03-14 / Front-Door_14-15.mp4`) + 1-click downloadable sample Incident Packet ZIP.
2. **Transparent Per-Camera Calculator + Multi-Camera Selection Nudge:**
   - Interactive slider synced to locked price (`$2.99`–`$3.99/cam/mo`): *"4 cameras = $X.XX/mo via Ring Appstore — sensors included free, cancel anytime in Ring My Apps."*
   - Pre-handoff 3-step visual guide explicitly encouraging multi-cam coverage: *"Step 2: Select all key cameras (Front Door, Driveway, Backyard, Garage) inside the Ring Appstore so no clip or incident angle is missed."*
3. **Honest Pre-Checkout Compatibility Box (Kills Day-0 Refunds):**
   - *"Starts backing up new motion & doorbell clips from today. Requires an active paid Ring plan and standard Ring cloud storage (cameras with TAKE / End-to-End Encryption are not yet supported by Ring Appstore apps). Audio is off by default; clips include Ring's standard overlay."*
4. **Correct Ring Handoff:** Never place a `"Connect Ring"` button on `everkeep.app`. Every CTA uses the official **Ring Appstore badge** + UTM parameters linking directly to our Ring Appstore listing → Native Ring Billing checkout & device selection → passwordless account link → mobile Google Drive setup (2 taps) + PC/NAS local folder setup.

---

## 5. March 1 – April 25 MRR Sprint & May 2–15 Anti-Clawback Playbook

### 5.1 Sprint Execution Cadence (2027 Verified Dates)

| Sprint Phase | Dates (2027) | Budget Deployed | Execution Focus | Target Gate |
|---|---|---:|---|---|
| **Phase 1: Launch Shockwave** | **Mon Mar 1 – Sun Mar 14** (Weeks 1–2) | ~$725 ($500 Wave 1 Creators + $225 Search) | Full US Rollout live. Fire waitlist blast (if active, 2–6+ cam non-TAKE owners first). Launch candid organic posts in `r/Ring`, `r/synology`, `r/selfhosted`, `r/homeautomation`, `r/Landlord`. Wave 1 creators publish Mar 1–5. Launch Google Search ($16/day). Daily real-time `subscription_activated` webhook + UTM audit. | LP→Store CTR ≥15%; Link completion ≥85%; track both CPPD and unique accounts daily. |
| **Phase 2: Channel Pruning & Multi-Cam Blitz** | **Mon Mar 15 – Sun Mar 28** (Weeks 3–4) | ~$750 ($350 Wave 2 Creators + $200 Search + $200 Landlord/STR) | **Mar 18 Kill-Switch:** Cut any keyword/ad group with CPPD > $9 (`$2.99`) or > $12 (`$3.99`). Wave 2 creators go live (Mar 18–23). Landlord/STR newsletters & BiggerPockets/LinkedIn blitz targeting 3–6+ cam accounts. Turn on warm retargeting once LP ≥500 consented visitors. Monitor Mar 1 cohort renewals (Mar 25–31). | Month-1 retention ≥85%; avg ≥3.2 cameras/account; pace cleanly past 80 unique accounts. |
| **Phase 3: Peak Scale, Expansion & Reserve** | **Mon Mar 29 – Sun Apr 11** (Weeks 5–6) | ~$725 ($225 Search + $150 Landlord/STR + $100 Retargeting + $250 Reserve) | Deploy **$250 Dynamic Scaling Reserve** into the #1–#2 lowest-CPPD channels. Trigger in-app **"Protect All Your Cameras"** expansion nudge to 1–2 cam users who have uncovered Ring cameras (zero-CAC expansion MRR!). Publish follow-up organic proof post. | Pass **125+ unique paid accounts**; lift avg cameras/account toward 3.5+. |
| **Phase 4: High-Intent Finish & Cutoff** | **Mon Apr 12 – Sun Apr 25** (Weeks 7–8) | ~$300 ($100 Search + $100 Retargeting + $100 Reddit/Re-engagement) | Final high-intent Search + warm retargeting + waitlist non-converter follow-up (never mention the contest or May 1 deadline). **Sun Apr 25: Pause all cold paid spend** so late impulse buyers don't trigger May 2–15 clawbacks. | **140+ unique paid accounts** cleanly activated & saving real MP4s before snapshot. |
| **Phase 5: Snapshot & Clawback Lockdown** | **Mon Apr 26 – Sat May 15+** | **$0 Paid Ads** | Release freeze on non-critical changes. 4-hour support response SLA. Proactive sync-health checks and Day-25 pre-renewal ownership digests for every April subscriber. Reconcile final May 1 + May 15 numbers against Ring Weekly PDF Reports & Subscriptions API. | **≥90% retention** through May 15; **<2% refund/clawback rate**; 100% audit-proof ledger. |

### 5.2 Retention & Anti-Clawback Defense (Mapped to Ring's 7 Cancellation Reasons)

| Cancellation Risk (`dev_portal/reports.md`) | Everkeep Proactive Defense |
|---|---|
| **Reliability** (*missed events / lost connection*) | Silent background OAuth refresh; real-time monitor for Google Drive / PC companion sync failures; always-visible UI health line (*"Last MP4 saved 8 min ago"*); 4-hour human support intervention. |
| **Accuracy** (*not accurate enough*) | Verified plain MP4s with file fingerprints; honest gap logs (*"NOT SAVED: camera offline"*); human-readable Ring camera names. |
| **Redundancy** (*Ring already does this*) | Weekly Ownership Digest highlights what Ring does **not** do: **permanent plain MP4 copies on your own PC/NAS & Drive** that stay yours even if you cancel + searchable archive & 1-click incident folders. |
| **Engagement** (*didn't use it enough*) | Proactive **Weekly Ownership Digest** (*"142 new Ring clips (1.1 GB) saved to your PC/Drive across 4 cameras this week"*), strictly ≤1 routine email/day with granular opt-down & 1-click CAN-SPAM unsubscribe (`ux-design-guide.md`). |
| **Price vs. value** (*too expensive*) | Transparent upfront per-camera math before checkout + **Day-25 Pre-Renewal Receipt** (5 days before Ring renewal) showing total clips & GB preserved per camera. |
| **Setup friction** (*hard to set up*) | Passwordless Ring linking, 2-tap mobile Google Drive backup first (PC/NAS setup right after with simple installer + short code), **Day-0 "First MP4 Saved" confirmation**, and automated 2-hour rescue email if 0 clips saved. |
| **TAKE / E2EE Surprise** | Pre-checkout TAKE warning + instant in-app **"Not being saved (encrypted)"** alert with neutral Ring link + <4h human support via `support@everkeep.app`. |
| **Cascading Cancellation** | Exclude Ring trialists in acquisition; on `subscription_deactivated` due to Ring plan lapse, display clear friendly guidance directing user to reactivate their Ring plan (`ux-design-guide.md`). |

### 5.3 Real-Time Attribution & Ring Report Reconciliation

Ring Developer Portal weekly reports (`dev_portal/reports.md`) run Sunday–Saturday and publish **Thursday 10 PM PST** (5-day lag). We run a dual-layer tracking stack:
1. **Real-Time Daily Layer:** Strict UTM taxonomy (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`), privacy-first LP funnel analytics, live `subscription_activated` / `subscription_deactivated` webhook logging + daily `GET /v1/accounts/me/subscriptions` snapshots tracking **Unique Paid Accounts**, **Total Paid Devices**, **Cost per Paid Device (CPPD)**, and **Contest-Counted MRR (`min(devices × locked_price, $25.00)`)**, plus an optional 1-click onboarding attribution prompt (*"How did you find Everkeep?"*).
2. **Official Audit Layer:** Archive `ring-appstore-report-week-of-<yyyy-mm-dd>.pdf` (all 19 metrics + 7 cancellation reasons) every Friday morning and reconcile against our webhook ledger. Retain complete marketing invoices, creator contracts, and Ring PR approval emails (zero fake accounts, bots, paid installs, giveaways, or reimbursement schemes).

---

## 6. Setup Requests Routed via Chief of Staff (ASAP vs. Pre-Launch vs. Launch)

*All Founder setup items route exclusively through **Chief of Staff** (`agent-6fd6c73e-8281-4a1b-a43f-c82220e42d5e`), sequenced by dependency with zero artificial internal dates.*

### Phase A: Needed ASAP (Unblocks Staging, Ring Clarifications & Native Billing Readiness)

| # | Item | Specific Tool / Account | Why Needed ASAP | Est. Cost | Key Note |
|---:|---|---|---|---:|---|
| **1** | **Send Ring Written Clarification Questions** | Ring Developer Support (companion PC/NAS app, TAKE ETA, reviewer paywall access, AND **whether a pre-approval waitlist page is permitted under Schedule §4**) | Clears PC/NAS ad claims and waitlist gate early (no external-billing approval needed under Native Ring Billing!). | $0 | Escalate at Ring office hours **Jan 8 & Jan 13** if unanswered. |
| **2** | **Primary Domain & DNS** | Cloudflare Registrar (neutral name, e.g., `everkeep.app`) | Shared with Core Eng (PR #2) for site, Ring OAuth URLs, privacy/deletion pages, and email DNS (SPF/DKIM/DMARC). | ~$12–$20/yr | Zero `"Ring"` or `"Amazon"` in domain (`Program Requirements §3`). |
| **3** | **Branded Email Inboxes** | Google Workspace / Cloudflare Routing (`support@`, `privacy@`, `abuse@`, `partners@`) | Ring Appstore support contact, Ring PR submissions, and YouTube creator outreach. | $0–$7/mo | Configure SPF/DKIM/DMARC before sending any emails. |
| **4** | **Ring Native Billing Setup** | Amazon Developer Console (**"Ring bills customers"** + US Entity/Individual W-9 + **Stripe Connect**) | Paid apps cannot be approved or published until tax interview + Stripe Connect + single monthly plan are complete (`dev_portal/billing.md`). | $0 (10% Ring fee on sales) | **Do NOT click Submit on the plan price until final per-device price (`$2.99`–`$3.99`) is locked** — cannot edit after Submit (45+ days to change). |
| **5** | **Landing Page Hosting** | Cloudflare Pages or Vercel | Stages `everkeep.app`, Sample MP4/Incident Packet preview, Per-Camera Calculator, and Readiness Quiz (kept off public waitlist ads until Ring confirms Schedule §4). | $0 (Free tier) | Fast edge HTTPS; zero server ops. |
| **6** | **Privacy-First Web Analytics** | PostHog (Free tier) or Plausible | Tracks LP funnel and UTM clicks without Ring API data leakage. | $0–$9/mo | Strictly isolated from Ring API data (`Content Policy §4.1.2`). |
| **7** | **Email ESP** | Resend (Free/Pro), Loops/Brevo, or AWS SES (coordinated with Core Eng) | Waitlist (once cleared) + Day-0 / Weekly / Day-25 ownership digests with 1-click CAN-SPAM opt-out & opt-down preferences. | $0–$20/mo | Enforce ≤1 routine email/day (`ux-design-guide.md`). |
| **8** | **Brand Reddit Account** | Reddit (`u/EverkeepApp` or Founder's account) | Build authentic non-promotional karma in `r/Ring`, `r/synology`, `r/selfhosted`, `r/homeautomation` ASAP before March 1. | $0 | Zero Ring app promotion before Ring approval. |

### Phase B: Needed Pre-Launch (Prior to Feb 9–11 PR Cutoff & Mar 1 Launch)

| # | Item | Specific Tool / Account | Why Needed Pre-Launch | Est. Cost | Hard External Dependency |
|---:|---|---|---|---:|---|
| **9** | **Ring PR Approval Thread** | Email to primary Ring contact + `rbks-pr-team@amazon.com` | Mandatory **10–12 business day** approval for hero/setup video and Wave 1 YouTube creator videos. | $0 | Submit no later than **Feb 9–11, 2027** for Mar 1 launch. |
| **10** | **Official Ring Creative Kit** | Ring Developer Portal (`RingAppstore_Badge_US_EN.zip`) + `ring.com/press` renders | Required for compliant LP badge, video frames, and creator kits. | $0 | Needed before video editing / Feb 9–11 submission. |
| **11** | **Google Ads Account** | Google Ads (US billing + Advertiser Verification) | Verification takes 3–7 business days; pre-stage campaigns **PAUSED** for instant Mar 1 switch-on. | $0 setup ($750 spend) | Keep ALL campaigns paused until approval + Mar 1 (zero live pre-approval waitlist ads). |
| **12** | **Meta Business Manager** | Meta Business Suite (warm LP retargeting only) | Account verification + LP pixel QA on `everkeep.app` only. | $0 setup ($200 spend) | Marketing site pixel only; zero Ring API data. |
| **13** | **Creator Payout Method** | 1-page creator brief/agreement + PayPal/ACH/Stripe | Auditable invoices for Wave 1 & Wave 2 micro-creators. | Within $850 creator budget | Contract requires Ring PR approval + FTC disclosure. |

### Phase C: Launch Activation (Mar 1, 2027)

| # | Item | Action Required |
|---:|---|---|
| **14** | **Production Ring Appstore URL** | Pull live URL from `Publish → View in Appstore` and bind UTMs across LP, emails, ads, and creators. |
| **15** | **Ring Weekly Reports Access** | Confirm `Reports` tab is active (`Administrator`/`Developer` role required) and archive PDFs every Friday. |
| **16** | **Optional Reddit Ads Account** | Activate only if Week 2–3 organic traction justifies a capped $100 test. |
