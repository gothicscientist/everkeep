# Everkeep Growth Engine & Paid Acquisition Plan (v2)

**Owner:** Growth & Paid Ads Lead  
**Coordination:** Route all approvals, blockers, and Founder setup requests through **Chief of Staff** (`agent-6fd6c73e-8281-4a1b-a43f-c82220e42d5e`). Compliance Lead is on-demand advisory-only (not a routine gating blocker).  
**Target Outcome:** Maximize audit-proof **May 1, 2027 (11:59:59 PM ET) Monthly Recurring Revenue (MRR)** from US Ring camera owners with **2+ month old paid Ring plans**, resilient through the **May 1–15, 2027 two-week refund/cancel clawback window** ($250,000 Ring Appstore Challenge Grand Prize).  
**Total Cash Envelope:** **$3,000** (shared across acquisition, growth tooling, and coordination with Core Engineering's AWS/egress infrastructure).  
**Pricing & Product Baseline (Aligned with Design Board v1, PR #3):**
- **Product Headline:** **Incident file first, automatic backup underneath** (*"Everkeep saves each new Ring clip to storage you own — Google Drive or your PC/NAS — and turns the ones that matter into an organized incident file for insurers, landlords, or police."*).
- **Price:** **$2.99 per camera/doorbell per month**, **0-day free trial** (hard paywall), single monthly USD plan via Ring Billing (`10%` Ring fee; sensors included free; payouts settle ~30 days post-sale via Stripe Connect).
- **Contest Qualification & Cap Rules (`ring.com/appchallenge`, per PR #3):** Minimum **100 unique paying accounts AND $500 MRR**; contest counts **at most $25/month per account** (reached at **8 cameras** at $2.99 = $23.92/mo; camera #9+ still bills the user, but only $25/mo counts toward Contest MRR).

---

## 1. Executive Thesis: Winning Both Gates on $3,000

Four verified mechanics dictate every dollar and every word of copy in our acquisition engine:

1. **Off-Appstore Acquisition Is Mandatory (Organic Browsing Won't Clear 100 Accounts).**  
   Per Design Board v1 (PR #3), even at the busiest direct rival's pace (`Footage Forever`, 1,219 clicks / 30 days ≈ 2,480 clicks over our 61-day sprint, ~151 linked accounts at 6.09%), **~78% of linked accounts would have to pay** just to retain 100 paying accounts through the clawback window. Ring Appstore discovery is a bonus; **direct off-Appstore US Ring owner channels must carry the sprint**.
2. **Dual-Target Optimization: 100+ Unique Paying Accounts First, 3–8 Camera Density Second.**  
   At `$2.99/cam/mo`, 100 typical accounts (2.54 avg cameras) already yield ~$755 MRR — meaning **100 surviving paying accounts is the harder qualifying gate**, not $500 MRR. Meanwhile, the **$25/account contest cap** means the sweet spot is **3–8 camera households, landlords, Airbnb/STR hosts, and small businesses** (maximizing counted MRR per account without overpaying for 15-camera enterprises whose 9th–15th cameras don't count toward Contest MRR).
   - **Target Floor:** ≥ **140 unique paying accounts** before May 1 (safe buffer above 100 accounts through May 15 clawback).
   - **Grand Prize Ambition:** **200–300+ paying accounts** averaging **3.0–4.5 cameras/account** ($1,800–$4,000+ counted MRR).
3. **Incident File First + Honest Capability Limits Prevent Hard-Paywall Refunds.**  
   Public `r/Ring` feedback (PR #3) shows backup-only apps at `$2.99/cam/mo` face pushback (*"paying another $3/device/mo NOT including storage?"*). Leading with **1-click incident files + zero video stored on our servers** justifies the $2.99 price. Equally critical: because we have a **0-day hard paywall**, **every mismatch between ad copy and Ring API limits turns into an immediate refund/clawback**:
   - **Forward-only saving:** Ring blocks clips recorded *before* linking → NEVER target or promise *"recover deleted videos"* or *"bulk-download your past Ring history."* Always say **"starts saving from today."**
   - **TAKE / E2EE encryption warning upfront:** Ring's TAKE/E2EE encryption currently makes video unreadable to all Ring Appstore apps. Warn clearly on the landing page and waitlist *before* checkout so encrypted-camera users don't pay and immediately refund.
   - **No "court-ready" / "unaltered" / "24/7" claims:** Ring adds a permanent overlay (Ring logo, device ID, app name, timestamp), captures motion/doorbell events only, caps at 1080p, and audio is off by default in MVP.
4. **2+ Month Paid Ring Tenure & 30-Day Payout Lag.**  
   Contest qualifying MRR requires US Ring owners with **2+ month old paid Ring plans**, and Ring's **cascading cancellation** (`dev_portal/ux-design-guide.md`) auto-deactivates Everkeep if a customer cancels their Ring plan. Exclude new hardware buyers and 30-day Ring trialists via negative keywords. Because Ring payouts lag ~30 days via Stripe Connect (`ring-appstore-schedule.md §6.d`), the $3,000 cash pool must fund the entire sprint without relying on March payouts.

```mermaid
flowchart LR
    A["Pre-Approval (ASAP)<br/>Problem-Led SEO + Risk & TAKE Audit<br/>(Zero Ring App Promotion)"] --> B["Waitlist Segmented by<br/>Camera Count, Tenure & Encryption"]
    C["Launch (Mar 1, 2027)<br/>PR-Approved YouTube Creators<br/>+ High-Intent Search<br/>+ Landlord/STR Outreach"] --> D["Everkeep Landing Page<br/>Sample Incident Packet + Price Calc<br/>+ TAKE Encryption Pre-Check"]
    B -->|"Post-Approval Launch Email"| D
    D -->|"Ring Appstore Badge + UTM<br/>(Never 'Connect Ring')"| E["Ring Appstore Listing<br/>$2.99/cam Hard Paywall<br/>Multi-Camera Selection"]
    E -->|"Passwordless Link +<br/>Google Drive / PC Setup"| F["Everkeep App<br/>Day-0 First-Clip Proof<br/>+ Weekly Vault Digests"]
    F --> G["May 1, 2027 MRR Snapshot<br/>(11:59:59 PM ET)<br/>+ May 1-15 Clawback Defense"]
```

---

## 2. $3,000 Budget Allocation & Channel Ranking Matrix

### 2.1 Total $3,000 Cash Envelope Breakdown

*Note: Reconcile Core Engineering's AWS base cost (~$30–$36/mo) + modeled Google Drive egress (~$94/mo at 100 accounts on Drive, per PR #3) + code signing (~$10/mo) through Chief of Staff. Below reserves **$500** for combined growth tooling + shared infra cushion so **$2,500** remains dedicated to direct acquisition.*

| Budget Bucket | Allocation | % of Total | Purpose & Cash Discipline |
|---|---:|---:|---|
| **1. YouTube Smart-Home & Security Micro-Creators** | **$800** | 26.7% | 4–6 targeted US creators (10k–100k subs) showing a real incident packet + live Google Drive / local backup demo with pinned UTM Ring Appstore links. |
| **2. Google Search Ads (High-Intent Forward-Looking Pain)** | **$750** | 25.0% | US-only exact/phrase search targeting automatic Ring clip backup, Google Drive/NAS archiving, 180-day loss prevention, and insurance/landlord video documentation. |
| **3. Landlord, STR & SMB Multi-Cam Acquisition** | **$350** | 11.7% | Niche landlord/Airbnb newsletters, property-manager forums, and founder outreach targeting **3–8 camera accounts** (optimal range under the $25/account contest cap). |
| **4. Warm Retargeting (Meta + YouTube)** | **$200** | 6.7% | Strictly consented website/waitlist/sample-packet visitors who did not yet convert in the Ring Appstore (zero cold prospecting; zero Ring API data). |
| **5. Reddit & Community Engine (+ Optional Micro-Test)** | **$100** | 3.3% | Organic value-first presence across Ring/smart-home/landlord communities + optional capped test on `r/Ring`/`r/homesecurity` only if CPC < $0.60. |
| **6. Dynamic Scaling Reserve (Weeks 5–7)** | **$300** | 10.0% | Locked until March 22 attribution review; deployed 100% into the top 1–2 channels delivering the best balance of **unique paying accounts** and **CPPD**. |
| **7. Growth Tooling & Shared Infra Reserve** | **$500** | 16.7% | Domain, email ESP, privacy-first analytics, listing/demo assets, plus shared cushion for Core Eng AWS/egress/code signing (coordinated via Chief of Staff). |
| **TOTAL** | **$3,000** | **100.0%** | **Zero reliance on Ring 30-day payout cycle.** |

> **Kill-Switch Guardrail:** Pause any paid ad group exceeding **$25 Household CAC** OR **$10 Cost per Paid Device (CPPD)** after $75 of spend, and reallocate its remaining budget to the Dynamic Scaling Reserve.

---

### 2.2 Channel Ranking Matrix (Modeled Planning Estimates)

*All CAC, camera count, and conversion numbers below are **modeled planning targets** (not measured actuals), optimized for **$2.99/cam/mo**, **0-day hard paywall**, **100+ account floor**, and the **$25/account (8-cam) contest cap**.*

| Rank | Channel | Budget | Est. Household CAC | Avg. Counted Cams / Acct (Cap 8) | Est. CPPD | Hard-Paywall Conv. Likelihood | 2+ Mo Paid Ring Plan Match | Primary Risk & Mitigation |
|---:|---|---:|---:|---:|---:|---|---|---|
| **1** | **YouTube Micro-Creators (Live Incident + Backup Demo)** | $800 | $12 – $22 | 3.0 – 4.5 | **$3.50 – $6.00** | **High** (visual walkthrough + sample packet kills 0-day trial fear) | **Very High** (existing Ring owners watching optimization tutorials) | **10–12 business day Ring PR approval** required on sponsored app videos → submit Wave 1 cuts by **Feb 9–11, 2027**. |
| **2** | **Google Search Ads (Forward-Looking Pain Keywords)** | $750 | $18 – $30 | 2.5 – 3.5 | **$5.50 – $9.50** | **High** (captures acute pain at moment of search) | **High** (owners actively fixing 180-day loss / documentation gaps) | High refund risk if targeting *past* clip recovery → strictly exclude *"recover"*, *"deleted"*, *"past history"*, *"free"*, *"no plan"*. |
| **3** | **Landlord, STR & SMB Multi-Cam Outreach / Newsletters** | $350 | $18 – $32 | 4.5 – 7.5 | **$3.00 – $6.00** | **High** (1 saved damage/insurance dispute pays for years of service) | **Very High** (multi-property owners keep Ring plans active long-term) | Smaller raw account volume → pair with YouTube/Search volume to clear the 100-account gate easily. |
| **4** | **Organic Reddit, Forums, LinkedIn & Waitlist** | $100 | $0 – $8 (organic) | 2.5 – 4.0 | **$0.00 – $3.00** | **Medium-High** (incident-file angle avoids `r/Ring` backup-only backlash) | **Very High** (`r/Ring` readers skew heavily toward paid multi-cam owners) | `r/Ring` dislikes backup-only pitches → lead with **incident packet + zero-server-storage privacy**; respect subreddit rules. |
| **5** | **Warm Retargeting (Meta / YouTube)** | $200 | $10 – $20 (incremental) | 2.5 – 3.5 | **$3.50 – $6.50** | **Medium-High** (recovers visitors who viewed sample packet / pricing) | **High** (inherits tenure quality of Search/YouTube/Waitlist traffic) | Ring `Content Policy §4.1.2` forbids using Ring device data for ads → marketing LP pixel only, ≥500 consented visitors. |
| **—** | **Cold Meta / TikTok / Broad Display Ads** | **$0 (Excluded)** | $45 – $90+ | 1.2 – 1.8 | **$28.00 – $65.00+** | **Very Low** (0-day paywall crushes cold impulse clicks) | **Low** (heavy mix of 1-cam/trial/non-paid users) | **Rejected** to preserve cash for high-intent channels. |

---

### 2.3 Channel Execution Blueprints (Aligned to Incident-First Positioning & API Limits)

#### Channel 1: YouTube Smart-Home & Security Micro-Creators ($800)
- **Why #1:** Under a 0-day hard paywall, watching a trusted creator link Ring cameras in 30 seconds, auto-save clips to their own Google Drive (or PC/NAS if confirmed), and export a real Incident Packet ZIP removes buyer hesitation far better than text ads.
- **Target Creator Profile:** US smart-home tech reviewers, Ring setup/settings channels, home-security DIY channels, and Airbnb/landlord ops creators (10k–100k US subs; $125–$200 per dedicated spotlight or 60–90s integration).
- **Wave Plan:**
  - **Wave 1 (3 creators, ~$475):** Live **Mar 1–5, 2027** (cuts submitted to Ring PR by **Feb 9–11, 2027**).
  - **Wave 2 (2 creators, ~$325):** Live **Mar 18–25, 2027** (cuts submitted to Ring PR by **Mar 2, 2027**), doubling down on Wave 1's winning hook.
- **Creator Brief Guardrails:** Must include official Ring Appstore badge in opening & closing frames, say `"in the Ring Appstore"`, link pinned UTM URL to Ring Appstore listing, disclose FTC `#ad`/`#sponsored`, mention **"starts saving new clips from today"** and **TAKE/E2EE compatibility note**, and never show competitor cameras in the same visual asset.

#### Channel 2: Google Search Ads — Forward-Looking Pain Keywords ($750)
- **Strict Targeting (US Only, Exact & Phrase Match, Manual CPC Cap `$1.25–$2.00`):**
  - **Ad Group A — Automatic Own-Storage Archiving:** `"auto backup ring videos to google drive"`, `"automatically save ring clips"`, `"backup ring videos automatically"`, `"save ring videos permanently"`, `"ring 180 day video backup"`, `"ring camera backup to google drive"` (add `"ring backup to nas"` / `"pc"` ONLY if Ring confirms companion program).
  - **Ad Group B — Incident Documentation & Evidence Packets:** `"organize ring video for insurance claim"`, `"ring video documentation"`, `"package ring footage for police"`, `"ring camera incident report"`, `"ring camera backup for landlords"`, `"airbnb ring camera backup"`.
- **Mandatory Negative Keyword List (Prevents Refunds & Non-Qualifying Signups):**
  - **Retroactive-recovery traps (CRITICAL — Ring blocks pre-link clips):** `recover`, `restore`, `deleted`, `lost`, `old videos`, `past`, `expired`, `history`, `download all`, `bulk download`, `lapsed`, `expired plan`.
  - **Non-paid / trial / hardware shoppers:** `free`, `without subscription`, `no subscription`, `no plan`, `cancel ring`, `bypass`, `hack`, `cheap`, `discount`, `coupon`, `setup`, `install`, `wiring`, `battery`, `chime`, `review`, `vs wyze`, `vs arlo`, `vs blink`, `vs eufy`, `login`, `app down`.
- **Copy Guardrails (`dev_portal/marketing-guidelines.md` + PR #3):**
  - Approved: `"Compatible with Ring Cameras"`, `"Available in the Ring Appstore"`, `"New to the Ring Appstore"`, `"Saves New Clips to Your Google Drive"`, `"1-Click Incident Packets"`.
  - Prohibited: `"Powered with Ring"`, `"Built with Ring"`, `"Official"`, `"Best"`, `"First"`, `"Only"`, `"Court-ready"`, `"Unaltered"`, `"24/7"`, `"Recover old clips"`, or naming/disparaging competitors.

#### Channel 3: Landlord, STR (Airbnb/VRBO) & Small-Business Outreach ($350)
- **Sweet Spot:** Property owners managing **3–8 Ring cameras** hit **$8.97–$23.92/mo counted MRR** per account right under the $25 contest cap—and treat `$2.99/cam` as a trivial business expense compared to one lost guest-damage or slip-and-fall claim.
- **Tactics:**
  - $250 for 2–3 classified/newsletter sponsor placements in US short-term rental host digests, landlord newsletters, and local REI bulletins.
  - $100 for lightweight outreach tooling + direct founder outreach in BiggerPockets, LinkedIn (`marketing-guidelines.md` explicitly allows LinkedIn promotion), and landlord/STR communities (following group rules).

#### Channel 4: Organic Reddit, Smart-Home Forums & Waitlist ($100)
- **Lesson from PR #3:** `r/Ring` rejected a rival's backup-only `$2.99/cam` launch post. Our organic launch posts must lead with:
  1. **The Incident File workflow** (grouping multi-camera clips + receipts/notes + gap log into one offline ZIP packet),
  2. **Zero video library on our servers** (clips go straight to the customer's own Google Drive — and PC/NAS if approved), and
  3. **Radically honest limits** (starts from today, no TAKE/E2EE support yet, Ring overlay explained plainly) — transparency wins instant credibility on Reddit!
- **Optional $100 Reddit Ads Micro-Test (Week 2–3):** Target `r/Ring` + `r/homesecurity` ONLY if CPC < $0.60 and conversions track cleanly; otherwise move to Search/Creators.

#### Channel 5: Warm Retargeting — Meta & YouTube ($200)
- Activates once `everkeep.app` reaches ≥500 consented visitors.
- Serves simple, calm proof creatives (*"Download a sample Everkeep Incident Packet — see what insurers & landlords actually get"*).
- **Privacy Firewall (`Content Policy §4.1.2`):** Marketing website pixel only with consent. Zero Ring API data, device lists, or customer video metadata ever touches ad networks.

---

### 2.4 Modeled Unit Economics & Dual-Gate Sensitivity at `$2.99/cam/mo`

*All figures below are **modeled planning targets** at Design Board v1's recommended **$2.99/cam/mo** (capped at $25/account = 8 cameras), assuming **$2,500** deployable acquisition cash and **85% net retention** through May 1 + May 15 clawback.*

| Scenario | Blended Paid CAC / Acct | Paid Accts Acquired | Organic / Waitlist / Beta Accts | Surviving Accts on May 1 (85% Net) | 100-Acct Gate Status | Avg. Counted Cams / Acct | Counted MRR / Acct (@ $2.99) | Est. May 1 Counted Gross MRR |
|---|---:|---:|---:|---:|---|---:|---:|---:|
| **Floor / Conservative** | $25.00 | 100 | 35 | **115** | **Pass (+15 buffer)** | 2.6 | $7.77 | **$894** |
| **Base Target** | $16.50 | 152 | 60 | **180** | **Strong Pass (+80)** | 3.2 | $9.57 | **$1,722** |
| **Stretch (Multi-Cam Hit)** | $12.50 | 200 | 100 | **255** | **Prize Contender** | 3.8 | $11.36 | **$2,897** |

> **Key Pacing Rule:** Track **two live gauges daily** starting March 1: (1) **Unique Qualifying Paid Accounts** (must pace cleanly past 140 by April 20 to guarantee ≥100 after clawback) and (2) **Counted MRR** (using `min(devices * $2.99, $25.00)` per account!).

---

## 3. Compliant Pre-Launch Waitlist & Content Strategy (ASAP → Ring Approval)

### 3.1 Non-Negotiable External Ring Rules (Verified via `ring-appstore-knowledge` MCP)

- **Pre-Approval Silence (`Ring Appstore Schedule §4`):** NEVER sell, make available, or publicly promote a Ring In-App Product prior to Ring approval. Zero "Coming soon to Ring Appstore" pages, badges, or ads before approval.
- **10–12 Business Day PR Approval (`marketing-guidelines.md`):** Required for any **video featuring a Ring app** or **press release about the Ring app** (`rbks-pr-team@amazon.com` + primary Ring contact).
- **Trademarks (`Program Requirements §3`):** Zero `"Ring"` or `"Amazon"` in brand name, domain, plan name, or logo.
- **Copy & Badge Rules (`marketing-guidelines.md`):** Say `"in the Ring Appstore"` (never `"on"`), spell out `"Ring Appstore"`, 1 unmodified badge per asset (opening & closing frames on video, ≥100px 1× / 200px 2×, ≥1/4 height safe margin), official `ring.com/press` device renders only, no competitor products in the same frame, no `"with Ring"` / `"best"` / `"first"` / `"only"` / competitor disparagement. Link digital badges with **UTM parameters**.
- **Privacy Firewall (`Content Policy §4.1.2`):** Zero Ring camera/device data used for ads or marketing without explicit consent.
- **Compliance Coordination:** Keep Compliance Lead **advisory-only** (consult on demand only for ambiguous edge cases; do not insert routine approval bottlenecks).

### 3.2 Compliant Problem-Led Waitlist (Launch ASAP — Zero Ring App Promotion)

1. **Neutral Brand Positioning (`everkeep.app`):**
   > *"Turn security camera footage into organized incident packets — backed up automatically to storage you own, never locked on someone else's cloud."*
2. **Interactive Lead Magnet: "Incident Readiness & Footage Risk Check"** (5 quick questions that pre-qualify buyers cleanly):
   - *How many security cameras do you manage?* (`1`, `2–3`, `4–8`, `9+` → tags 3–8 cam sweet spot!)
   - *Use case?* (`Home`, `Rental / Airbnb`, `Small business`, `HOA / insurance`)
   - *How long have you paid for cloud camera storage?* (`Under 2 months`, `2–12 months`, `1+ year`, `No paid plan` → identifies **2+ month paid tenure**!)
   - *Which camera ecosystem(s) do you use?* (Multi-select including Ring, Nest, Arlo, Wyze, Eufy → identifies Ring owners without claiming an unapproved Ring integration!)
   - *Is end-to-end / zero-knowledge video encryption (such as Ring TAKE or E2EE) enabled on your cameras?* (`Yes`, `No`, `Not sure` → directly implements PR #3 §6 risk mitigation so we know real market TAKE prevalence AND don't waste launch pushes on incompatible setups!)
   - **Reward:** Downloadable **Public Sample Incident Packet (PDF + folder guide)** + launch notification opt-in.
3. **Problem-Led SEO Articles (Ship ASAP before March 1 to warm domain authority & Google Ads Quality Score):**
   - *How to Package Home Security Footage for Insurance Claims & Police Reports*
   - *Why Cloud Camera Clips Disappear (And How to Keep Copies in Your Own Google Drive)*
   - *Multi-Property Security Documentation Checklist for Landlords & Airbnb Hosts*
   - *Cloud Storage vs. Own-Storage Archiving: Privacy, Retention & Cost Compared*
4. **Beta Rollout (Up to 10 Real Users, `dev_portal/publish.md`):** As soon as Early Certification clears, enroll up to **10 qualified multi-camera Ring owners** via Ring's official **Beta Enrollment URL** to validate real hard-paywall checkout, Google Drive / PC setup, `subscription_activated` webhooks, and capture authentic launch quotes (zero reimbursement schemes or fake accounts).

### 3.3 Hard External Milestone Calendar (Zero Artificial Internal Dates)

Internal build, site, and waitlist tasks move **ASAP** in dependency order. We track **only hard external Ring competition milestones**:

| Hard External Milestone | Date (2027) | Required Growth Action |
|---|---|---|
| **Ring PR Approval Cutoff (Mar 1 Launch Videos)** | **Tue–Thu, Feb 9–11, 2027** *(12 business days before Mar 1, accounting for Presidents' Day Feb 15)* | Submit Everkeep hero/setup walkthrough video + Wave 1 YouTube creator cuts (+ optional press release) to `rbks-pr-team@amazon.com` and primary Ring contact. |
| **Ring Recommended Submission Deadline** | **Mon, Feb 15, 2027** | Listing copy, screenshots, privacy/deletion URLs, and 30s walkthrough video finalized with Product & Core Eng. |
| **Ring PR Cutoff (Wave 2 Creator Videos)** | **Tue, Mar 2, 2027** | Submit Wave 2 YouTube creator cuts for Mar 18–23 release. |
| **Official Public Launch (US Nationwide)** | **Mon, Mar 1, 2027** | Flip `everkeep.app` to approved `"Now available in the Ring Appstore"` copy + official badge/UTMs; fire segmented waitlist blast; start Search & Wave 1 creators. |
| **Cold Paid Acquisition Cutoff** | **Sun, Apr 25, 2027** | Pause cold paid ads to eliminate late buyer's remorse before the clawback window; keep support & retention at 100%. |
| **Challenge MRR Snapshot** | **Sat, May 1, 2027 (11:59:59 PM ET)** | Final audit-proof active paid accounts (≥100) and counted MRR (capped at $25/account). |
| **Post-Snapshot Clawback Window** | **Sun, May 2 – Sat, May 15, 2027** | Zero non-critical deploys; white-glove support & pre-renewal value digests to protect every account from refunds/cancels. |

---

## 4. Landing Page & Ring Appstore Listing CRO (Hard-Paywall Conversion Architecture)

Because Everkeep uses a **0-day free trial**, our landing page must neutralize skepticism *before* the customer clicks into the Ring Appstore:

1. **Interactive Sample Incident Packet (Zero-Login Proof):** Let visitors inspect a realistic sample Incident Packet (PDF summary + clip timeline + gap report + checksum manifest) directly on `everkeep.app` so they see why Everkeep is worth `$2.99/cam` over basic `$1.99` backup apps.
2. **Transparent Price Calculator + Honest "What We Can & Can't Do" Box:**
   - Interactive slider: `3 cameras = $8.97/mo via Ring Appstore — cancel anytime in Ring My Apps; sensors included free.`
   - Plain pre-checkout check: *"Starts saving new motion & doorbell clips from today. Requires an active paid Ring plan and works on cameras with standard Ring cloud storage (cameras using TAKE / End-to-End Encryption are not yet supported by Ring Appstore apps)."*
3. **Calm, Factual Design Tone (Aligned with PR #3):** Clean folder aesthetic, no sirens or fear-mongering, WCAG 2.2 AA contrast, clear 3-step visual handoff reminding users to **select all cameras they want protected** inside the Ring Appstore checkout.
4. **Correct Account-Linking Entry Point:** Never place a `"Connect Ring"` button on `everkeep.app` (PR #3 §4.1). Every CTA uses the official **Ring Appstore badge** (with UTMs) linking directly to our Ring Appstore listing so Ring initiates the passwordless one-way link.
5. **PC/NAS Copy Contingent on Ring Confirmation:** Lead with **Google Drive (works immediately on your phone)**; only feature Windows PC / NAS local folders in launch ads once Ring confirms companion-program eligibility.

---

## 5. March 1 – April 25 MRR Sprint & May 1–15 Anti-Clawback Playbook

### 5.1 Sprint Execution Cadence (2027 Verified Dates)

| Sprint Phase | Dates (2027) | Budget Deployed | Execution Focus | Target Gate |
|---|---|---:|---|---|
| **Phase 1: Launch Shockwave** | **Mon Mar 1 – Sun Mar 14** (Weeks 1–2) | ~$700 ($475 Wave 1 Creators + $225 Search) | Full US Rollout live. Fire segmented waitlist blast (3–8 cam non-TAKE Ring owners first). Wave 1 creators publish Mar 1–5. Start Google Search ($16/day). Post compliant incident-first organic threads on Reddit/LinkedIn. Daily real-time webhook + UTM funnel audit. | LP→Store CTR ≥15%; Link completion ≥85%; fix any onboarding friction within 24h. |
| **Phase 2: Channel Pruning & Multi-Cam Blitz** | **Mon Mar 15 – Sun Mar 28** (Weeks 3–4) | ~$725 ($325 Wave 2 Creators + $200 Search + $200 Landlord/STR) | **Mar 18 Kill-Switch:** Cut any keyword/ad group with Household CAC > $25 or CPPD > $10. Wave 2 creators go live (Mar 18–23). Landlord/STR newsletters + outreach blitz. Start warm retargeting once LP ≥500 consented visitors. Monitor Mar 1 cohort renewals (Mar 25–31). | Month-1 retention ≥85%; track toward ≥80 unique paid accounts by Mar 28. |
| **Phase 3: Peak Scale & Reserve Deployment** | **Mon Mar 29 – Sun Apr 11** (Weeks 5–6) | ~$775 ($225 Search + $150 Landlord/STR + $100 Retargeting + $300 Reserve) | Deploy **$300 Dynamic Scaling Reserve** into the #1–#2 proven channels (optimizing both unique accounts past 140 AND 3–8 cam density). Trigger in-app **"Protect All Your Cameras"** expansion prompt to 1–2 cam users who have uncovered Ring cameras (zero-CAC expansion MRR). | Pass **125+ unique paid accounts**; lift avg cameras/account toward 3.2+. |
| **Phase 4: High-Intent Finish & Cutoff** | **Mon Apr 12 – Sun Apr 25** (Weeks 7–8) | ~$300 ($100 Search + $100 Retargeting + $100 Reddit/Re-engagement) | Final high-intent Search + warm retargeting + waitlist non-converter follow-up (never mention the contest or May 1 deadline). **Sun Apr 25: Pause all cold paid spend** so late impulse buyers don't trigger May 1–15 clawbacks. | **140+ unique paid accounts** cleanly activated & saving clips. |
| **Phase 5: Snapshot & Clawback Lockdown** | **Mon Apr 26 – Sat May 15+** | **$0 Paid Ads** | Release freeze on non-critical changes. 4-hour support response SLA. Proactive sync-health checks and Day-25 pre-renewal value digests for every active April subscriber. Final reconciliation against Ring Reports & Subscriptions API. | **≥90% retention** through May 15; **<2% refund/clawback rate**; audit-clean ledger. |

### 5.2 Retention & Anti-Clawback Defense (Mapped to Ring's 7 Cancellation Reasons)

Ring Developer Portal reports (`dev_portal/reports.md`) categorize churn into **7 exact customer-selected reasons** plus **Cascading Cancellations** (when a user's Ring plan lapses):

| Ring Cancellation Reason | Customer Tooltip in Ring App | Everkeep Proactive Defense |
|---|---|---|
| **Reliability** | *"Kept losing connection, missed events, or sent false alerts"* | Silent background OAuth token refresh; real-time monitor for missed webhooks/Google Drive failures; always-visible UI health line (*"Last clip saved 8 min ago"*); 4-hour support intervention. |
| **Accuracy** | *"Wasn't accurate enough"* | Honest gap logs in every Incident Packet (*"NOT SAVED: camera offline"*); human-readable Ring device names; zero hype or unverified AI claims. |
| **Redundancy** | *"Ring already does this for free"* | Every weekly digest & dashboard header reinforces what Ring does **not** do: automatic copy in **your own Google Drive/PC** + 1-click organized **Incident Packets**. |
| **Engagement** | *"Didn't use it enough to justify paying"* | Proactive **Weekly Vault Summary** (*"Your Vault saved X clips to your Google Drive this week — zero action needed"*), respecting Ring's **max 1 routine email/SMS per day** cap + granular opt-down controls (`ux-design-guide.md`). |
| **Price vs. value** | *"Too expensive for the value I got"* | Transparent upfront pricing before payment + **Day-25 Pre-Renewal Summary** (5 days before billing) showing total clips preserved and instant packet readiness. |
| **Setup friction** | *"Hard to set up or use"* | Passwordless Ring linking (zero forms/passwords), mobile-first Google Drive setup in 2 taps, **Day-0 "First Clip Saved" confirmation**, and automated 2-hour rescue help email if 0 clips saved or TAKE encryption is detected. |
| **Other / TAKE Surprise** | *"Other"* (or discovering encrypted camera isn't saving) | Pre-checkout TAKE warning + instant in-app **"Not being saved (encrypted)"** alert with neutral link to Ring's instructions + <4h human support via `support@everkeep.app`. |
| **Cascading Cancellation** | Underlying Ring Protect/Home plan cancelled | Target 2+ month paid Ring owners; on `subscription_deactivated` due to Ring plan lapse, clearly direct user to Ring app to reactivate (`ux-design-guide.md`). |

### 5.3 Attribution & Audit-Proof Ledger (Closing Ring's 5-Day Report Lag)

Ring's native weekly reports (`dev_portal/reports.md`) cover Sunday–Saturday and publish **Thursday 10 PM PST** (too slow for daily ad optimization). We run a dual-layer setup:
1. **Real-Time Daily Layer:** Strict UTM taxonomy across every link (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`), privacy-first LP funnel analytics (isolated from Ring API data), live `subscription_activated` / `subscription_deactivated` webhook logging + daily `GET /v1/accounts/me/subscriptions` snapshots tracking **Unique Paid Accounts**, **Total Paid Devices**, and **Contest-Counted MRR (`min(devices × $2.99, $25)`)**, plus a 1-click optional onboarding attribution prompt (*"How did you find Everkeep?"*).
2. **Official Audit Layer:** Archive `ring-appstore-report-week-of-<yyyy-mm-dd>.pdf` every Friday morning and reconcile against our webhook ledger. Keep complete invoices, creator contracts, and Ring PR approval emails for Challenge audit readiness (zero fake accounts, bots, or reimbursement schemes).

---

## 6. Setup Requests Routed via Chief of Staff (Now vs. Pre-Launch vs. Launch)

*Per standing operating rules, all Founder setup requests below are coordinated exclusively through **Chief of Staff** (`agent-6fd6c73e-8281-4a1b-a43f-c82220e42d5e`), sequenced by dependency with zero artificial internal deadlines.*

### Phase A: Needed ASAP (Unblocks Pre-Launch Site, Waitlist & Certification Prep)

| # | Item | Specific Tool / Account | Why Needed ASAP | Est. Cost | Key Note |
|---:|---|---|---|---:|---|
| **1** | **Primary Domain & DNS** | Cloudflare Registrar (neutral name, e.g., `everkeep.app`) | Shared with Core Eng (PR #2 item 8) for pre-launch site, Ring OAuth URLs, privacy/deletion pages, and email DNS (SPF/DKIM/DMARC). | ~$12–$20/yr | **Zero "Ring" or "Amazon"** in domain (`Program Requirements §3`). |
| **2** | **Branded Email Inboxes** | Google Workspace / Cloudflare Routing (`support@`, `privacy@`, `abuse@`, `partners@`) | Shared with Core Eng (PR #2 item 9) for Ring listing contact, Ring PR submissions, and YouTube creator outreach. | $0–$7/mo | Configure SPF/DKIM/DMARC before waitlist launch. |
| **3** | **Ring Billing & Tax Setup** | Amazon Developer Console (US Entity/Individual W-9 + **Stripe Connect**) | Paid apps cannot be approved/published until W-9 + Stripe Connect + single monthly plan are complete (`dev_portal/billing.md`). | $0 | **Do NOT submit plan price until Founder approves Design Board v1 (`$2.99/cam, 0-day trial`)** — cannot edit after Submit. |
| **4** | **Landing Page Hosting** | Cloudflare Pages or Vercel | Hosts pre-launch problem-led site, Risk & TAKE Audit quiz, Sample Incident Packet, and SEO guides. | $0 (Free tier) | Fast edge HTTPS; zero server ops. |
| **5** | **Privacy-First Web Analytics** | PostHog (Free tier) or Plausible | Tracks LP funnel, quiz segmentation, and UTM CTA clicks without Ring API data leakage. | $0–$9/mo | Strictly isolated from Ring API data (`Content Policy §4.1.2`). |
| **6** | **Email ESP** | Resend (Free/Pro) or Loops/Brevo (or AWS SES coordinated with Core Eng) | Waitlist capture + Day-0 / Weekly / Day-25 retention digests with 1-click CAN-SPAM opt-out & opt-down preferences. | $0–$20/mo | Enforce ≤1 routine email/day (`ux-design-guide.md`). |
| **7** | **Brand Reddit Account** | Reddit (`u/EverkeepApp` or Founder's account) | Build genuine non-promotional community karma ASAP before any post-approval launch posts. | $0 | Zero Ring app mentions before certification approval. |

### Phase B: Needed Pre-Launch (Prior to Feb 9–11 PR Cutoff & Mar 1 Launch)

| # | Item | Specific Tool / Account | Why Needed Pre-Launch | Est. Cost | Hard External Dependency |
|---:|---|---|---|---:|---|
| **8** | **Ring PR Approval Thread** | Email to primary Ring contact + `rbks-pr-team@amazon.com` | Mandatory **10–12 business day** approval for hero/setup video and Wave 1 YouTube creator videos. | $0 | Must submit no later than **Feb 9–11, 2027** for Mar 1 launch. |
| **9** | **Official Ring Creative Kit** | Ring Developer Portal (`RingAppstore_Badge_US_EN.zip`) + `ring.com/press` renders | Required for compliant LP badge, video frames, and creator kits. | $0 | Needed before video editing / Feb 9–11 PR submission. |
| **10** | **Google Ads Account** | Google Ads (US billing + Advertiser Verification) | Verification takes 3–7 business days; pre-stage campaigns **PAUSED** for instant Mar 1 switch-on. | $0 setup ($750 spend) | Keep all Ring-mentioning campaigns paused until approval + Mar 1. |
| **11** | **Meta Business Manager** | Meta Business Suite (warm LP retargeting only) | Account verification + LP pixel QA on `everkeep.app` only. | $0 setup ($200 spend) | Marketing site pixel only; zero Ring API data. |
| **12** | **Creator Payout Method** | 1-page creator brief/agreement + PayPal/ACH/Stripe | Clean, auditable invoices for Wave 1 & Wave 2 micro-creators. | Within $800 creator budget | Contract requires Ring PR approval + FTC disclosure. |

### Phase C: Launch Activation (Mar 1, 2027)

| # | Item | Action Required |
|---:|---|---|
| **13** | **Production Ring Appstore URL** | Pull live URL from `Publish → View in Appstore` and bind UTM links across LP, emails, ads, and creators. |
| **14** | **Ring Weekly Reports Access** | Confirm `Reports` tab is active (`Administrator`/`Developer` role required) and archive PDFs every Friday. |
| **15** | **Optional Reddit Ads Account** | Activate only if Week 2–3 organic traction justifies a capped $100 test. |

---

## 7. Cross-Team Alignment Summary (PR #1 + PR #2 + PR #3)

- **Aligned with Product & Design Lead (PR #3):** Locked planning around **$2.99/cam/mo (0-day trial)**, **incident-file-first** positioning, **100-paying-account minimum gate + $25/account (8-cam) cap**, **TAKE encryption pre-checkout screening**, **forward-only saving copy**, **Google Drive mobile-first default**, and **off-Appstore acquisition focus** (since Appstore browsing alone won't clear 100 accounts).
- **Aligned with Core Engineer (PR #2):** Shared domain (`#1`) and email (`#2`), shared $500 tooling/infra cushion reconciled via Chief of Staff, passwordless Ring-initiated linking (no `"Connect Ring"` button on LP), and real-time webhook/Subscriptions API tracking.
- **Aligned with Standing Directives:** Single point of contact via **Chief of Staff**, **zero artificial internal deadlines** (hard external Ring dates only), and **light-touch advisory-only Compliance**.
