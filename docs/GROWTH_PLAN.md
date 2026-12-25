# Everkeep Growth Engine & Paid Acquisition Plan (v4)

**Owner:** Growth & Paid Ads Lead  
**Active Team:** Chief of Staff (single point of contact for all Founder approvals, requests, and updates), Product & Design Lead, Core Engineer, Growth Lead.  
**Target Outcome:** Maximize audit-proof **May 1, 2027 (11:59:59 PM ET) Monthly Recurring Revenue (MRR)** from US Ring camera owners with **2+ month old paid Ring plans**, resilient through the **May 2–15, 2027 two-week refund/cancel clawback window** ($250,000 Ring Appstore Challenge Grand Prize).  
**Total Cash Envelope:** **$3,000** (shared across paid acquisition, growth tooling, and Core Engineering infrastructure).

**Locked Product & Pricing Baseline (Aligned with Design Board v1, PR #3 commit `997cabe`):**
- **Product Positioning (LOCKED):** **"Own Your Ring Footage"** — automatic backup of every new Ring clip as plain MP4 files to the customer's own **Windows PC/NAS and Google Drive** (permanent ownership, no expiration, zero video library stored on Everkeep servers, files stay usable even if they cancel), with searchable archive and **lightweight incident folders & packet export** as the built-in differentiator.
- **Primary Pricing (LOCKED — Own Stripe Checkout):** **$4.99/account/month flat across all cameras**, **0-day hard paywall**, billed via our own Stripe checkout under Ring's `"You bill customers"` option (`dev_portal/billing.md`, 0% Ring fee, ~$4.49 net after Stripe card/billing/tax fees, ~2-day payout settlement). *Requires Ring's written confirmation on permission (Rule 2.15), Challenge MRR eligibility, and stability through May 15, 2027.*
- **Contingency Fallbacks (Ring Per-Device Billing — Only if Ring declines external billing or has not approved by submission):**
  - **Fallback A (Recommended by PR #3): `$1.99/camera/month`** via Ring Billing (`10%` Ring fee; ~$5.05 avg counted MRR/account at 2.54 cams; matches Vault; safer for clearing 100 paying accounts; $25 contest cap hits at 13 cameras).
  - **Fallback B: `$4.99/camera/month`** via Ring Billing (`10%` Ring fee; ~$11.83 avg counted MRR/account; $25 contest cap hits at 6 cameras; higher MRR ceiling but high risk of missing the 100-account floor).

---

## 1. Executive Thesis: Cost per Paying Account & The 101-Account Floor

Four verified economics dictate every dollar and every word of copy in Everkeep's acquisition engine:

1. **North-Star Metric = Cost per Paying Account (CAC), NOT Cost per Camera.**  
   Under locked **$4.99/account/month flat** pricing, extra cameras add strong customer value but **$0 incremental MRR**. Every qualifying US paying account contributes exactly **$4.99/month MRR**, and the $25/account contest cap is never reached.
   - **Watch the $1 Gap (Qualifying Floor = 101 Accounts):** `100 × $4.99 = $499.00`, which misses the $500 MRR Challenge minimum by **$1.00**. Our hard qualifying floor is **101 surviving paying accounts ($503.99 MRR)**.
   - At 85% net retention through the May 2–15 clawback window, 101 surviving accounts require at least **119 gross signups** (our operational safety floor is **140+ gross signups**; our Grand Prize target is **250–500+ surviving accounts**).
   - **Why 2+ Camera Households Still Lower Our CAC:** Even though extra cameras add $0 MRR under flat pricing, multi-camera owners convert at dramatically higher rates (lower CAC) because **$4.99 flat is cheaper than $2.99/cam rivals starting at 2 cameras ($4.99 vs. $5.98)** and **cheaper than every Ring Appstore rival including $1.99/cam Vault starting at 3 cameras ($4.99 vs. $5.97)**. Single-camera homes ($4.99 vs. $1.99–$2.99 rivals) are our hardest conversion unless they specifically want plain local PC/NAS folders.
   - **Heavy Multi-Cam Margin Guardrail (PR #3 §3):** Because Google Drive egress costs ~$0.40/camera/month, an account running **11+ busy cameras solely on Google Drive** costs more than $4.99/month. Marketing and onboarding should steer heavy multi-camera / NAS owners to the **local PC/NAS folder first** (near-zero egress cost) and publish a clear, transparent fair-use guideline for Drive-only traffic.
2. **Off-Appstore Acquisition Is Mandatory.**  
   Per PR #3's measured Appstore benchmark (`Footage Forever`: 1,219 clicks / 30 days ≈ 2,480 clicks over our 61-day sprint → ~151 linked accounts at 6.09%), **~79% of linked accounts would have to pay** just to reach 119 gross signups. Ring Appstore browsing alone will not qualify us; **direct off-Appstore US Ring owner channels must carry the sprint**.
3. **Hard Paywall (0-Day Trial) + Honest API Boundaries = Low Refunds.**  
   Every direct rival offers a 7-day free trial. Under a 0-day hard paywall, **every mismatch between ads and Ring API limits turns directly into a refund/clawback**:
   - **Forward-only backup:** Ring blocks clips recorded *before* linking → always say **"saves every new Ring clip starting today"** (NEVER bid on or promise *"recover deleted videos"* or *"export past Ring history"*).
   - **TAKE / E2EE encryption pre-check:** Encrypted cameras currently return unreadable video to all Ring Appstore apps. Under our Stripe flow (PR #3 §4), Everkeep checks encryption status **before showing the $4.99 payment screen**, and our landing page discloses the limit upfront.
   - **Privacy zones & exact scope:** Motion and doorbell clips only (never `"24/7"`), up to 1080p, audio off by default in MVP, Ring's permanent overlay disclosed plainly (never `"unaltered"`, `"tamper-proof"`, or `"court-ready"`), and honest gap logging (*"NOT SAVED: camera offline"*).
4. **2+ Month Paid Ring Tenure Filter & Cash-Flow Advantage.**  
   Exclude new hardware buyers and 30-day Ring trialists via strict negative keywords (`setup`, `install`, `free`, `without subscription`, `no plan`). Under direct Stripe checkout, payouts settle in ~2 business days (vs. ~30 days under Ring Billing), giving optional late-March/April reinvestment upside only if approved through Chief of Staff.

```mermaid
flowchart LR
    A["Pre-Approval (Staged Privately)<br/>Draft SEO, Sample Folder & Quiz<br/>(HOLD Live Waitlist Ads Until Ring<br/>Confirms Schedule §4 in Writing)"] --> B["Written Ring Confirmation<br/>OR Post-Certification Launch"]
    C["Launch (Mar 1, 2027)<br/>Reddit/NAS/Self-Hosted Organic<br/>+ PR-Approved YouTube Creators<br/>+ High-Intent Google Search"] --> D["Everkeep Landing Page<br/>'Own Your Ring Footage' ($4.99 Flat)<br/>Sample Plain MP4 Folder + TAKE Note"]
    B -->|"Approved Waitlist / Launch Email"| D
    D -->|"Ring Appstore Badge + UTM<br/>(Never 'Connect Ring')"| E["Ring Appstore Listing<br/>-> Passwordless Link<br/>-> Encryption Check -> $4.99 Stripe"]
    E -->|"Auto-Save Plain MP4s to<br/>Google Drive + PC/NAS"| F["Everkeep App<br/>Day-0 First-MP4 Proof<br/>+ Weekly Ownership Digest"]
    F --> G["May 1, 2027 MRR Snapshot<br/>(11:59:59 PM ET | Floor: 101 Accts)<br/>+ May 2-15 Clawback Defense"]
```

---

## 2. $3,000 Budget Allocation & Channel Ranking Matrix

### 2.1 Total $3,000 Cash Envelope Breakdown

*Coordinates with Core Engineering's AWS base cost (~$30–$36/mo), Drive egress cushion, and Windows code signing (~$10/mo) through Chief of Staff. Keeps **$2,500** dedicated to direct US Ring-owner acquisition.*

| Budget Bucket | Allocation | % of Total | Purpose & Cash Discipline |
|---|---:|---:|---|
| **1. YouTube Smart-Home, Ring & NAS/Self-Hosted Creators** | **$850** | 28.3% | 5–6 targeted US micro-creators (10k–100k subs) showing plain MP4 auto-backup to PC/NAS + Google Drive for **$4.99 flat across all cameras** + pinned UTM link. |
| **2. Google Search Ads (High-Intent Forward-Looking Backup)** | **$750** | 25.0% | US-only exact/phrase search targeting automatic Ring backup to PC, NAS, Synology, and Google Drive, permanent clip ownership, and searchable archives. |
| **3. Landlord, STR & Multi-Cam Newsletters / Outreach** | **$300** | 10.0% | Targeted placements in US landlord/Airbnb newsletters + direct founder outreach where flat $4.99 for all cameras + incident folders is an easy yes. |
| **4. Warm Retargeting (Meta + YouTube)** | **$200** | 6.7% | Strictly consented visitors to `everkeep.app` who viewed pricing/sample folder without completing signup (zero cold prospecting; zero Ring API data). |
| **5. Reddit, NAS & Self-Hosted Community Growth (+ Optional Test)** | **$100** | 3.3% | High-leverage organic launch across `r/Ring`, `r/synology`, `r/selfhosted`, `r/homelab`, `r/homeautomation`, `r/unRAID`, `r/DataHoarder`, `r/Landlord` + optional capped Reddit Ads test only if CPC < $0.60. |
| **6. Dynamic Scaling Reserve (Weeks 5–7)** | **$300** | 10.0% | Locked until March 22 attribution review; deployed 100% into the #1–#2 channels delivering the lowest **Cost per Paying Account (CAC)**. |
| **7. Growth Tooling & Shared Infra Reserve** | **$500** | 16.7% | Domain, email ESP, privacy-first analytics, listing/demo assets, plus shared cushion for Core Eng AWS/egress/code signing (reconciled via Chief of Staff). |
| **TOTAL** | **$3,000** | **100.0%** | **100% cash-funded; any Stripe reinvestment in April requires Chief of Staff sign-off.** |

> **Kill-Switch Guardrail:** Pause any paid ad group exceeding **$15 Cost per Paying Account (CAC)** after $75 of spend (under Fallback A `$1.99/cam`, pause if Household CAC > $15 or CPPD > $6; under Fallback B `$4.99/cam`, pause if CPPD > $12), and reallocate remaining spend to the Dynamic Scaling Reserve.

---

### 2.2 Channel Ranking Matrix (Modeled Planning Estimates — $4.99/Account Flat)

*All CAC, conversion, and volume figures below are **modeled planning targets** (not measured actuals). Every channel is ranked by **Cost per Paying Account (CAC)**, **hard-paywall conversion likelihood**, and **2+ month paid Ring tenure match**.*

| Rank | Channel | Budget | Est. CAC / Paying Acct | Multi-Cam Conversion Lift | Hard-Paywall Conv. Likelihood | 2+ Mo Paid Ring Plan Match | Primary Risk & Mitigation |
|---:|---|---:|---:|---|---|---|
| **1** | **Organic Reddit, NAS, Self-Hosted & Smart-Home Communities** (`r/Ring`, `r/synology`, `r/selfhosted`, `r/homelab`, `r/unRAID`, `r/homeautomation`, `r/DataHoarder`, `r/Landlord`) | $100 (optional ad test) | **$0 – $3** | **Extreme** (2–8+ cam owners immediately see $4.99 flat beats per-cam apps) | **Very High** (literally matches `r/Ring`'s ~$5/mo local PC/NAS request) | **Very High** | Subreddit self-promo rules → build authentic karma ASAP; lead with candid demo + honest API limits. |
| **2** | **YouTube Smart-Home, Ring & Synology/NAS Micro-Creators** | $850 | **$8 – $16** | **Very High** (live demo of plain MP4 folders + Google Drive sync) | **High** (visual proof + $4.99 flat kills 0-day trial hesitation) | **Very High** | **10–12 business day Ring PR approval** on videos featuring a Ring app → submit Wave 1 cuts by **Feb 9–11, 2027**. |
| **3** | **Google Search Ads (Forward-Looking Own-Storage Backup)** | $750 | **$12 – $22** | **High** (owners actively searching PC/NAS/Drive Ring backup) | **High** (captures acute pain at moment of search) | **High** | Refund risk on retroactive-recovery queries → strict negative keywords (`recover`, `deleted`, `old`, `free`, `no plan`). |
| **4** | **Landlord, STR & SMB Newsletters / Outreach** | $300 | **$12 – $20** | **Extreme** (3–8+ cameras for $4.99 flat + light incident folders) | **High** (trivial expense vs. 1 saved property dispute) | **Very High** | Smaller total volume → pair with Reddit/YouTube/Search to push unique accounts well past 101. |
| **5** | **Warm Retargeting (Meta / YouTube)** | $200 | **$8 – $15** (incremental) | **High** (recovers pricing/sample-folder visitors) | **Medium-High** | **High** | Ring `Content Policy §4.1.2` forbids Ring API data in ad platforms → consented marketing LP pixel only once ≥500 visitors. |
| **—** | **Cold Meta / TikTok / Broad Display Ads** | **$0 (Excluded)** | $35 – $80+ | Low | **Very Low** (0-day paywall crushes cold impulse clicks) | **Low** | **Rejected** to protect the $3,000 war chest. |

---

### 2.3 Channel Execution Blueprints

#### Channel 1: Organic Reddit, NAS, Self-Hosted & Smart-Home Communities ($0 Organic + $100 Optional Test)
- **Why #1:** `r/Ring` owners explicitly praised automatic local PC/NAS backup at ~$5/month while rejecting `$2.99/camera` apps (PR #3). Leading with **"Own Your Ring Footage — automatic plain MP4 backup to your own Windows PC, NAS, and Google Drive for $4.99/mo flat (all cameras included)"** unlocks zero-CAC organic distribution across `r/Ring`, `r/synology`, `r/unRAID`, `r/selfhosted`, `r/homelab`, `r/homeautomation`, `r/smarthome`, `r/DataHoarder`, `r/Landlord`, and `r/AirBnB_Hosts`.
- **Execution:** Age clean brand/founder account (`u/EverkeepApp` or Founder's real account) with non-promotional helpful posts (zero Ring app mention before approval). Post-approval (Mar 1+), publish candid, hype-free launch demos showing real dated MP4 folders, searchable archive, light incident export, and honest Ring API limits. Run optional $100 Reddit Ads micro-test on `r/Ring` + `r/synology` ONLY if CPC < $0.60 and tracked CAC < $15.

#### Channel 2: YouTube Smart-Home, Ring & NAS Micro-Creators ($850)
- **Target Pool:** Both **Ring/smart-home reviewers** and **Synology/NAS/home-lab YouTubers** (10k–100k US subs; $125–$175 per 60–90s live integration or dedicated spotlight).
- **Wave Plan:**
  - **Wave 1 (3 creators, ~$500):** Live **Mar 1–5, 2027** (cuts submitted to Ring PR by **Feb 9–11, 2027**).
  - **Wave 2 (2 creators, ~$350):** Live **Mar 18–25, 2027** (cuts submitted to Ring PR by **Mar 2, 2027**), scaling Wave 1's best-converting hook.
- **Creator Brief Guardrails:** Official Ring Appstore badge in opening & closing frames, `"in the Ring Appstore"`, pinned UTM link, FTC `#ad`/`#sponsored`, no competitor cameras in the same visual frame, explicit **"starts saving new clips from today"** + **TAKE/E2EE note**.

#### Channel 3: Google Search Ads — Forward-Looking Own-Storage Backup ($750)
- **Campaign Structure (US Only, Exact & Phrase Match, Manual CPC Cap `$1.00–$1.75`):**
  - **Ad Group A — Local PC / NAS Backup** *(activate only once Ring confirms companion PC/NAS program; otherwise shift budget to B+C)*: `"backup ring camera to nas"`, `"save ring videos to synology"`, `"ring camera local storage pc"`, `"auto download ring clips to computer"`, `"ring video backup to local drive"`.
  - **Ad Group B — Google Drive & Permanent Ownership:** `"auto backup ring videos to google drive"`, `"backup ring videos automatically"`, `"save ring videos permanently"`, `"ring 180 day video backup"`, `"own ring camera footage"`.
  - **Ad Group C — Multi-Cam / Landlord / Incident Folders:** `"ring camera backup for landlords"`, `"airbnb ring camera backup"`, `"organize ring video for insurance claim"`, `"ring video incident folder"`.
- **Mandatory Negative Keyword List:**
  - **Retroactive recovery traps (prevent Day-0 refunds):** `recover`, `restore`, `deleted`, `lost`, `old videos`, `past`, `expired`, `history`, `download all`, `bulk download`, `lapsed`.
  - **Non-paid / trial / hardware shoppers (protect 2+ month paid Ring tenure):** `free`, `without subscription`, `no subscription`, `no plan`, `cancel ring`, `bypass`, `hack`, `cheap`, `discount`, `coupon`, `setup`, `install`, `wiring`, `battery`, `chime`, `review`, `vs wyze`, `vs arlo`, `vs blink`, `vs eufy`, `login`, `app down`.
- **Ad Copy Rules (`dev_portal/marketing-guidelines.md`):**
  - Approved: `"Compatible with Ring Cameras"`, `"Available in the Ring Appstore"`, `"New to the Ring Appstore"`, `"Own Your Ring Footage — $4.99 Flat"`, `"Plain MP4s to Your PC, NAS or Drive"`.
  - Prohibited: `"Powered with Ring"`, `"Built with Ring"`, `"Official"`, `"Best"`, `"First"`, `"Only"`, `"Guaranteed"`, `"Never lose a clip"`, `"Tamper-proof"`, `"Court-ready"`, `"Unaltered"`, `"24/7"`, `"Recover old clips"`, or naming/disparaging competitors.

#### Channel 4: Landlord, STR & Multi-Cam Outreach ($300)
- $200 for 2 targeted classified/sponsor slots in US landlord / Airbnb host newsletters; $100 for outreach tooling + organic LinkedIn & BiggerPockets posts.
- **Pitch:** *"Back up every Ring camera across your properties as plain MP4s to your own PC/NAS or Google Drive — plus 1-click incident folders when you need to share with an insurer or guest platform — for $4.99/month flat, not per camera."*

#### Channel 5: Warm Retargeting — Meta & YouTube ($200)
- Activates once `everkeep.app` accumulates ≥500 consented visitors. Retargets LP visitors who previewed the sample folder or pricing comparison without finishing signup.
- **Privacy Firewall (`Content Policy §4.1.2`):** Marketing website pixel only with user consent; zero Ring API/device data ever sent to ad networks.

---

### 2.4 Modeled Unit Economics & Scenarios (Primary Plan + Ring Fallbacks A & B)

*All numbers below are **modeled planning targets** assuming **$2,500** deployable acquisition cash and **85% net retention** through May 1 + May 15 clawback.*

#### Primary Plan (LOCKED): `$4.99/account/month` Flat via Own Stripe Checkout

| Scenario | Blended Paid CAC / Acct | Paid Accts Acquired | Organic (Reddit/NAS/Waitlist) Accts | Surviving Accts on May 1 (85% Net) | 101-Acct ($500) Gate | Est. May 1 Gross MRR (@ $4.99 flat) |
|---|---:|---:|---:|---:|---|---:|
| **Conservative** | $18.00 | 139 | 60 | **169** | **Pass (+68 accts)** | **$843.31** |
| **Base Target** | $12.50 | 200 | 150 | **298** | **Strong Pass (+197)** | **$1,487.02** |
| **Stretch (Reddit/NAS Hit)** | $9.00 | 278 | 300 | **491** | **Prize Contender** | **$2,450.09** |

*Note: Under direct Stripe billing, if early March net revenue (~2-day settlement) is approved via Chief of Staff for April reinvestment into a proven <$10 CAC channel, surviving May 1 accounts can compound by an additional +60 to +100 accounts.*

#### Contingency Fallbacks (Only if Ring Declines External Billing — Per-Device Ring Billing)

| Fallback Option | Avg. Counted MRR / Acct (Modeled @ 2.54 Cams, PR #3) | Est. Surviving Accts (Base) | 100-Acct / $500 Gate Risk | Est. May 1 Counted Gross MRR (Base) |
|---|---:|---:|---|---:|
| **Fallback A: `$1.99/camera/mo`** *(Recommended by PR #3)* | **$5.05** (cap at 13 cams) | **240** *(lower friction; matches Vault)* | **Low risk** (needs ≥2.51 avg cams at 100 accts) | **$1,212** |
| **Fallback B: `$4.99/camera/mo`** | **$11.83** (cap at 6 cams) | **115** *(~47% volume of A per PR #3)* | **High risk** (could dip below 100 accts after clawback) | **$1,360** |

---

## 3. Compliant Pre-Launch Strategy & Strict Schedule §4 Waitlist Hold

### 3.1 Ring Marketing & Policy Self-Check (Verified via `ring-appstore-knowledge` MCP)

Growth Lead enforces these hard Ring rules directly on every page, ad, email, and creator brief:

- [ ] **Pre-Approval Silence (`Ring Appstore Schedule §4`):** ZERO selling, making available, or promoting a Ring In-App Product prior to Ring approval.
- [ ] **HARD HOLD on Live Pre-Approval Waitlist Ads & Waitlist Page:** Per Design Board v1 (PR #3 Question #9), **do NOT launch live pre-approval waitlist ads or publicly promote a Ring waitlist page until Ring confirms in writing whether a waitlist page is permitted under Schedule §4.**
- [ ] **10–12 Business Day PR Approval (`marketing-guidelines.md`):** Submit every video featuring Everkeep + a Ring device (hero/setup video + sponsored YouTube creator videos) and any Ring-focused press release to `rbks-pr-team@amazon.com` + primary Ring contact **10–12 business days** before publishing.
- [ ] **Trademarks (`Program Requirements §3`):** Zero `"Ring"` or `"Amazon"` in app name, plan name, domain name, or logo.
- [ ] **Copy & Badge Rules (`marketing-guidelines.md`):** Say `"in the Ring Appstore"` (never `"on"`), spell out `"Ring Appstore"`, use `"Compatible with Ring cameras"` / `"New to the Ring Appstore"` (first 3 months). Never imply Ring endorsement (`"Powered with Ring"`, `"Built with Ring"`, `"Exclusive to Ring"`, `"associate"`), make unsubstantiated claims (`"best"`, `"first"`, `"only"`), quote Ring executives/stats, or disparage competitors. Exactly 1 unmodified Ring Appstore badge per layout/video (opening & closing video frames; ≥100px 1× / 200px 2×; ≥1/4 height safe margin; linked with UTMs). Official `ring.com/press` device renders only; no other companies' products in the same visual asset.
- [ ] **Ad-Data Privacy Firewall (`Content Policy §4.1.2`):** Zero Ring camera/device/API data ever sent to Google, Meta, Reddit, or third-party ad networks.
- [ ] **Truthful API Scope:** Always state **"saves new clips starting today"**, **motion/doorbell clips only**, **TAKE/E2EE encryption limit**, **privacy-zone disclosure**, **audio off by default**, and **Ring's standard overlay on plain MP4s**.

### 3.2 What We Stage Privately Now vs. Launch After Ring Written Confirmation

- **Staged Privately Now (Zero Public Promotion, Zero Schedule §4 Risk):**
  - Build `everkeep.app` landing page, **Sample Plain-MP4 Folder + Incident Packet preview**, interactive **Footage & TAKE Readiness Quiz** (capturing camera count, storage preference PC/NAS/Drive, 2+ month paid tenure, and TAKE encryption status), and 4 problem-led educational guides on staging/private repo.
  - Compile US YouTube smart-home & NAS creator shortlist (30+ targets) and draft PR-compliant creator briefs + ad copy + negative keyword lists.
  - Age clean Reddit account (`u/EverkeepApp` or Founder's account) via genuine non-promotional community participation (zero mention of Everkeep or any Ring app).
- **Trigger 1 — If Ring Confirms Waitlist Permitted in Writing (Question #9):** Publish the neutral, problem-led `everkeep.app` waitlist + educational SEO guides immediately (still zero Ring Appstore badges or unapproved Ring app claims until certified) and capture organic/waitlist leads ahead of March 1. *(Waitlist paid ads remain optional and capped strictly behind post-launch ROI priorities unless Chief of Staff approves a small test.)*
- **Trigger 2 — If Ring Declines Pre-Approval Waitlist (or Does Not Confirm Before Certification):** Keep the waitlist unpublished until certification approval, then flip `everkeep.app` straight to live launch mode on March 1 with 100% of the $2,500 acquisition budget preserved for direct Day-0 paid conversions!
- **Beta Rollout (Up to 10 Real Users, `dev_portal/publish.md`):** Immediately upon certification approval, enroll up to **10 qualified US Ring owners** via Ring's Beta Enrollment URL to validate real checkout, plain MP4 saving to Drive & PC/NAS, and capture authentic launch quotes (zero reimbursement schemes or fake accounts).

### 3.3 Hard External Competition Deadlines (Zero Artificial Internal Dates)

All internal work executes **ASAP** in dependency order. Track ONLY hard external Ring dates:

| Hard External Milestone | Date (2027) | Required Growth Action |
|---|---|---|
| **Ring Developer Office Hours** *(if support letter unanswered)* | **Fri Jan 8 & Wed Jan 13, 2027** | Raise written questions on external Stripe billing, Challenge MRR eligibility, companion PC/NAS app, and pre-approval waitlist rule. |
| **Ring PR Video / Press Release Cutoff (Mar 1 Launch)** | **Tue–Thu, Feb 9–11, 2027** *(12 business days before Mar 1, accounting for Presidents' Day Feb 15)* | Submit Everkeep hero/setup walkthrough video + Wave 1 YouTube creator cuts (+ optional press release) to `rbks-pr-team@amazon.com` and primary Ring contact. |
| **Ring Recommended App Submission** | **Mon, Feb 15, 2027** | Finalize Ring Appstore listing copy, screenshots, privacy/deletion links, and 30s walkthrough video with Product & Core Eng. |
| **Ring PR Cutoff (Wave 2 Creator Videos)** | **Tue, Mar 2, 2027** | Submit Wave 2 YouTube creator cuts for Mar 18–23 release. |
| **Official Public Launch (US Nationwide)** | **Mon, Mar 1, 2027** | Flip `everkeep.app` live with official Ring Appstore badge/UTMs; fire waitlist blast (if active), organic Reddit/NAS launch, Google Search, and Wave 1 creators. |
| **Cold Paid Acquisition Cutoff** | **Sun, Apr 25, 2027** | Pause cold paid ads to prevent late buyer's remorse before the clawback window. |
| **Challenge MRR Snapshot** | **Sat, May 1, 2027 (11:59:59 PM ET)** | Final audit-proof active paid accounts (floor **101** = $503.99) and MRR. |
| **Post-Snapshot Clawback Window** | **Sun, May 2 – Sat, May 15, 2027** | Release freeze on non-critical changes; white-glove support & pre-renewal ownership digests to defend every account. |

---

## 4. Landing Page & Ring Appstore Listing CRO (Hard-Paywall Architecture)

1. **Above-the-Fold Hero ("Own Your Ring Footage"):**
   - Headline: **"Own Your Ring Footage Forever — $4.99/mo Flat for All Your Cameras."** *(Auto-switches to Fallback A `$1.99/cam` or B `$4.99/cam` if Ring declines external billing.)*
   - Subhead: *"Automatically save every new Ring clip as a plain MP4 to your Windows PC, NAS, and Google Drive. Yours to keep even if you cancel. Zero video library on our servers, plus searchable archive and 1-click incident folders."*
   - Visual Proof: Browseable sample dated MP4 folder (`2027-03-14 / Front-Door_14-15.mp4`) + 1-click downloadable sample Incident Packet ZIP.
2. **Flat-Rate Value Table (No Competitor Names or Disparagement):**
   - *"2+ Ring cameras? Per-camera backup fees multiply fast. Everkeep is one flat $4.99/month for your entire Ring account — all cameras included, one-tap cancel anytime."*
3. **Honest Pre-Checkout Compatibility Box (Kills Day-0 Refunds):**
   - *"Starts backing up new motion & doorbell clips from today. Requires an active paid Ring plan and standard Ring cloud storage. Everkeep checks automatically for encrypted cameras (TAKE / E2EE) before you pay so you never pay for an unsupported camera. Audio is off by default; clips include Ring's standard overlay."*
4. **Correct Ring Handoff:** Never show a `"Connect Ring"` button on `everkeep.app`. Link via the official **Ring Appstore badge** + UTM parameters directly to our Ring Appstore listing → passwordless link → automatic encryption check → **$4.99 Stripe checkout** → Google Drive (2 taps on phone) + PC/NAS local folder setup.

---

## 5. March 1 – April 25 MRR Sprint & May 2–15 Anti-Clawback Playbook

### 5.1 Sprint Execution Cadence (2027 Verified Dates)

| Sprint Phase | Dates (2027) | Budget Deployed | Execution Focus | Target Gate |
|---|---|---:|---|---|
| **Phase 1: Launch Shockwave** | **Mon Mar 1 – Sun Mar 14** (Weeks 1–2) | ~$725 ($500 Wave 1 Creators + $225 Search) | Full US Rollout live. Fire waitlist blast (if active). Launch candid organic posts in `r/Ring`, `r/synology`, `r/selfhosted`, `r/homeautomation`, `r/Landlord`. Wave 1 creators publish Mar 1–5. Launch Google Search ($16/day). Daily Stripe + Ring link + UTM funnel audit. | LP→Store CTR ≥18%; Link→Paid tracked daily; fix any onboarding drop-off within 24h. |
| **Phase 2: Channel Pruning & Outreach Blitz** | **Mon Mar 15 – Sun Mar 28** (Weeks 3–4) | ~$750 ($350 Wave 2 Creators + $200 Search + $200 Landlord/STR) | **Mar 18 Kill-Switch:** Cut any keyword/ad group with CAC > $15/paying account. Wave 2 creators go live (Mar 18–23). Landlord/STR newsletters & BiggerPockets/LinkedIn blitz. Turn on warm retargeting once LP ≥500 consented visitors. Monitor Mar 1 cohort renewals (Mar 25–31). | Month-1 retention ≥85%; clear **120+ unique paid accounts** by Mar 28. |
| **Phase 3: Peak Scale & Reserve Deployment** | **Mon Mar 29 – Sun Apr 11** (Weeks 5–6) | ~$725 ($225 Search + $100 Landlord/STR + $100 Retargeting + $300 Reserve) | Deploy **$300 Dynamic Scaling Reserve** into the #1–#2 lowest-CAC channels (plus any Chief-of-Staff-approved Stripe reinvestment). Publish follow-up organic proof post ("How 1,000+ plain MP4 Ring clips stay backed up on a home PC/NAS & Drive"). | Pass **200+ unique paid accounts** (nearly 2× the 101-account floor). |
| **Phase 4: High-Intent Finish & Cutoff** | **Mon Apr 12 – Sun Apr 25** (Weeks 7–8) | ~$300 ($100 Search + $100 Retargeting + $100 Reddit/Re-engagement) | Final high-intent Search + warm retargeting + waitlist non-converter follow-up (never mention the contest or May 1 deadline). **Sun Apr 25: Pause all cold paid spend** so late impulse signups don't cause May 2–15 refunds. | Maximize clean, activated accounts saving real MP4s before snapshot. |
| **Phase 5: Snapshot & Clawback Lockdown** | **Mon Apr 26 – Sat May 15+** | **$0 Paid Ads** | Release freeze on non-critical changes. 4-hour support response SLA. Proactive sync-health checks and Day-25 pre-renewal ownership digests for every April subscriber. Final audit reconciliation across Stripe + Ring Reports. | **≥90% retention** through May 15; **<2% refund/clawback rate**; 100% audit-proof ledger. |

### 5.2 Retention & Anti-Clawback Defense (Mapped to Ring's 7 Cancellation Reasons)

| Cancellation Risk (`dev_portal/reports.md`) | Everkeep Proactive Defense |
|---|---|
| **Reliability** (*missed events / lost connection*) | Silent background OAuth refresh; real-time monitor for Google Drive / PC companion sync failures; always-visible UI health line (*"Last MP4 saved 8 min ago"*); 4-hour human support intervention. |
| **Accuracy** (*not accurate enough*) | Verified plain MP4s with file fingerprints; honest gap logs (*"NOT SAVED: camera offline"*); human-readable Ring camera names. |
| **Redundancy** (*Ring already does this*) | Weekly Ownership Digest emphasizes what Ring does **not** do: **permanent plain MP4 copies on your own PC/NAS & Drive** that stay yours even if you cancel + searchable archive & 1-click incident folders. |
| **Engagement** (*didn't use it enough*) | Proactive **Weekly Ownership Digest** (*"142 new Ring clips (1.1 GB) saved to your PC/Drive this week — 100% owned by you"*), strictly ≤1 routine email/day with granular opt-down & 1-click CAN-SPAM unsubscribe (`ux-design-guide.md`). |
| **Price vs. value** (*too expensive*) | Flat **$4.99/mo across all cameras** delivers immediate perceived value; **Day-25 Pre-Renewal Receipt** (5 days before billing) recaps total clips & GB safely owned. |
| **Setup friction** (*hard to set up*) | Passwordless Ring linking, 2-tap mobile Google Drive backup first (PC/NAS setup right after with simple installer + short code), **Day-0 "First MP4 Saved" confirmation**, and automated 2-hour rescue email if 0 clips saved. |
| **TAKE / E2EE Surprise** | Pre-checkout encryption check **before Stripe payment** + instant in-app **"Not being saved (encrypted)"** indicator with neutral Ring link + <4h human support via `support@everkeep.app`. |
| **Cascading Cancellation** | Exclude Ring trialists in acquisition; if underlying Ring plan lapses, clearly guide user to reactivate in the Ring app. |

### 5.3 Audit-Proof Attribution & Stripe/Ring Reconciliation

Because Ring weekly reports (`dev_portal/reports.md`) publish **Thursday 10 PM PST** (5-day lag) and external Stripe payments sit outside Ring Billing:
1. **Unified Real-Time Audit Ledger:** Strict UTM taxonomy (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`), privacy-first LP funnel analytics, and a 1:1 database join between **Stripe subscription IDs** (paid, active, non-refunded, non-disputed) and **unique Ring directed account IDs** (plus fallback Ring `subscription_activated` webhooks & daily Subscriptions API snapshots if Plan B triggers). Only active, paid, non-refunded accounts count as MRR.
2. **Optional 1-Click Attribution Prompt:** Inside Everkeep onboarding (*"How did you find Everkeep?"* — Reddit / YouTube / Google Search / Ring Appstore / Landlord group / Friend) to close mobile Appstore redirect attribution gaps.
3. **Challenge Audit Export Package:** Weekly archive of Ring Developer Portal PDFs (`ring-appstore-report-week-of-<yyyy-mm-dd>.pdf`), Stripe subscription/payout/refund CSVs matched to unique Ring accounts, marketing invoices, creator agreements, and Ring PR approval emails (zero fake accounts, bots, paid installs, giveaways, or reimbursement schemes).

---

## 6. Setup Requests Routed via Chief of Staff (ASAP vs. Pre-Launch vs. Launch)

*All Founder setup items route exclusively through **Chief of Staff** (`agent-6fd6c73e-8281-4a1b-a43f-c82220e42d5e`), sequenced by dependency with zero artificial internal dates.*

### Phase A: Needed ASAP (Unblocks Staging, Ring Written Approvals & Billing Readiness)

| # | Item | Specific Tool / Account | Why Needed ASAP | Est. Cost | Key Note |
|---:|---|---|---|---:|---|
| **1** | **Send Ring Written Confirmation Letter** | Ring Developer Support (PR #3 Section 7 template, 9 questions) | Unlocks `"You bill customers"` ($4.99 flat Stripe), Challenge MRR eligibility, companion PC/NAS permission, AND **written confirmation on whether a pre-approval waitlist page is permitted under Schedule §4**. | $0 | Escalate Q1/Q2/Q4 at Ring office hours **Jan 8 & Jan 13** if unanswered. |
| **2** | **Primary Domain & DNS** | Cloudflare Registrar (neutral name, e.g., `everkeep.app`) | Shared with Core Eng (PR #2) for site, Ring OAuth URLs, privacy/deletion pages, and email DNS (SPF/DKIM/DMARC). | ~$12–$20/yr | Zero `"Ring"` or `"Amazon"` in domain (`Program Requirements §3`). |
| **3** | **Branded Email Inboxes** | Google Workspace / Cloudflare Routing (`support@`, `privacy@`, `abuse@`, `partners@`) | Ring Appstore support contact, Ring PR submissions, and YouTube creator outreach. | $0–$7/mo | Configure SPF/DKIM/DMARC before sending any emails. |
| **4** | **Dual Billing Readiness (Stripe + Ring Connect)** | **Own Stripe Standard Account** ($4.99 flat + Stripe Tax) **AND** Ring Portal W-9 / Stripe Connect ready as fallback | Enables instant certification whether Ring approves external billing or requires Fallback A (`$1.99/cam`) / B (`$4.99/cam`). | $0 setup (~2.9% + $0.30/txn) | Do NOT lock billing option or click Submit on Ring plan until Ring replies or Fallback A/B is selected. |
| **5** | **Landing Page Hosting** | Cloudflare Pages or Vercel | Stages `everkeep.app`, Sample MP4/Incident Packet preview, and Readiness Quiz (kept off public waitlist ads until Ring confirms Q9). | $0 (Free tier) | Fast edge HTTPS; zero server ops. |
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
| **15** | **Ring Weekly Reports + Stripe Audit Sync** | Confirm `Reports` tab is active (`Administrator`/`Developer` role) and reconcile weekly PDFs + Stripe exports every Friday. |
| **16** | **Optional Reddit Ads Account** | Activate only if Week 2–3 organic traction justifies a capped $100 test. |
