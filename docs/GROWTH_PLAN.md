# Everkeep Growth Engine & Paid Acquisition Plan

**Owner:** Growth & Paid Ads Lead  
**Target Outcome:** Maximize audit-proof **May 1, 2027 Monthly Recurring Revenue (MRR)** from US Ring camera owners with **2+ month old paid Ring plans**, resilient through the **May 1–15, 2027 two-week refund/cancel clawback window** ($250,000 Ring Appstore Challenge Grand Prize).  
**Total Cash Envelope:** **$3,000** (inclusive of growth infrastructure/tooling and acquisition spend).  
**Billing Model Constraint:** Hard paywall (**0-day free trial**), single fixed USD **monthly per-device (camera/doorbell)** plan via Ring Billing (`10%` Ring fee; sensors included free; payouts settle ~30 days post-sale via Stripe Connect).  
**Compliance Baseline:** Verified against `ring-appstore-knowledge` MCP (`marketing-guidelines.md`, `ring-appstore-schedule.md`, `program-requirements.md`, `content-policy.md`, `billing.md`, `publish.md`, `reports.md`, `ux-design-guide.md`, `customer-lifecycle-analytics.md`).

---

## 1. Executive Thesis: How $3,000 Wins Under a Hard Paywall

Three structural mechanics of the Ring Appstore and Challenge rules dictate every dollar we spend:

1. **Per-Device Billing = Multi-Camera Density Is Our Biggest Lever.**  
   Ring Billing charges per camera or doorbell per month (`dev_portal/billing.md`). Acquiring one 5-camera homeowner or one 8-camera landlord/STR host generates **5× to 8× the MRR** of a 1-doorbell owner for roughly the same Customer Acquisition Cost (CAC). Therefore, our North Star efficiency metric is **Cost per Paid Device (CPPD)** and **MRR per $1 Spent**, not raw customer count.
2. **Hard Paywall (0-Day Trial) Kills Cold Impulse Ads.**  
   Without a free trial, broad social prospecting (e.g., cold Meta/TikTok ads to casual 1-doorbell owners) converts poorly (~0.5%–1.5%) and burns cash. Under a 0-day paywall, conversions come from **two high-leverage sources**:
   - **Active High-Intent Pain** (US Ring owners actively searching how to stop 180-day auto-deletion, bulk-download clips, or build timestamped evidence packets for insurance/HOA/landlord disputes).
   - **High-Trust Live Demonstration** (trusted smart-home YouTube creators demonstrating Everkeep working live on real Ring cameras + an interactive web demo before the user ever taps into the Ring Appstore).
3. **2+ Month Paid Ring Plan Eligibility & Cash-Flow Timing.**  
   - **Tenure filter:** Contest qualifying MRR requires US Ring owners with **2+ month old paid Ring plans**, and Ring's **cascading cancellation** (`dev_portal/ux-design-guide.md`) automatically deactivates Everkeep if a customer cancels their Ring plan. We must actively exclude new hardware buyers and 30-day Ring trialists via negative keywords and audience framing.
   - **Cash-flow lag:** Ring settles payouts via Stripe Connect **~30 days after sale** (`ring-appstore-schedule.md §6.d`). March MRR cannot be counted on to fund March ad spend, and April MRR arrives too late for April spend. The $3,000 cash war chest must self-fund the entire launch-to-snapshot sprint.

```mermaid
flowchart LR
    A["Pre-Approval (Jan-Feb 2027)<br/>Problem-Led SEO + Risk Calculator<br/>(Zero Ring App Promotion)"] --> B["Waitlist Segmented by<br/>Camera Count & Tenure"]
    C["Launch Day (Mar 1, 2027)<br/>PR-Approved YouTube Creators<br/>+ Google High-Intent Search<br/>+ Landlord/STR Outreach"] --> D["Everkeep Landing Page<br/>Interactive Demo + Transparent<br/>Per-Camera Pricing"]
    B -->|"Post-Approval Launch Email"| D
    D -->|"Ring Appstore Badge + UTM"| E["Ring Appstore Listing<br/>Hard Paywall (0-Day Trial)<br/>Multi-Camera Selection"]
    E -->|"One-Way Account Link +<br/>subscription_activated"| F["Everkeep App<br/>Day-0 First-Backup Proof<br/>+ Weekly Vault Digests"]
    F --> G["May 1, 2027 MRR Snapshot<br/>+ May 1-15 Clawback Defense"]
```

---

## 2. $3,000 Budget Allocation & Channel Ranking Matrix

### 2.1 Total $3,000 Cash Envelope Breakdown

| Budget Bucket | Allocation | % of Total | Purpose & Cash Discipline |
|---|---:|---:|---|
| **1. YouTube Smart-Home & Security Micro-Creators** | **$850** | 28.3% | 4–6 targeted US creators (10k–100k subs) doing dedicated tutorials or 60–90s integrated live demos with pinned UTM Ring Appstore links. |
| **2. Google Search Ads (High-Intent Pain)** | **$800** | 26.7% | US-only exact/phrase search targeting Ring backup, 180-day clip expiration, bulk export, and incident documentation queries. |
| **3. Landlord, STR & SMB Multi-Cam Acquisition** | **$350** | 11.7% | Niche landlord/Airbnb newsletters, property-manager forums, and direct founder outreach targeting 4–12+ camera accounts. |
| **4. Warm Retargeting (Meta + YouTube)** | **$200** | 6.7% | Strictly consented website/waitlist/demo visitors who did not yet activate in the Ring Appstore (zero cold prospecting; zero Ring API data). |
| **5. Reddit & Community Growth (+ Optional Test)** | **$150** | 5.0% | Organic value-first presence across Ring/smart-home/landlord communities + capped micro-test on `r/Ring`/`r/homesecurity` only if CPC < $0.60. |
| **6. Dynamic Scaling Reserve (Weeks 5–7)** | **$300** | 10.0% | Locked until March 22 attribution review; deployed 100% into the top 1–2 channels with lowest proven Cost per Paid Device. |
| **7. Growth Infra, Domain & Marketing Tooling** | **$350** | 11.7% | Domain registration, email ESP, privacy-first analytics, demo video/listing polish, and UTM/attribution tooling (reconciled with Core Eng). |
| **TOTAL** | **$3,000** | **100.0%** | **Zero reliance on Ring 30-day payout cycle.** |

> **Reallocation Guardrail:** Any paid ad group exceeding **$15 Cost per Paid Device (CPPD)** after $75 of spend (or >3.5-month payback at our locked price) is paused immediately and its remaining budget moves to the Dynamic Scaling Reserve.

---

### 2.2 Channel Ranking Matrix (Modeled Planning Estimates)

*Note: All CAC, camera density, and conversion figures below are **modeled planning targets** (not historical actuals) used to rank channel efficiency under a 0-day hard paywall. Actual channel weights will adjust weekly using live webhook + UTM attribution.*

| Rank | Channel | Budget | Expected Household CAC (Est.) | Avg. Cameras / Household (Est.) | Est. Cost / Paid Device (CPPD) | Hard-Paywall Conv. Likelihood | 2+ Mo Paid Ring Plan Match | Primary Risk & Mitigation |
|---:|---|---:|---:|---:|---:|---|---|---|
| **1** | **YouTube Micro-Creators (Live Ring Tutorials)** | $850 | $14 – $24 | 3.5 – 4.5 | **$3.50 – $6.00** | **High** (trust + visual proof overcomes 0-day paywall) | **Very High** (viewers actively optimizing existing Ring setups) | **10–12 business day Ring PR approval** required on sponsored app videos → lock scripts by Feb 5, submit cuts by Feb 10–11. |
| **2** | **Landlord / STR / SMB Outreach & Niche Newsletters** | $350 | $20 – $35 | 5.0 – 8.0+ | **$3.50 – $6.50** | **High** (business expense; clear ROI on 1 saved dispute) | **Very High** (multi-property owners pay Ring Home Standard/Premium long-term) | Slower sales cycle & smaller volume → start warm problem-led relationship building in Jan/Feb; launch offer Mar 1. |
| **3** | **Google Search Ads (High-Intent Pain Keywords)** | $800 | $22 – $35 | 3.0 – 4.0 | **$6.00 – $10.00** | **High** (capturing acute pain at moment of search) | **High** (people searching 180-day export/backup already have mature paid plans) | High CPCs on generic terms (`"ring camera"` = wasted spend) → exact/phrase match only + strict negative keyword list. |
| **4** | **Organic Reddit, Smart-Home Forums & Waitlist** | $150 | $0 – $10 (organic) / $20–$30 (test ads) | 3.0 – 4.0 | **$0.00 – $7.50** | **Medium-High** (transparent founder posts convert well if genuinely helpful) | **Very High** (`r/Ring` subscribers are disproportionately multi-cam paid owners) | Subreddit self-promo bans → build genuine non-promotional karma in Jan–Feb; follow `r/Ring` rules strictly; never astroturf. |
| **5** | **Warm Retargeting (Meta / YouTube)** | $200 | $12 – $22 (incremental) | 3.0 – 4.0 | **$3.50 – $6.50** | **Medium-High** (recovers high-intent LP visitors who got distracted) | **High** (inherits tenure quality of Search/YouTube/Waitlist traffic) | Small audience pool early + Ring `Content Policy §4.1.2` privacy rules → launch only once LP hits ≥500 consented visitors; never upload Ring API data. |
| **—** | **Cold Meta / TikTok / Broad Display Ads** | **$0 (Excluded)** | $45 – $90+ | 1.2 – 1.8 | **$28.00 – $65.00+** | **Very Low** (0-day paywall crushes cold impulse clicks) | **Low** (heavy overlap with 1-cam/non-paid/trial owners) | **Explicitly rejected** to protect the $3,000 war chest. |

---

### 2.3 Channel Execution Blueprints

#### Channel 1: YouTube Smart-Home & Security Micro-Creators ($850)
- **Why #1:** Under a hard paywall, seeing Everkeep actually back up Ring clips and export a timestamped incident packet on screen eliminates buyer hesitation. Micro-creators (10k–100k US subs) charge $100–$250 for a dedicated 60–90s integration or spotlight—far cheaper per paid device than mega-influencers—and their tutorial videos rank in YouTube/Google search throughout March and April.
- **Target Creator Profile:** US-based smart-home tech reviewers, Ring tutorial channels, home-security/DIY channels, and Airbnb/landlord ops creators whose recent videos cover *"Ring Protect price increase"*, *"Ring video storage limit"*, *"Best Ring camera settings"*, or *"Short-term rental security setup"*.
- **Deal Structure:**
  - Wave 1 (3 creators × $150–$200 = ~$500): Videos live **March 1–5** (submitted to Ring PR by **Feb 10–11**).
  - Wave 2 (2 creators × $150–$175 = ~$350): Videos live **March 18–25** (submitted to Ring PR by **March 1–3**), iterating on Wave 1's highest-converting hook.
  - Every creator receives: (a) clean UTM-tagged Ring Appstore badge/link in description + pinned comment, (b) Ring Marketing Guidelines compliance brief (must say `"in the Ring Appstore"`, include Ring Appstore badge in opening & closing frames, never imply Ring endorsement, never show competitor cameras in the same visual frame).

#### Channel 2: Google Search Ads — High-Intent Pain Capture ($800)
- **Campaign Structure (US Only, Exact & Phrase Match Only, Manual CPC / Max Clicks with CPC Cap `$1.25–$2.00`):**
  - **Ad Group A — Backup & 180-Day Expiration Pain:** `"backup ring videos automatically"`, `"save ring videos permanently"`, `"ring 180 day video backup"`, `"archive ring camera footage"`, `"auto download ring videos"`.
  - **Ad Group B — Bulk Export & Clip Management:** `"download all ring videos at once"`, `"bulk download ring clips"`, `"export ring camera history"`, `"ring video backup to cloud"`.
  - **Ad Group C — Incident Documentation & Evidence:** `"ring video for insurance claim"`, `"export ring video for police"`, `"ring incident documentation"`, `"ring camera backup for landlords"`, `"airbnb ring camera backup"`.
- **Mandatory Negative Keyword List (Protects 2+ Month Paid Ring Plan Eligibility & Hard-Paywall CVR):**
  - `free`, `without subscription`, `no subscription`, `no plan`, `cancel ring`, `bypass`, `hack`, `cheap`, `discount`, `coupon`, `setup`, `install`, `wiring`, `battery`, `chime`, `review`, `vs wyze`, `vs arlo`, `vs blink`, `vs eufy`, `customer service`, `login`, `app down`.
- **Ad Copy Compliance (`dev_portal/marketing-guidelines.md`):**
  - Approved phrases: `"Compatible with Ring Cameras"`, `"Available in the Ring Appstore"`, `"New to the Ring Appstore"`.
  - Prohibited phrases: Never `"Powered with Ring"`, `"Built with Ring"`, `"Official Ring"`, `"Best"`, `"First"`, `"Only"`, or naming/disparaging competitors (`Footage Forever`, `Vault`, `VideoArchiver`).

#### Channel 3: Landlord, STR & SMB Multi-Camera Outreach ($350)
- **Why Multi-Cam Gold:** A single landlord with 3 properties × 3 Ring cameras = **9 paid devices** ($26.91–$44.91/mo MRR depending on locked price). Closing just 20–30 multi-property accounts can rival hundreds of 1-camera homeowners.
- **Tactics:**
  - $250 for 2–3 targeted classified/sponsor slots in US landlord, Airbnb/STR host, or small-business property-ops newsletters (e.g., short-term rental host digests, local REI association bulletins).
  - $100 for lightweight outreach tooling / direct founder outreach to active property managers and STR hosts in BiggerPockets, Facebook landlord/Airbnb host groups (strictly following group rules), and LinkedIn (`dev_portal/marketing-guidelines.md` explicitly supports organic LinkedIn posts for professionals).
  - **Value Framing:** *"One lost damage-claim or slip-and-fall clip after Ring's deletion window costs thousands. Everkeep automatically archives every property's Ring footage and builds timestamped incident packets in 60 seconds."*

#### Channel 4: Reddit & Smart-Home Community Engine ($150)
- **Organic Playbook (Zero Spam, High Credibility):**
  - Establish clean Founder/Brand account (`u/EverkeepApp` or Founder's real account) in **January–February** by giving genuinely helpful, non-promotional answers about video backup best practices, insurance documentation, and storage hygiene.
  - **Post-Approval Only (March 1+):** Publish transparent "Show & Tell / I built this" posts where permitted (`r/Ring`, `r/smarthome`, `r/homeautomation`, `r/homesecurity`, `r/Landlord`, `r/AirBnB_Hosts`), strictly respecting each subreddit's self-promotion rules and Ring's Reddit guidelines (`marketing-guidelines.md`).
  - **Optional $150 Reddit Ads Micro-Test (Week 2–3):** Target `r/Ring` + `r/homesecurity` desktop/mobile feed with a clean 15-second screen-capture demo (PR-approved) ONLY if CPC stays under $0.60 and produces verified conversions; otherwise reallocate to Search/Creators.

#### Channel 5: Warm Retargeting — Meta & YouTube ($200)
- Triggered only after our landing page accumulates ≥500 consented visitors (approx. Week 2–3).
- Retargets visitors who viewed the interactive demo or pricing section on our website and clicked away before completing Ring Appstore checkout.
- **Strict Ring Privacy Firewall (`Content Policy §4.1.2`):** Retargeting pixels run ONLY on our marketing landing page (`everkeep.app`) with clear cookie consent. **Zero Ring API data, device counts, camera feeds, or unconsented Ring customer data may ever be sent to Meta, Google, or any ad network.**

---

### 2.4 Modeled Unit Economics & May 1 MRR Sensitivity (Illustrative)

*Pending Product, Pricing & Design Lead's locked per-device price (competitors in `docs/CHARTER.md` sit at `$1.99–$2.99/dev/mo`; differentiated Everkeep incident-documentation pricing may land between `$2.99` and `$4.99/dev/mo`). All numbers below are **modeled planning scenarios** assuming **$2,650** net deployable acquisition cash ($3,000 minus $350 infra/tooling) and **85% Month-1 retention** through May 1 + May 15 clawback.*

| Scenario | Blended CPPD (Paid Channels) | Paid Devices (Paid Channels) | Organic / Waitlist / Expansion Devices | Retained Active Devices on May 1 (85% Net) | Est. May 1 Gross MRR @ $2.99/dev | Est. May 1 Gross MRR @ $3.99/dev | Est. May 1 Gross MRR @ $4.99/dev |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Conservative** | $10.00 | 265 | 100 | **310** | $927 | $1,237 | $1,547 |
| **Base Target** | $6.50 | 408 | 220 | **534** | $1,597 | $2,131 | $2,665 |
| **Stretch (Multi-Cam Hit)** | $4.25 | 624 | 400 | **870** | $2,601 | $3,471 | $4,341 |

> **Takeaway for Pricing Alignment:** Moving average household density from **1.5 cameras → 3.5 cameras** AND defending Month-1 retention from **75% → 90%** increases May 1 MRR by **~2.8× on the exact same $3,000 budget**. Growth and Product must treat multi-camera selection at checkout and Day-0 activation as Tier-1 priorities.

---

## 3. Compliant Pre-Launch Waitlist & Content Strategy (Now – Ring Approval)

### 3.1 Non-Negotiable Ring Marketing & Legal Rules

Verified directly from Ring Appstore documentation (`ring-appstore-knowledge` MCP):

| Rule Source | Exact Requirement | Operational Impact on Everkeep |
|---|---|---|
| **Ring Appstore Schedule §4** | *"You may not sell, make available, or promote any Ring In-App Product prior to receiving our approval."* | **HARD STOP before certification approval:** Zero public mention of a Ring Appstore app, zero Ring Appstore badges, zero "Coming soon to Ring Appstore" ads/posts/waitlists. |
| **Marketing Guidelines (Video & PR)** | Submit any **video featuring a Ring app** or **press release about the Ring app** **10–12 business days** before publication to primary Ring contact or `rbks-pr-team@amazon.com`. | Lock launch promo video, setup walkthrough video, and Wave 1 YouTube creator cuts by **Feb 10–11, 2027** for March 1 release. |
| **Program Requirements §3** | Product name, description, domain name, logo, or branding must NOT include or resemble `"Ring"`, `"Amazon"`, or Amazon trademarks. | Domain must be neutral (e.g., `everkeep.app`, `geteverkeep.com` — **never** `ringbackup.com` or `everkeepring.com`). |
| **Marketing Guidelines (Copy)** | Say `"in the Ring Appstore"` (never `"on"`). Always spell out `"Ring Appstore"`. Allowed: `"Compatible with Ring cameras"`, `"Integrates with Ring devices"`, `"New to the Ring Appstore"` (first 3 months). Forbidden: `"with Ring"` implying endorsement (`"Powered with Ring"`, `"Built with Ring"`, `"Exclusive to Ring"`), `"associate"`, unsubstantiated claims (`"first"`, `"best"`, `"only"`), Ring user/sales stats, Ring exec quotes, competitor disparagement. | Every landing page headline, ad, email, and creator script passes a mandatory Compliance Gate review with the Compliance & Certification Lead before publishing. |
| **Marketing Guidelines (Badge & Imagery)** | Exactly **1** Ring Appstore badge per layout/video, subordinate placement, unmodified (no shadow/rotate/recolor/animate), min `100px` (1×) / `200px` (2×) / `1.0 in` print, margin ≥ `1/4` badge height. Video: badge in **opening and closing frames**. Use official renders from `ring.com/press`; **no other companies' products in the same visual asset**. Link digital badges to listing with **UTM parameters**. | Build a single approved Creative Kit folder in repo/assets so creators and ads never break badge or imagery specs. |
| **Content Policy §4.1.2** | *"Data gathered from Ring cameras or other integrated devices may not be used for marketing, advertising, or use-based data mining without explicit consent."* | Complete architectural separation between Ring API data and ad platforms (Google/Meta/Reddit pixels). |
| **Contest Official Rules & Charter** | Audit-proof MRR only; zero fake accounts, bots, or prohibited reimbursement schemes. | Friends & Family / Beta outreach uses genuine user signups and clean referral tracking; zero kickbacks or cash-back rebates for subscribing. |

---

### 3.2 Pre-Approval Waitlist Architecture ("Problem-Led Capture")

How do we build a high-converting list of US multi-camera Ring owners in **January–February 2027** with **zero violation of Schedule §4**?

1. **Category-Level Positioning (Zero Ring App Mention Until Approved):**
   - Launch `everkeep.app` (neutral smart-home video archiving & incident documentation brand) positioned around the **problem**, not an unapproved Ring Appstore listing:
     > *"Never lose critical security camera footage when cloud retention expires. Automated archiving and timestamped incident packets for homeowners, landlords, and small businesses."*
2. **High-Signal Lead Magnet: "Cloud Camera Retention & Incident Readiness Audit" (Interactive Quiz/Calculator):**
   - 4 quick questions that qualify and segment leads before launch:
     1. *How many security cameras do you actively manage?* (`1`, `2–3`, `4–7`, `8+` → tags Multi-Cam VIPs!)
     2. *Primary use case?* (`Home security`, `Rental / Airbnb`, `Small business`, `HOA / insurance documentation`)
     3. *How long have you been on a paid cloud camera plan?* (`Under 2 months`, `2–12 months`, `1+ year`, `No cloud plan` → identifies **2+ month paid tenure**!)
     4. *Which camera platform(s) do you use?* (Multi-select checkbox including Ring, Nest, Arlo, Wyze, Eufy, Other → organically identifies Ring owners without claiming or promoting a Ring integration!)
   - Output: Instant personalized checklist (*"Your Footage Risk Score + Free PDF: The 5-Step Insurance & Police Video Evidence Checklist"*) + opt-in checkbox for product launch notifications.
3. **Pre-Approval SEO & Educational Content (Published Jan 10 – Feb 15, 2027):**
   - Publish 5 high-intent evergreen guides so Google indexes our domain before March 1 paid search begins (improving Google Ads Quality Score and lowering CPC!):
     1. *How Long Do Cloud Security Cameras Keep Video? Retention Windows & Backup Options Compared (2027)*
     2. *How to Package Home Security Footage for Insurance Claims & Police Reports (With Timestamp Integrity)*
     3. *Landlord & Airbnb Host Guide: Protecting Multi-Property Camera Footage Without Losing Evidence*
     4. *How to Avoid Losing Important Security Clips When Changing Cloud Plans*
     5. *Local vs. Automated Cloud Video Archiving: Cost, Privacy, and Reliability Breakdown*
4. **Pre-Approval Nurture & Post-Approval Switch-Flip:**
   - **Before Ring Certification Approval:** Waitlist emails deliver purely educational content (evidence checklists, storage tips) — zero Ring Appstore promotion.
   - **Beta Rollout Gate (Up to 10 Real Users, `dev_portal/publish.md`):** Immediately upon certification approval, invite up to **10 qualified multi-camera Ring owners** (Founder network + top waitlist responders) via Ring's official **Beta Enrollment URL** to test the real 0-day hard paywall checkout, verify `subscription_activated` webhooks, catch setup friction, and gather authentic quotes/testimonials for March 1 launch.
   - **Launch Day Switch-Flip (March 1, 2027 — Full US Rollout Live):** Update `everkeep.app` with approved `"Now available in the Ring Appstore"` messaging, official Ring Appstore badge + UTMs, PR-approved demo video, and send segmented launch emails (Multi-Cam 2+ Month Paid Ring owners first!).

---

### 3.3 Ring PR Video & Press Release Approval Calendar (10–12 Business Day Lead Time)

Every video featuring Everkeep interacting with a Ring device (our own hero/setup video + sponsored YouTube creator videos) must be submitted to `rbks-pr-team@amazon.com` (and our primary Ring Appstore contact) **10–12 business days** before publication:

| Asset | Target Live Date | Latest Submission to Ring PR (12 Bus. Days Prior) | Owner & Gate |
|---|---|---|---|
| **Everkeep Hero Demo + Setup Walkthrough Video** (for LP + Ring Appstore listing) | **Mon, Mar 1, 2027** | **Thu, Feb 11, 2027** (buffer: submit **Tue, Feb 9**) | Product + Growth + Compliance Lead |
| **Wave 1 YouTube Creator Videos (3 creators)** | **Mon–Fri, Mar 1–5, 2027** | **Thu, Feb 11, 2027** (drafts due from creators Feb 8) | Growth Lead + Compliance Lead |
| **Launch Press Release** (optional, only if issuing a Ring-focused release) | **Mon, Mar 1, 2027** | **Thu, Feb 11, 2027** | Growth Lead + Founder + Compliance Lead |
| **Wave 2 YouTube Creator Videos (2 creators)** | **Thu–Tue, Mar 18–23, 2027** | **Tue, Mar 2, 2027** | Growth Lead + Compliance Lead |
| **15-Sec Paid Retargeting / Reddit Video Cut** | **Mon, Mar 15, 2027** | **Wed, Feb 24, 2027** | Growth Lead + Compliance Lead |

*Calendar verified against 2027 US calendar (accounting for Presidents' Day, Mon Feb 15, 2027, as a potential Amazon/US business holiday → submitting by **Tue Feb 9–10** guarantees ≥12 business days before Mon Mar 1!).*

---

## 4. Landing Page & Ring Appstore Listing CRO Playbook (Hard Paywall Architecture)

With a **0-day free trial**, customers must commit their credit card inside the Ring Appstore before experiencing the product. Every pixel of our landing page and Ring Appstore listing must eliminate uncertainty *before* checkout:

1. **Zero Sticker Shock (Transparent Per-Camera Math Upfront):**
   - Clearly display the exact monthly per-camera price and an interactive slider: *"3 cameras = $X.XX/mo — billed securely via Ring Appstore, cancel anytime in Ring My Apps."*
   - Explicitly note: *"Works with your existing paid Ring Home/Protect plan. Sensors are included at no extra charge."*
2. **Above-the-Fold Live Proof (Show, Don't Tell):**
   - Embed a 45-second muted-autoplay / captioned walkthrough (PR-approved) showing: (a) 30-second Ring account link, (b) automatic clip archiving in action, (c) generating a timestamped PDF + video Incident Packet.
3. **Multi-Camera Checkout Nudging:**
   - During the pre-handoff modal on `everkeep.app` ("You're heading to the Ring Appstore — here's how to set up in 60 seconds"), include a 3-step visual guide explicitly reminding users: *"Step 2: Select all cameras you want protected (Front Door, Driveway, Backyard) so no incident angle is missed."*
4. **Ring Appstore Listing Optimization (`dev_portal/ux-design-guide.md`):**
   - Plain, non-technical benefit-driven copy (zero jargon).
   - 5 high-contrast, WCAG 2.2 AA screenshots showing real UI: Device Dashboard (using human-readable device names), Automated Archive Timeline, 1-Click Incident Packet Export, Weekly Digest Preview, and Data Deletion/Privacy Controls.
   - Short Setup Walkthrough Video directly on the listing page (reduces `Setup friction` cancellations!).
   - Prominent links to Privacy Policy, Data Deletion Policy, and Support Email (`support@everkeep.app`).
5. **Passwordless Account Linking Handoff (`customer-lifecycle-analytics.md`):**
   - Coordinate with Core Engineer to ensure passwordless server-verified account linking (using Ring Users API email, never browser-supplied email) so paid users do not abandon between Ring Appstore checkout and first backup!

---

## 5. March 1 – April 25 MRR Sprint Playbook & Retention / Anti-Clawback Defense

### 5.1 Week-by-Week Execution Calendar (2027 Verified Dates)

| Sprint Phase | Dates (2027) | Budget Deployed | Growth & CRO Actions | Key KPI / Gate |
|---|---|---:|---|---|
| **Pre-Sprint Readiness** | **Mon Feb 1 – Sun Feb 28** | $350 (Infra/Tools) + Creator Deposits | Complete Early Certification + Beta Rollout (≤10 users); submit all Mar 1 PR videos by **Feb 9–11**; QA UTM pipeline, webhooks, Google/Meta accounts, and LP CRO; warm up waitlist. | 10/10 Beta flow verified; PR approvals received; LP load <1.5s. |
| **Phase 1: Launch Shockwave** | **Mon Mar 1 – Sun Mar 14** (Weeks 1–2) | ~$750 ($500 Wave 1 Creators + $250 Google Search) | **Mar 1 Full US Rollout live.** Fire segmented waitlist launch emails (Multi-Cam VIPs first). Wave 1 creators publish (Mar 1–5). Launch Google Search Ad Groups A/B/C ($18/day). Publish compliant organic Reddit/LinkedIn launch posts. Daily webhook + UTM funnel audit (do NOT wait for Ring's Thu 10 PM PST report!). | Track LP→Store CTR (target ≥15%), Link completion (≥80%), CPPD (<$10). Fix any linking drop-off within 24h. |
| **Phase 2: Channel Validation & Multi-Cam Blitz** | **Mon Mar 15 – Sun Mar 28** (Weeks 3–4) | ~$750 ($350 Wave 2 Creators + $200 Search + $200 Landlord/STR) | **Mar 18 Kill-Switch Audit:** Pause keywords/ad groups with CPPD > $15. Wave 2 creators go live (Mar 18–23). Launch Landlord/STR newsletter placements + direct outreach blitz. Turn on warm retargeting once LP pool ≥500 consented visitors. Monitor first Mar 1 cohort renewals (**Mar 25–31**). | First-cohort Month-1 retention ≥85%; multi-cam avg ≥3.0 devices/user. |
| **Phase 3: Peak Scale & Reserve Deployment** | **Mon Mar 29 – Sun Apr 11** (Weeks 5–6) | ~$800 ($250 Search + $150 Landlord/STR + $100 Retargeting + $300 Dynamic Reserve) | Deploy **$300 Dynamic Scaling Reserve** strictly into the #1–#2 lowest-CPPD channels (e.g., winning Search exact-match terms or repeat slots with top-converting YouTube/landlord partners). Run in-app **"Protect All Your Cameras"** expansion nudge to 1–2 cam users who have uncovered Ring devices. | Peak weekly net new paid devices; zero-CAC expansion MRR adds 10–15% device lift. |
| **Phase 4: High-Intent Finish & Cutoff Discipline** | **Mon Apr 12 – Sun Apr 25** (Weeks 7–8) | ~$350 ($100 Search + $100 Retargeting + $150 Reddit/Re-engagement) | Final high-intent Search + warm retargeting + waitlist non-converter follow-up (never mention the contest or May 1 deadline). **Sun Apr 25: Pause all cold/prospecting paid spend** (keep only ultra-high-intent exact search/warm retargeting capped at minimal tail through Apr 27 if payback is proven). | Maximize clean, high-intent paid devices with minimal buyer's remorse risk. |
| **Phase 5: Snapshot & Clawback Lockdown** | **Mon Apr 26 – Sat May 15+** | **$0 Paid Ads** | **Release freeze** on non-critical changes (Apr 26 – May 15). 100% focus on uptime, backup reliability, 4-hour support response SLA, proactive health checks for every active subscriber, and Day-25 pre-renewal value digests for the entire April cohort. Reconcile final May 1 + May 15 numbers against Ring Weekly PDF Reports & Subscriptions API. | **≥90% retention** through May 15; **<2% refund/clawback rate**; 100% audit-clean ledger. |

> **Why Stop Cold Paid Spend by April 25?** Customers acquired in the final 3–5 days before May 1 via cold ads have the highest likelihood of buyer's remorse, setup abandonment, and refund/cancellation during the **May 1–15 two-week clawback window**. Stopping cold acquisition on April 25 ensures every paid subscriber has completed Day-0 backup verification and experienced real archive value before the snapshot!

---

### 5.2 Retention & Anti-Clawback Defense Matrix (Mapped to Ring's Exact 7 Cancellation Reasons)

Ring's Developer Portal (`dev_portal/reports.md`) tracks cancellations across **7 exact customer-selected reasons** (plus automatic **Cascading Cancellations** when a user cancels their Ring plan). Our retention engine directly neutralizes every single one:

| Ring Cancellation Reason (`reports.md`) | Customer Tooltip in Ring App | Everkeep Proactive Defense (Product + Growth) |
|---|---|---|
| **1. Reliability** | *"The app kept losing connection, missed events, or sent false alerts"* | Real-time backend monitor for silent token-refresh failures, missed webhooks, or offline cameras. Automatic silent OAuth refresh (`ux-design-guide.md`); proactive status banner + 4-hour support intervention if a camera stops syncing. |
| **2. Accuracy** | *"The app wasn't accurate enough"* | Never overpromise AI miracles in ads or listing copy (`Content Policy §2.2`). Deliver rock-solid, verifiable clip timestamps, checksums, and accurate device names (never raw device IDs). |
| **3. Redundancy** | *"Ring already does this for free"* | Every weekly email & dashboard hero highlights what Ring does **NOT** do: permanent off-Ring archive beyond Ring's deletion window, bulk multi-clip export, and 1-click timestamped Incident Packets for insurance/HOA/police. |
| **4. Engagement** | *"I didn't use it enough to justify paying"* | **Proactive Lifecycle Digests** (respecting Ring's **max 1 routine email/SMS per day** cap + granular opt-down controls): Weekly *"Your Vault Protected X Clips (Y GB)"* summary proves passive, set-and-forget peace of mind even when they never log in! |
| **5. Price vs. value** | *"Too expensive for the value I got"* | Transparent upfront per-device pricing before checkout + Day-25 *"Monthly Protection Receipt"* showing total archived clips, hours of footage preserved, and instant export readiness 5 days before renewal. |
| **6. Setup friction** | *"It was hard to set up or use"* | Passwordless Ring account linking, skippable 3-step onboarding, Ring Appstore setup walkthrough video, and **Day-0 "First Backup Verified" confirmation** within 15 minutes of signup (plus automated friendly help email if 0 clips archived after 2 hours). |
| **7. Other** | *"Cancelled for a reason not covered"* | Fast, human support (`support@everkeep.app`, <4h response during sprint vs. Ring's 5-business-day standard SLA) + clean in-app feedback prompt so frustrated users talk to us before cancelling in Ring My Apps. |
| **Cascading Cancellation** | Customer's underlying Ring Protect/Home plan lapses | Avoid 30-day Ring trialists in acquisition; if `subscription_deactivated` fires due to Ring plan lapse, display clear friendly guidance directing them to reactivate their Ring plan to restore Everkeep (`ux-design-guide.md`). |

### 5.3 Proactive Lifecycle Communication Cadence (Compliant with `ux-design-guide.md` & CAN-SPAM)
- **Strict Frequency Cap:** Never exceed **1 routine email/SMS per day** per customer; provide granular notification preferences (opt-down to weekly/critical-only, plus 1-click CAN-SPAM unsubscribe).
- **Automated Touchpoints:**
  - **T + 15 min (Activation Proof):** *"Your Everkeep Vault is live — [Camera Name 1, Camera Name 2] backed up and verified."*
  - **T + 2 hours (Rescue Trigger — Only if 0 devices linked or 0 clips synced):** Friendly 3-bullet troubleshooting checklist + direct reply-to-founder help.
  - **Day 3 (First Value Proof):** *"72-Hour Archive Check: X clips safely stored + try building a sample Incident Packet in 1 click."*
  - **Day 14 (Expansion Trigger — Only if account has uncovered Ring devices):** *"You're archiving 2 of your 4 Ring cameras — protect the rest in Ring My Apps."*
  - **Day 25 (Pre-Renewal Anti-Churn Digest):** *"Your Month 1 Vault Summary: X clips preserved, Y GB secured, 100% backup uptime."*
  - **Weekly (Every Sunday evening):** Compact *"Weekly Vault Summary"* keeping value visible without requiring logins.

---

## 6. Attribution & Audit-Proof Reporting Architecture

Because Ring Developer Portal weekly reports (`dev_portal/reports.md`) run Sunday–Saturday and are published **Thursday 10 PM PST** (a 5-day lag!), we run a **dual-layer tracking stack**:

1. **Real-Time Daily Layer (Our Stack):**
   - Every ad, YouTube creator description, waitlist email, Reddit post, and Ring Appstore badge uses strict UTM taxonomy:  
     `utm_source=<google|youtube|reddit|newsletter|email|meta>&utm_medium=<cpc|creator|organic|retarget|waitlist>&utm_campaign=<sprint_week_or_angle>&utm_content=<creator_or_ad_id>`
   - Track landing-page funnel events in privacy-first analytics (visit → demo interaction → Ring Appstore badge click with UTM) — **zero Ring API data sent to ad/analytics platforms**.
   - Reconcile live `subscription_activated` / `subscription_deactivated` webhooks + daily `GET /v1/accounts/me/subscriptions` snapshots (`amazon_vision_api/subscriptions.md`) to measure daily net paid devices, active paid accounts, and device-count distribution in real time.
   - Include a lightweight optional 1-click onboarding question inside Everkeep (*"How did you hear about Everkeep?"* — YouTube creator / Google search / Ring Appstore / Reddit / Landlord group / Friend) to close any attribution gap across the Ring Appstore mobile redirect!
2. **Official Audit Layer (Ring Developer Portal):**
   - Every Friday morning (after Thursday 10 PM PST release), archive the official `ring-appstore-report-week-of-<yyyy-mm-dd>.pdf` (all 19 metrics + cancellation reasons) and reconcile against our internal webhook ledger.
   - Maintain an **Audit-Clean Integrity Log**: zero fake accounts, zero bots, zero reimbursed subscriptions, and full documentation of every marketing campaign, invoice, creator agreement, and Ring PR approval email for Challenge audit readiness.

---

## 7. Founder Action Matrix: Required Accounts, Domains & Connectors

Every external account, domain, or connector required from the Founder—grouped strictly by **exact timing** and sized inside our **$350 growth infrastructure reserve**.

### Phase A: Needed NOW (Late Dec 2026 – Jan 2027) — Unblocks Pre-Launch Site, Waitlist & Certification Prep

| Item | Specific Tool / Account | Why Needed Now | Est. Cost | Compliance / Setup Notes | Target Deadline |
|---|---|---|---:|---|---|
| **1. Primary Domain & DNS** | Cloudflare Registrar (e.g., `everkeep.app` or `geteverkeep.com`) | Needed for pre-launch site, Ring OAuth/Account Linking URLs, privacy/deletion URLs, and branded email deliverability (SPF/DKIM/DMARC). | ~$12–$20/yr | **Must NOT contain "Ring" or "Amazon"** (`Program Requirements §3`). | **Jan 3, 2027** |
| **2. Branded Email Inboxes** | Google Workspace or Zoho/Cloudflare Email Routing (`support@`, `partners@`, `founder@`) | Required for Ring Appstore listing support contact (`Content Policy §1.5`), Ring PR submissions, and YouTube creator outreach. | $0–$7/mo | Configure SPF, DKIM, and DMARC before sending waitlist emails. | **Jan 5, 2027** |
| **3. Ring Developer Portal Billing Setup** | Amazon Developer Console (US Entity/Individual W-9 + **Stripe Connect** + Public App) | Paid apps **cannot be approved or published** until W-9 tax interview + Stripe Connect + single monthly plan are complete (`dev_portal/billing.md`). | $0 | **Do NOT submit plan price until Product Lead & Founder lock final pricing** (cannot edit after submission; changes take 45+ days). | **Jan 15, 2027** |
| **4. Landing Page Hosting** | Cloudflare Pages or Vercel | Hosts pre-launch problem-led site, Risk Audit calculator, SEO articles, and Privacy/Data Deletion policies. | $0 (Free tier) | Fast HTTPS edge delivery; zero server maintenance. | **Jan 8, 2027** |
| **5. Privacy-First Web Analytics** | PostHog (Cloud Free Tier) or Plausible | Tracks LP funnel, Risk Audit quiz, UTM campaigns, and CTA click-throughs without third-party ad-data leakage. | $0–$9/mo | Keep completely isolated from Ring API device/video data (`Content Policy §4.1.2`). | **Jan 8, 2027** |
| **6. Email ESP (Waitlist & Digests)** | Resend (Free/Pro) or Brevo/Loops | Captures segmented waitlist leads now; powers Day-0/Weekly/Day-25 retention digests post-launch with 1-click CAN-SPAM unsubscribe. | $0–$20/mo | Must support granular preference opt-downs (`ux-design-guide.md`). | **Jan 10, 2027** |
| **7. Brand Reddit Account** | Reddit (`u/EverkeepApp` or Founder's real account) | Must age and build genuine non-promotional community karma in Jan–Feb before any March 1 launch posts. | $0 | Zero Ring app mentions before certification approval (`Schedule §4`). | **Jan 10, 2027** |

### Phase B: Needed Pre-Launch (Feb 1 – Feb 15, 2027) — Unblocks Ring PR Approval & Ad Verification

| Item | Specific Tool / Account | Why Needed Pre-Launch | Est. Cost | Compliance / Setup Notes | Target Deadline |
|---|---|---|---:|---|---|
| **8. Google Ads Account** | Google Ads (US billing card + Advertiser Verification) | Advertiser verification can take 3–7 business days; verify account and pre-stage campaigns paused so March 1 launch has zero friction. | $0 setup ($800 media spend Mar–Apr) | Keep all Ring-mentioning campaigns **PAUSED** until official Ring approval + March 1 launch. | **Feb 5, 2027** |
| **9. Ring PR Approval Channel** | Email thread with primary Ring Appstore contact + `rbks-pr-team@amazon.com` | Mandatory **10–12 business day** approval for hero walkthrough video, Wave 1 YouTube creator videos, and any press release. | $0 | Submit all March 1 video assets no later than **Feb 9–11, 2027**. | **Feb 9, 2027** |
| **10. Official Ring Creative Kit** | Download from Ring Developer Portal (`RingAppstore_Badge_US_EN.zip`) + `ring.com/press` renders | Required for compliant LP badge, video opening/closing frames, and creator media kits. | $0 | Store approved assets in repo; enforce 1-badge, safe-margin, no-shadow rules. | **Feb 5, 2027** |
| **11. Meta Business Manager & Ad Account** | Meta Business Suite (for warm LP retargeting only) | Account verification + LP pixel QA takes 3–5 days; prevents last-minute ad-account flags. | $0 setup ($200 retargeting spend) | Pixel installed on `everkeep.app` marketing pages ONLY; never connect Ring app/API data. | **Feb 15, 2027** |
| **12. Creator Contracting & Payout Method** | Simple 1-page creator brief/agreement + PayPal/Stripe/ACH for creator invoices | Pays Wave 1 & Wave 2 micro-creators cleanly with auditable invoices. | Included in $850 creator budget | Contract requires Ring PR approval before publishing + exact badge/copy compliance + FTC `#ad`/`#sponsored` disclosure. | **Feb 1, 2027** |

### Phase C: Launch-Week Activation (Mar 1, 2027)

| Item | Action Required | Owner |
|---|---|---|
| **13. Ring Appstore Listing Live URL** | Capture official production Ring Appstore URL from `Publish → View in Appstore` and bind UTM templates across LP, emails, ads, and creator links. | Founder + Growth Lead |
| **14. Ring Weekly Reports Access** | Confirm `Reports` tab is active in Ring Developer Console (`Administrator` or `Developer` role required — `dev_portal/reports.md`) and schedule Friday PDF archival. | Founder + Chief of Staff |
| **15. Optional Reddit Ads Account** | Activate ONLY if organic Reddit traction warrants a $150 micro-test in Week 2–3. | Founder + Growth Lead |

---

## 8. Immediate Next Steps & Cross-Team Dependencies

1. **Product, Pricing & Design Lead:** Finalize locked per-device monthly price and differentiation feature set so we can lock unit-economics payback targets, landing page calculator copy, and Ring Billing plan submission.
2. **Compliance & Certification Lead:** Review this plan's pre-launch waitlist copy, Risk Audit quiz questions, creator compliance brief, and Feb 9–11 Ring PR video submission checklist before any public asset goes live.
3. **Everkeep Core Engineer:** Confirm passwordless server-verified account linking, real-time `subscription_activated` / `subscription_deactivated` webhook logging, daily Subscriptions API reconciliation, and Day-0/Day-3/Day-14/Day-25 lifecycle email triggers.
4. **Founder Approval Gate:** Approve Phase A items (#1–#7 above — starting with domain registration and branded email) so the compliant problem-led waitlist and SEO engine can go live in January 2027.
