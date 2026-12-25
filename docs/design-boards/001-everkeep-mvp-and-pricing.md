# Design Board: Everkeep MVP and Pricing (v1)

- **Status:** Ready for Founder Review
- **Owner:** Product, Pricing & Design Lead
- **Target Milestone:** MVP certification as soon as the build passes preflight. Ring's deadlines: submission recommended by February 15, certified and live by March 1, 2027
- **Last Updated:** 2026-12-25

**In one minute**

- **Product:** an incident file for Ring owners. Clips are backed up automatically to storage the customer owns, and anything important becomes an organized, downloadable evidence packet.
- **Price:** **$2.99 per camera per month, no free trial.**
- **Real gate:** 100 paying accounts, not $500. At $2.99, 100 typical accounts are worth about $755 a month (modeled).
- **Biggest risk:** Ring's new default encryption, TAKE, currently makes video unreadable to every Appstore app, including ours. See section 6.
- **Needed from the Founder:** five decisions in section 7. Each has a default, so "approve all defaults" is enough to start engineering.

How to read the numbers: **Measured** means a published figure we opened. **Modeled** means our arithmetic on assumptions. Quotes come from public posts and are not customers of ours.

## 1. Customer Pain & Value Proposition

**Value proposition:** *Everkeep saves each new Ring clip to storage you own and turns the ones that matter into an organized incident file you can hand to an insurer, a landlord or the police.*

| Pain | What owners say | What Everkeep can honestly do |
|---|---|---|
| **Clips expire or vanish before people need them** | "in the 2 days that it was down there's a video I need" ([Ring Community](https://community.ring.com/t/subscription-lapsed-and-i-need-lost-videos/7015), about 15,000 views). "Cloud Storage set to 180 days but only saves 90 days" ([r/Ring, Aug 2026](https://www.reddit.com/r/Ring/comments/1w220y5/videos_deleted_after_90_days_instead_of_180_days/)). | Keep an independent copy of clips recorded **after** linking. It cannot recover older clips or record while the Ring plan is lapsed. |
| **Evidence is hard to gather** | Someone who needed video as evidence found days of history gone within a week ([r/Ring, Jan 2026](https://www.reddit.com/r/Ring/comments/1qaf0ou/in_major_need_of_help_video_evidence_of_a_crime/)). Another did not know how to give police a two-hour window ([r/Ring, May 2026](https://www.reddit.com/r/Ring/comments/1tqtk8h/how_to_share_a_certain_dates_video_with_the_police/)). | Group clips by incident across cameras and days, then export one packet. |
| **Bulk export is tedious** | "Lots of clicking... There is no 'Select All'" ([r/Ring, Sep 2026](https://www.reddit.com/r/Ring/comments/1wgq6ub/batchbulk_export_again/)). Owners maintain scripts for it ([RingVideos](https://github.com/mmckechney/RingVideos), [ring-bulk-downloader](https://github.com/goravsoni/ring-bulk-downloader)). | Save continuously, so there is nothing to bulk-export later. |
| **Owners want a local copy** | "just want a local storage option. Such an option would silence many of the Ring critics." Asked about automatic backup to a computer or NAS at $5 a month: "Yes, that would be great!" ([validation thread](https://www.reddit.com/r/Ring/comments/1ygmyyu/comment/19txz6cp6jpmq/)). | Copy to a normal folder on a Windows PC or NAS, if Ring permits a companion program. |
| **Privacy** | "Stop taking features away because I use end to end encryption" (same thread). | Keep no video library on our servers. We **cannot** serve cameras with encryption switched on. |

**Evidence against us, which shaped this board**

- A rival's launch post for a backup-only app at $2.99 per camera was poorly received: "paying another $3 per device per month, NOT including storage? Definitely not worth it", and "If I don't need the footage within 60 days, I am not likely to need it enough" ([r/Ring, Dec 2026](https://www.reddit.com/r/Ring/comments/1ygje0u/i_built_an_app_that_copies_new_ring_clips_into/)).
- The validation thread also has "Nope! No more subscription !!!". The $5 "yes" is one person answering a **per-month** question, not per-camera.
- **Conclusion:** backup alone is a weak reason to pay. The incident file must be the headline, and the best buyers are people for whom a missing clip costs money: multi-camera homes, landlords, short-term rental hosts and small businesses.

## 2. Competitive Differentiation (Content Policy 3.1 / 3.3 Check)

Checked on December 25, 2026 against each app's Ring Appstore listing and, for Vault, its website. "Not advertised" means we did not find it there. It does not mean the app lacks it.

| Capability | Everkeep (planned) | Footage Forever ($2.99) | Vault ($1.99) | VideoArchiver ($2.99) |
|---|---|---|---|---|
| Automatic copy of new clips | Yes | Yes | Yes | Yes |
| Where clips live | Customer's PC, NAS or Google Drive | Their hosted cloud | Drive, OneDrive, Dropbox, Box, pCloud, S3, some NAS | Drive, Dropbox, OneDrive, S3 |
| Plain folder on a PC or home NAS | **Yes**, no public address needed | Not advertised | NAS only with S3 storage at a public HTTPS address | Not advertised |
| Report for a time window | Yes | Time-span MP4 | Yes, "Claim Kit" (timeline, stills, video, PDF) | Not advertised |
| **Ongoing incident file** (many days, notes, report and claim numbers, status) | **Yes** | Not advertised | Not advertised | Not advertised |
| **Add outside evidence** (photos, receipts, clips saved earlier) | **Yes** | Not advertised | Not advertised | Not advertised |
| Packet shows what is missing or incomplete | **Yes** | Not advertised | Not advertised | Per-clip status log, no packet |
| File fingerprints (SHA-256) so changes can be detected | Yes | Not advertised | Not advertised | Not advertised |
| Plain-language search | No | Yes | Not advertised | Not advertised |
| Share by link | No, customer sends the file | Yes | Yes | Not advertised |
| Free trial | None | 7 days | 7 days | 7 days |

Sources: [Footage Forever](https://ring.com/appstore/footage-forever), [Vault](https://ring.com/appstore/home-field-vault) and [its site](https://homefield.tv/), [VideoArchiver](https://ring.com/appstore/videoarchiver).

**Vault is the real threat.** It is cheaper and already has a report feature, so "we make a PDF" is not a difference. Nor are fingerprints alone: [StormProof](https://ring.com/appstore/stormproof) and [DumpWatch](https://ring.com/appstore/dumpwatch) produce hashed packets for narrow uses.

**What we lead with**

1. **A case, not a clip report.** An incident stays open for days or weeks and collects clips, notes, photos, and police or claim numbers.
2. **Evidence people already have.** Ring blocks video from before linking, so a person who subscribes *because* something just happened can add clips they download from Ring themselves. This serves the most motivated buyer, whom a backup-only product cannot help.
3. **Honest gaps.** The packet states what was saved, what was not, and why.
4. **A plain local copy** that opens without Everkeep.

**Policy position.** 3.1 (Copycats) and 3.3 (Spam, saturated categories) are the tests. Our core object is the *incident*, matching the scope of Ring's written pivot approval, "video documentation and incident management app". That wording was relayed to this board. We have not seen the original email, so whether it names automatic backup is unconfirmed. Backup is the supporting feature. The listing title, first screenshot and reviewer notes must all show an incident file first. This lowers the copycat risk but does not guarantee approval.

## 3. Pricing & Hard-Paywall Math

### Recommendation: $2.99 per camera per month, 0-day trial

**Rules that shape the price**

- One plan, one fixed monthly USD price per camera or doorbell. No tiers, annual plans or bundles.
- The plan cannot be edited after Submit. A later price change takes 45 days or more.
- Ring keeps 10%.
- The [Challenge](https://ring.com/appchallenge) counts at most $25 a month per account and requires **at least 100 unique paying accounts and $500 MRR**. Highest MRR at 11:59:59 pm ET on May 1, 2027 wins. Refunds, chargebacks and cancellations in the next two weeks remove an account.

**Market signal (Measured).** Ring-published 30-day figures as of December 1, 2026, via [Pubstoop](https://pubstoop.com/), for apps with 50 or more clicks. One outlier, Video Wall Live, is excluded.

| Price | Apps | Clicks | Accounts linked | Link rate | Monthly $ per 100 clicks, one camera each |
|---|---|---|---|---|---|
| $1.99 | 8 | 4,710 | 292 | 6.20% | $12.34 |
| **$2.99** | 13 | 3,824 | 233 | 6.09% | **$18.22** |
| $3.99 | 4 | 1,401 | 35 | 2.50% | $9.97 |
| $4.99 | 17 | 8,660 | 255 | 2.94% | $14.69 |

Treat this as a hint, not proof. These are different apps, a link is not a paid subscription, and samples are small. Using the *median* app instead, $4.99 beats $2.99 ($16.47 against $13.16).

**Value by household (gross MRR counted, capped at $25)**

| Cameras | $1.99 | **$2.99** | $3.99 | $4.99 |
|---|---|---|---|---|
| 1 | $1.99 | **$2.99** | $3.99 | $4.99 |
| 2 | $3.98 | **$5.98** | $7.98 | $9.98 |
| 4 | $7.96 | **$11.96** | $15.96 | $19.96 |
| 6 | $11.94 | **$17.94** | $23.94 | $25.00 |
| 8 | $15.92 | **$23.92** | $25.00 | $25.00 |
| Cameras before the cap | 12 | **8** | 6 | 5 |

The cap limits contest credit, not the bill. A 12-camera customer pays $35.88 at $2.99, and $25 counts.

**Path to the prize (Modeled).** Assumes an average of 2.54 cameras per account (35% have 1, 27% have 2, 16% have 3, 10% have 4, 5% have 5, 3% have 6, 3% have 8, 1% have 10). This mix is our assumption. The nearest benchmark is 2.21 devices per owning household across all brands ([Parks Associates](https://www.parksassociates.com/blogs/press-releases/parks-associates-30-of-internet-households-own-either-a-smart-camera-or-a-smart-video-doorbell), read in a search summary only).

| | $1.99 | **$2.99** | $3.99 | $4.99 |
|---|---|---|---|---|
| Counted MRR per account | $5.05 | **$7.55** | $9.78 | $11.83 |
| Accounts needed for $500 | 99 | **67** | 52 | 43 |
| MRR at 100 accounts | $505 | **$755** | $978 | $1,183 |
| MRR at 250 accounts | $1,263 | **$1,886** | $2,444 | $2,957 |
| Net to us per account, after Ring's 10% | $4.55 | **$6.84** | $9.12 | $11.41 |

**Why $2.99**

- **It protects the harder gate.** From $2.99 up, the 100-account minimum binds before $500 does. A higher price makes that gate harder.
- **Break-even is demanding.** $3.99 must keep at least 74.9% of the cameras we would sell at $2.99, and $4.99 at least 59.9%. The pooled data above shows about 41% and 48%.
- **It fits the household bill.** [Ring Multi](https://ring.com/plans) is $9.99 a month for a whole location. Four cameras cost $11.96 at $2.99, already more than that plan, and $19.96 at $4.99.
- **It is defensible beside Vault at $1.99.** We charge $1 more for the incident file, so that must be visible before checkout.

**$500 only qualifies us.** The winner has the most MRR, and we do not know rivals' numbers. The internal ambition should be 250 or more accounts and four or more cameras in landlord and business accounts. Moving the average account from 2.54 to 4 cameras lifts MRR per account by 58%, which is better than any price rise we considered.

**Reach check (Modeled).** With Growth's 85% retention assumption, 100 surviving accounts need about **118** sign-ups. Footage Forever, the busiest close rival, had 1,219 listing clicks in 30 days. That pace over our 61 days is about 2,480 clicks, or 151 links at 6.09%. **78% of those would have to pay.** Appstore browsing alone is unlikely to be enough, so Growth's own channels are essential.

**The honest case against a 0-day trial.** Every direct rival offers 7 days free, and we have no conversion data for a 0-day paywall. We keep it because the charter sets it, every active subscription is paid and countable, and it avoids trial converts who cancel in the clawback window. A 7-day trial would win if *(share who start a trial × share who then pay)* exceeds *(share who pay immediately)*. The trial setting locks with the plan at Submit, so this is the last cheap moment to change it.

**Reducing paywall fear without a trial:** a public sample packet, a short product video, a price calculator, plain "what we can't do" copy, and "cancel anytime in the Ring app".

## 4. Core User Flows & UI Direction

**Design rule:** most people will arrive on a phone from the Ring app, so the first saved clip must not depend on a computer. Google Drive finishes on the phone. The PC or NAS copy is set up next.

```mermaid
flowchart TD
  A[Our page: check cameras, encryption, price] --> B[Ring Appstore listing]
  B --> C[Ring: choose cameras, pay, consent]
  C --> D[Everkeep opens, no password or form]
  D --> E{Any camera encrypted?}
  E -- Yes --> F[Explain and link to Ring's steps]
  E -- No --> G{Where should clips go?}
  F --> G
  G -- Google Drive --> H[Approve access on phone]
  G -- PC or NAS --> I[Email link, install, enter short code]
  H --> J[Walk past a camera: first clip saved]
  I --> J
  J --> K[Timeline]
  K --> L[Create incident]
  L --> M[Add clips, notes, files]
  M --> N[Download packet]
```

The order of payment and linking inside Ring's flow must be confirmed in staging.

### 4.1 Link the account
- Ring starts the link. Our site sends people to the Ring Appstore listing and never shows a "Connect Ring" button.
- We identify the customer on the server from Ring's one-time code and Ring's user record. **An email supplied by the browser is never trusted.**
- No password, form or email check during linking. Returning visitors sign in with a 6-digit emailed code.
- Ring reports "near-100% completion rates" for people who reach a passwordless page, against 60 to 80% for traditional signup. That is Ring's figure, not a forecast of ours.

### 4.2 Sync cameras
- Show each camera by the name the customer gave it, with online, offline, encrypted or not-covered status. Never show device IDs.
- Show an encrypted camera as **"Not being saved"**. Never count an unreadable file as a backup.

### 4.3 Choose a destination
- **Google Drive:** request access only to files Everkeep creates or the customer picks.
- **Windows PC or NAS:** normal MP4 files in dated folders. Nothing to open on the router.
- One destination is required. Both are encouraged.
- **Health line on every screen:** "Last clip saved 8 minutes ago. 2 need attention." Alert if saving stops, with at most one routine email a day.

### 4.4 Incident and packet
1. Tap a clip, then **Create incident**. Everkeep suggests clips from other cameras near that time, and the customer confirms.
2. Add a title, type, notes, police report or claim number, and files. Outside files are labeled **"Added by you"**; ours are labeled **"Received from Ring"**.
3. **Download packet:** a ZIP that opens offline, containing a PDF summary, the clips, the added files, and a list of file fingerprints and gaps.
4. The customer sends it themselves. Everkeep never contacts police or insurers.

```text
+--------------------------------------------------+
| Everkeep        Saving OK - last clip 8 min ago  |
+--------------------------------------------------+
| < Incidents                                      |
| Package theft, Mar 12                   [ Open ] |
| Police report no.  26-0419    Claim no.  + Add   |
|--------------------------------------------------|
| 2:14 PM  Front Door   [clip]  Received from Ring |
| 2:15 PM  Driveway     [clip]  Received from Ring |
| 2:16 PM  Garage       NOT SAVED: camera offline  |
| 2:40 PM  Receipt.pdf  [file]  Added by you       |
|--------------------------------------------------|
| Notes: Box was left at 1:50 PM...                |
| [ + Add clip or file ]     [ Download packet ]   |
+--------------------------------------------------+
        Sample data for illustration
```

**Look and feel:** calm and factual, like a well-kept folder. No sirens, red alarms or fear copy. Large text, one main action per screen, WCAG 2.2 AA.

### 4.5 In and out of the MVP

| In | Out until after May 1 |
|---|---|
| Linking, camera status, subscription states | AI search, summaries or descriptions |
| Google Drive, Windows PC, NAS (Docker) | Other clouds, macOS program, native phone apps |
| Timeline, health alerts, activity log | Live view |
| Incident file, outside files, packet | Hosted video vault, public share links |
| Account deletion, tutorial, error states | Face or plate recognition, watchlists, any police integration (**never** without a new board) |

**The certified build is the May 1 build.** Material feature changes need 45 days' notice, and launch to snapshot is only 61 days. If time runs short, cut in this order: NAS, fingerprints in the PDF (keep them in the list), suggested clips. Never cut the incident file, outside files or gap reporting.

## 5. Technical Architecture & Ring API Boundary

Confirmed through the `ring-appstore-knowledge` MCP and consistent with the Core Engineer's spike ([PR #2](https://github.com/gothicscientist/everkeep/pull/2)). Nothing has been run against a live Ring account yet.

| Hard limit | What it means for product and copy |
|---|---|
| Only clips recorded **after linking**, up to 180 days old, and only while Ring still holds them | Say "starts saving from today". Never "recover" or "save your history". |
| Only motion and doorbell recordings | Never "24/7", "continuous" or "every moment". |
| Permanent overlay with Ring logo, device ID, app name and time | Never "original", "unaltered" or "court-ready". **Final app name before certification.** |
| Encrypted cameras (E2EE or TAKE) are unsupported | Say so on the listing, before payment, and in the app. |
| Audio is off by default | MVP saves without audio and says so. Changing this needs a new board. |
| Live view stops at 30 s (battery) or 60 s (wired) | Not used. |
| Up to 1080p and 15 minutes per request | Do not promise 4K copies. |
| We cannot unlink the account from Ring | "Delete account" erases our data, then guides the customer to Ring My Apps. |
| Removing a camera in Ring may send no notice | Check the camera list daily. |

**Direction (stack owned by the Core Engineer, `dec-002`)**

- One server with a fixed internet address for linking, events, incident records and the dashboard.
- **No video library on our servers.** Incident details and notes are stored encrypted. Video goes to the customer's destination.
- **PC/NAS path:** the companion program fetches clips through short-lived Ring links. This is unproven and needs Ring's confirmation.
- **Google Drive path:** clips pass through our server's memory and are not kept. Google lists this narrow permission (`drive.file`) as [non-sensitive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), needing only basic app verification.
- **Packets:** built on the PC when clips are local, or streamed on demand from Drive. No packet copy is kept.

**Two product changes to the spike, for the Core Engineer to confirm**

1. **Add Google Drive to the MVP.** It works on a phone, and it is the clean web-only fallback if Ring restricts companion programs.
2. **Save local files as normal MP4s by default,** with Everkeep encryption as a later option. The spike encrypts them with a key only the customer holds. For evidence, a lost key means lost proof, and "opens without Everkeep" is a selling point. The PC's own disk encryption still applies.

**If Ring says no to the companion program**

| Ring's answer | What ships |
|---|---|
| Allowed | Google Drive + PC/NAS |
| Allowed, but not with direct download links | Same, with clips passing through our server |
| Not allowed, or no answer when the build is ready to submit | **Google Drive + web dashboard.** Incident file and packets unchanged. Remove every PC/NAS claim. A customer may use Google's own desktop sync for a local copy. |

A hosted cloud vault is the second fallback, not the default. It adds storage cost, deletion duties and breach exposure, and it moves us closer to Footage Forever.

**Cost estimate**

- **Base:** about $30 to $36 a month (Core Engineer's estimate).
- **Google Drive traffic (Modeled):** 20 clips a day at 7.5 MB each is about 4.5 GB per camera per month. At an assumed $0.09 per GB, that is about **$0.40 per camera**, against $2.69 net revenue. With 100 accounts all on Drive it is roughly $94 a month after AWS's 100 GB free allowance. The clip size, volume and rate need checking, because busy cameras could be several times higher.
- PC/NAS downloads that bypass our server add almost no traffic cost.

## 6. Compliance & Certification Risks

### Top risk: TAKE encryption

Ring began rolling out [TAKE](https://ring.com/support/articles/m508l/Using-TAKE-Throw-Away-the-Key-Encryption) in September 2026 and plans to make it the [default](https://techcrunch.com/2026/08/26/ring-introduces-a-new-encryption-standard-makes-it-the-default-for-cloud-features/).

- **Today:** a TAKE camera still appears to us, but its video is unreadable. Requests even look successful. Ring lists Appstore apps among features that need TAKE **paused**, which affects all of the customer's enrolled cameras.
- **Coming, no date:** Ring says it is ["working to enable partner apps to process the most recent 24 hours"](https://developer.amazon.com/docs/ring/developer-faq.html) of TAKE video.
- **Why it matters:** if TAKE spreads before Ring ships that support, our market shrinks. Turning it on also does not cancel our subscription, so people could pay for nothing, then refund or leave.
- **Every rival that reads recordings faces the same limit.** Handling it honestly can be an advantage.

**Response**
1. Ask about encryption on our page and state the limit on the listing, before payment.
2. Read Ring's encryption flag at setup and before each save. Alert the customer when it changes.
3. Explain the trade-off neutrally: pausing gives up TAKE's protection for new clips on all enrolled cameras. Never pressure anyone.
4. Never advertise "more private than Ring" while asking people to pause encryption.
5. Design saving to finish well within 24 hours, so we are ready for Ring's partner support. That makes a PC that is switched off for days a weak only destination, another reason for Google Drive.
6. Ask Ring for a date now, and add "Is TAKE on?" to the waitlist form.

### Other risks

| Risk | Level | Response |
|---|---|---|
| Ring disallows the companion program | High | Written answer from Ring; Google Drive fallback above |
| Seen as a copy of existing backup apps (3.1, 3.3) | High | Incident-first listing, screenshots and reviewer notes |
| Price or trial locked in wrongly | High | Do not press Submit on the plan before Founder approval |
| Reviewer cannot pass the paywall | Medium | Ask Ring for the approved method. Never grant free access in production |
| Missed-clip or evidence overclaims | Medium | Show gaps. No "guaranteed", "tamper-proof", "court-ready" or "insurance-approved" |
| Privacy zones | High | Ring says apps must not store video from areas marked as privacy zones, and its docs do not say whether delivered clips are already masked. Test in staging and ask Ring. If they are not masked, the MVP does not save cameras that have a privacy zone, and says so before payment |
| Deletion must cover all copies (4.1.3) | Medium | Erase server data. Offer to delete Drive and local copies in the same step, with confirmation and an audit record |
| Sharing with police (4.3.1) | Medium | Customer downloads and sends it. Clear confirmation each time |
| Accusing or shaming people (1.2.5 to 1.2.7) | Medium | No public pages, suspect lists or cross-customer data |
| Outside files contain sensitive data | Medium | Size and type limits, malware checks, saved to the customer's destination |
| App name | Medium | Never "Ring" or "Amazon" in name or domain. Confirm "Everkeep" is clear to use before certification |
| Contest audit | High | No fake accounts, bots, paid installs, reimbursements, giveaways or pricing timed to May 1 |

Compliance is advisory and on demand, so none of these checks holds up the build. The full Official Rules text was not found on any page we opened, so contest facts above come from Ring's Challenge page.

## 7. Founder Decisions Needed

Reply **"approve all defaults"**, or name the numbers to change.

1. **What are we selling?**
   **Default: an incident file first, with automatic backup underneath,** using the MVP list in 4.5. No AI, live view, face or plate recognition, or police integration.
   *Alternative:* backup first. Simpler to explain, but closest to three existing apps and weakest on price.

2. **What do we charge?**
   **Default: $2.99 per camera per month, no free trial.** Hard to undo after Submit.
   *Alternative:* $3.99 earns more only if we keep about 75% of the cameras. A 7-day trial matches rivals but departs from the charter.

3. **Where do clips go?**
   **Default: Google Drive plus a Windows PC/NAS folder, with no video library on our servers.** Build Google Drive first. If Ring has not approved the companion program **when the build is ready to submit**, submit with Google Drive and web only.
   *Alternative:* host video ourselves. Easiest for customers, but higher cost and responsibility.

4. **What do we do about TAKE encryption?**
   **Default: build now, be open about the limit, and check once more just before we submit.** Ask Ring for a date now by email, and again at its January 8 and 13 office hours. If there is still no date *and* more than half of waitlist respondents have TAKE on, we return with a revised plan before certification. The 50% line is our judgment.
   *Alternative:* wait for Ring's date. This puts March 1 at risk.

5. **Can we start the slow account work now?**
   **Default: yes.** The Founder begins the Ring portal, tax form and Stripe setup **now**, but does **not** submit the price plan until decision 2 is approved. A paid app cannot be approved until this is complete, so it can hold up launch.
   *Only the Founder can do this:* it needs their identity, a US bank account and tax details.

**After approval:** the Core Engineer starts linking and saving, the companion-program, TAKE, paywall-review and privacy-zone questions go to Ring through the Chief of Staff, and Growth uses $2.99 in the calculator and waitlist copy.
