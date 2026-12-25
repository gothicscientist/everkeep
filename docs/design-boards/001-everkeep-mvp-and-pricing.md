# Design Board: Everkeep MVP and Pricing (v1)

- **Status:** Ready to merge. Product and billing locked by the Founder. Price locked by the Founder at $2.99 per camera per month. Screens are in [Board 002](002-visual-design-board-pine-v4.md)
- **Owner:** Product, Pricing & Design Lead
- **Target Milestone:** Certification as soon as the build passes preflight. Ring's own deadlines: submission recommended by February 15, certified and live by March 1, 2027
- **Last Updated:** 2026-12-25

**In one minute**

- **Product (locked):** automatic backup of new Ring clips to the customer's own PC, NAS and Google Drive, as normal MP4s they keep, with a searchable archive. Incident folders, gap notes and case downloads are a light extra.
- **Billing (locked):** Ring bills customers. One monthly price per camera or doorbell, no free trial.
- **Price: $2.99 per camera per month.** On the evidence we have, it earns more total MRR than $3.49 or $3.99, and it is the safest route to 100 paying accounts.
- **The gate that matters is 100 accounts, not $500.** At $2.99, 100 typical accounts are worth about $755 a month (Modeled).
- **Biggest product risk:** Ring has not confirmed that a companion program may save clips to a PC or NAS. That is our clearest difference, and two rivals already save to Google Drive for $1.99.

How to read the numbers: **Measured** means a published figure we opened. **Modeled** means our arithmetic on assumptions. Quotes come from public posts and are not customers of ours.

## 1. Customer Pain & Value Proposition

**Value proposition:** *Every new Ring clip, saved automatically to your own computer and Google Drive. Normal video files. Yours to keep, even if you cancel.*

| Pain | What owners say | What Everkeep does |
|---|---|---|
| **Owners want a local copy** | "just want a local storage option. Such an option would silence many of the Ring critics." Asked about automatic backup to a computer or NAS at $5 a month: "Yes, that would be great!" ([validation thread](https://www.reddit.com/r/Ring/comments/1ygmyyu/comment/19txz6cp6jpmq/)) | Saves each new clip to a normal folder on a Windows PC or NAS |
| **Clips expire or vanish** | "in the 2 days that it was down there's a video I need" ([Ring Community](https://community.ring.com/t/subscription-lapsed-and-i-need-lost-videos/7015), about 15,000 views). "Cloud Storage set to 180 days but only saves 90 days" ([r/Ring, Aug 2026](https://www.reddit.com/r/Ring/comments/1w220y5/videos_deleted_after_90_days_instead_of_180_days/)) | Keeps a separate copy that does not expire with Ring's storage period |
| **Bulk export is tedious** | "Lots of clicking... There is no 'Select All'" ([r/Ring, Sep 2026](https://www.reddit.com/r/Ring/comments/1wgq6ub/batchbulk_export_again/)). Owners maintain scripts for it ([RingVideos](https://github.com/mmckechney/RingVideos), [ring-bulk-downloader](https://github.com/goravsoni/ring-bulk-downloader)) | Saves continuously, so there is nothing to export by hand |
| **Paying more must feel worth it** | "paying another $3 per device per month, NOT including storage? Definitely not worth it" ([r/Ring, Dec 2026](https://www.reddit.com/r/Ring/comments/1ygje0u/i_built_an_app_that_copies_new_ring_clips_into/)) | No extra charge for storage: clips go to a drive the customer already has |
| **Finding the right clip later** | Someone who needed video as evidence found days of history gone ([r/Ring, Jan 2026](https://www.reddit.com/r/Ring/comments/1qaf0ou/in_major_need_of_help_video_evidence_of_a_crime/)). Another did not know how to give police a two-hour window ([r/Ring, May 2026](https://www.reddit.com/r/Ring/comments/1tqtk8h/how_to_share_a_certain_dates_video_with_the_police/)) | Search by camera, date, time and event type, then download one clip or a set |

**What "yours to keep" means, exactly:** files already saved stay in the customer's folder and Drive after they cancel, and they open without Everkeep. It does **not** mean we can recover clips recorded before linking.

**Limits of this evidence**

- The $5 "yes" is one person, answering a price per **month**, not per camera. The same thread has "Nope! No more subscription !!!".
- Another owner wrote "If I don't need the footage within 60 days, I am not likely to need it enough". Our best buyers are people who already want their own copy: NAS and PC users, multi-camera homes, landlords and small businesses.

## 2. Competitive Differentiation (Content Policy 3.1 / 3.3 Check)

Checked on December 25, 2026 against each app's Ring Appstore listing and, for Vault, its website. "Not advertised" means we did not find it there. It does not mean the app lacks it.

| Capability | Everkeep (planned) | Footage Forever | Vault | Save to Google Drive | VideoArchiver |
|---|---|---|---|---|---|
| Automatic copy of new clips | Yes | Yes | Yes | Yes, by rules | Yes |
| **Price per camera** | **$2.99** | $2.99 | $1.99 | $1.99 | $2.99 |
| **Plain folder on a Windows PC or home NAS** | **Yes**, no public address needed | Not advertised | NAS only with S3 storage at a public HTTPS address | Not advertised | Not advertised |
| Google Drive | Yes | Hosted in their cloud | Yes, plus OneDrive, Dropbox, Box, pCloud, S3 | Yes | Yes, plus Dropbox, OneDrive, S3 |
| Search | Camera, date, time, event type | Plain-language search | Not advertised | Not advertised | Not advertised |
| Shows what was **not** saved, and why | **Yes** | Not advertised | Not advertised | Transfer status | Per-clip status log |
| Incident folder and case download | Yes, light | Time-span MP4 | "Claim Kit" (timeline, stills, video, PDF) | Not advertised | Not advertised |
| Share by link | No, customer sends the file | Yes | Yes | Not advertised | Not advertised |
| Free trial | None | 7 days | 7 days | 7 days | 7 days |

Sources: [Footage Forever](https://ring.com/appstore/footage-forever), [Vault](https://ring.com/appstore/home-field-vault) and [its site](https://homefield.tv/), [Save to Google Drive](https://ring.com/appstore/save-to-google-drive), [VideoArchiver](https://ring.com/appstore/videoarchiver).

**What we lead with**

1. **Your own PC or NAS,** with no router setup and no public address.
2. **Two copies at once:** local and Google Drive, for one price.
3. **A searchable archive,** not only a folder full of files.
4. **Honest status.** If a clip was not saved, we say so and say why.

**Policy position.** Backup first puts us close to four existing apps, so 3.1 (Copycats) and 3.3 (Spam, saturated categories) are a real risk. We answer it in two ways:

- **Real differences, shown first:** local folder, archive and gap log appear in the first screenshots and reviewer notes.
- **A visible incident layer:** Ring's pivot approval was relayed to us as "video documentation and incident management app". The listing line should honestly cover both halves, for example *"Automatic video backup and incident records"*. We have not seen the original email. Whoever holds it should check that automatic backup is inside the approved scope before we submit.

## 3. Pricing & Hard-Paywall Math

### The plan to submit: $2.99 per camera or doorbell per month, no free trial

**Rules that shape it** ([billing](https://developer.amazon.com/docs/ring/billing.html), [Challenge](https://ring.com/appchallenge))

- One plan, one fixed monthly USD price per camera or doorbell. No tiers, annual plans or bundles. Sensors are free add-ons.
- **The plan cannot be edited after Submit.** A later price change can take 45 days or more, so treat this as our contest price.
- Ring keeps 10%, takes the payments, and handles sales tax for US customers.
- The Grand Prize needs **at least 100 paying accounts and $500 MRR**, counts at most $25 a month per account, and goes to the highest MRR.

**The three prices side by side (Modeled)**

| | **$2.99** | $3.49 | $3.99 |
|---|---|---|---|
| Counted MRR per account | **$7.55** | $8.68 | $9.78 |
| We keep per account, after Ring's 10% | **$6.84** | $7.98 | $9.12 |
| MRR at the 100-account floor | **$755** | $868 | $978 |
| MRR at 250 accounts | **$1,886** | $2,170 | $2,444 |
| Accounts needed for $500 | **67** | 58 | 52 |
| Accounts it must keep to match $2.99 | **-** | **87%** | **77%** |
| A 1-camera home pays | **$2.99** | $3.49 | $3.99 |
| A 4-camera home pays | **$11.96** | $13.96 | $15.96 |
| Cameras to reach the $25 cap | **9** | 8 | 7 |

At equal account numbers the higher price always wins. The real question is how many accounts each price loses.

**How many accounts does a higher price lose?** Published link rates give two readings: all clicks pooled, or the middle (median) app. This example takes a campaign that would leave 150 paying accounts at $2.99.

| Price | Share of accounts kept | Paying accounts | MRR | Clears 100 accounts? |
|---|---|---|---|---|
| **$2.99** | 100% | **150** | **$1,132** | **Yes** |
| $3.49, median reading | 87% (our midpoint, no data) | 130 | $1,128 | Yes |
| $3.49, pooled reading | 71% (our midpoint, no data) | 106 | $920 | Barely |
| $3.99, median reading | 74% | 110 | $1,076 | Barely |
| $3.99, pooled reading | 41% | 62 | $606 | **No, disqualified** |

**Why $2.99**

- **It has the best or equal-best MRR in every reading.** $3.99 needs to keep 77% of accounts. The data shows 41% pooled, 74% by median, and 68% with the largest app at each price removed.
- **It protects the 100-account gate.** For 100 accounts to survive at $3.99, the same campaign would need to produce about 136 to 244 at $2.99.
- **$3.49 is a guess.** No listed app charges it. At best it ties with $2.99, while giving up accounts we need.
- **Rivals cap us.** The four closest apps charge $1.99 or $2.99, and all offer 7 days free. We ask for payment on day one, so also being the most expensive would be hard to defend.
- **It need not be lower.** Vault at $1.99 and Footage Forever at $2.99 have almost the same link rate (7.29% and 7.22%).

**The Founder has locked $2.99.** The comparison above stays as the record of why.

**Path to the prize**

- **Aim well past 100.** With Growth's 85% retention assumption, 100 surviving accounts need about **118** sign-ups (Modeled). Refunds, chargebacks and cancellations in the two weeks after May 1 remove an account.
- **Camera count matters too.** Moving the average account from 2.54 to 4 cameras lifts MRR per account from $7.55 to $11.96. Landlords and multi-camera homes are worth extra effort.
- **100 single-camera accounts would not qualify:** that is only $299. We need an average of at least 1.7 cameras at 100 accounts.
- **$500 only qualifies us.** The highest MRR wins, and we do not know rivals' numbers.
- **Reach check (Modeled):** Footage Forever had 1,219 listing clicks in 30 days. That pace over our 61 days is about 2,480 clicks, or 151 links at a 6.09% link rate. About 78% of those would have to pay to give us 118. Appstore browsing alone is unlikely to be enough.

**Where these numbers come from**

- **Market signal (Measured):** Ring-published 30-day figures as of December 1, 2026, via [Pubstoop](https://pubstoop.com/index.md) (our standard source for Ring Appstore prices and rivals; catalog dated December 24, 2026), for apps with 50 or more clicks, excluding one outlier (Video Wall Live).

  | Price per camera | Apps | Clicks | Accounts linked | Pooled link rate | Median app | Price × links per 1,000 clicks |
  |---|---|---|---|---|---|---|
  | $1.99 | 8 | 4,710 | 292 | 6.20% | 6.30% | $123.37 |
  | **$2.99** | 13 | 3,824 | 233 | **6.09%** | **4.40%** | **$182.18** |
  | $3.49 | 0 | - | - | - | - | - |
  | $3.99 | 4 | 1,401 | 35 | 2.50% | 3.24% | $99.68 |

  The last column compares prices. It is not revenue: it assumes one camera per account and that every linked account pays.

  A hint, not proof: $3.99 rests on only four apps, none of them a backup app, and a link is not a paid subscription. **Nothing here tests a 0-day paywall.**
- **Camera mix (assumption):** average 2.54 per account (35% have 1, 27% have 2, 16% have 3, 10% have 4, 5% have 5, 3% have 6, 3% have 8, 1% have 10). The nearest benchmark is 2.21 devices per owning household ([Parks Associates](https://www.parksassociates.com/blogs/press-releases/parks-associates-30-of-internet-households-own-either-a-smart-camera-or-a-smart-video-doorbell), read in a search summary only).

**Reducing paywall fear without a trial:** a short product video, a sample folder to look through, a price calculator, plain "what we can't do" copy, and "cancel anytime in Ring".

## 4. Core User Flows & UI Direction

**Design rule:** most people arrive on a phone from the Ring app, so the first saved clip must not depend on a computer. Google Drive finishes on the phone. The PC or NAS copy is offered right after.

```mermaid
flowchart TD
  A[Ring Appstore listing: price and limits] --> B[Ring: choose cameras, subscribe, consent]
  B --> C[Everkeep opens, no password or form]
  C --> D{Any camera encrypted?}
  D -- Yes --> E[Show which cameras cannot be saved, and what to do]
  D -- No --> G{Where should clips go?}
  E --> G
  G -- Google Drive --> H[Approve access on phone]
  G -- PC or NAS --> I[Email link, install, enter short code]
  H --> J[First clip saved]
  I --> J
  J --> K[Archive: browse, search, download]
  K -.optional.-> L[Incident folder and case download]
```

Payment happens inside Ring, before we can check a camera's encryption. The listing must therefore state that limit clearly. Confirm the exact order of the Ring steps in the first beta rollout, because Ring's staging skips the subscription step.

### 4.1 Subscribe and link
- Ring starts the link. Our site sends people to the Ring Appstore listing and never shows a "Connect Ring" button.
- We identify the customer on the server from Ring's one-time code and Ring's user record. **An email supplied by the browser is never trusted.**
- No password, form or email check during linking. Returning visitors sign in with a 6-digit emailed code.
- If a paid camera cannot be saved, say so on the first screen and show how to remove it or cancel in Ring. Never let someone keep paying without knowing.
- Ring tells us when a subscription starts or ends. Serve only cameras with an active subscription, and check the full list daily.
- **Cancelling happens in Ring.** Deleting an Everkeep account does not stop Ring's charge, so the delete screen must say so and link to the cancel steps.

### 4.2 Choose where clips go
- **Windows PC or NAS:** normal MP4s in readable folders, such as `Front Door / 2027-03-12 / 14-14-05 Motion.mp4`. Nothing to open on the router.
- **Google Drive:** access only to files Everkeep creates or the customer picks.
- One destination is required. Both are encouraged.
- **Storage warning:** no storage maths at setup. Warn once, plainly, when a drive is nearly full, and say what to do. Never delete old clips without being told to. (For planning only: an average home adds about 11 GB a month by our estimate.)

### 4.3 The archive (home screen)
- Newest clips first, filtered by camera, date, time and event type. Play, download one, or select many.
- **Health line on every screen:** "Last clip saved 8 minutes ago." Alert if saving stops, with at most one routine email a day.
- Cameras show the customer's own names and one status: saving, offline, or **not being saved**. Never count an unreadable file as a backup.

```text
+--------------------------------------------------+
| Everkeep        Saving OK - last clip 8 min ago  |
+--------------------------------------------------+
| [ Camera v ]  [ Date v ]  [ Time v ]  [ Event v ]|
|--------------------------------------------------|
| Fri, Mar 12                          [ Select ]  |
| 2:16 PM  Garage       NOT SAVED: camera offline  |
| 2:15 PM  Driveway     Motion     PC + Drive      |
| 2:14 PM  Front Door   Doorbell   PC + Drive      |
| 1:02 PM  Backyard     Motion     PC + Drive      |
|--------------------------------------------------|
| 1,284 clips saved     PC: 212 GB free            |
| [ Archive ]     [ Incidents ]     [ Settings ]   |
+--------------------------------------------------+
        Sample data for illustration
```

### 4.4 Incidents (light layer)
Three actions, one screen, never in the way of the archive:
1. Select clips, then **Add to incident**. Give it a name and an optional note.
2. Known gaps in that time range are listed automatically, such as "Garage: camera offline".
3. **Download case:** a ZIP with the clips and a one-page summary. The customer sends it themselves. Everkeep never contacts police or insurers.

**Look and feel:** calm and factual, like a well-kept folder. No sirens, red alarms or fear copy. Large text, one main action per screen, WCAG 2.2 AA.

### 4.5 In and out of the MVP

| In | Out until after May 1 |
|---|---|
| Linking, Ring subscription states, cancel guidance | AI search, summaries or descriptions |
| Windows PC, NAS (Docker), Google Drive | Other clouds, macOS program, native phone apps |
| Searchable archive, health alerts, gap log | Live view, public share links, hosted video vault |
| Incident folder, note, case ZIP | Claim tracking, suggested clips, adding outside files |
| Account deletion, tutorial, error states | Face or plate recognition, watchlists, any police integration (**never** without a new board) |

**The certified build is the May 1 build.** Material feature changes need 45 days' notice, and Ring's launch deadline to snapshot is only 61 days. If scope must shrink, cut the case summary page first, then NAS. Never cut automatic saving, plain MP4s, the archive or the gap log.

## 5. Technical Architecture & Ring API Boundary

Confirmed through the `ring-appstore-knowledge` MCP and consistent with the Core Engineer's spike ([PR #2](https://github.com/gothicscientist/everkeep/pull/2)). Nothing has been run against a live Ring account yet.

| Hard limit | What it means for product and copy |
|---|---|
| Only clips recorded **after linking**, up to 180 days old, and only while Ring still holds them | Say "starts saving from today". Never "recover" or "save your history". |
| Only motion and doorbell recordings | Never "24/7", "continuous" or "every moment". |
| Permanent overlay with Ring logo, device ID, app name and time | Never "original", "unaltered" or "court-ready". **Final app name before certification.** |
| Encrypted cameras (E2EE or TAKE) are unsupported | Say so on the listing, which people see before paying. In the app, show it only when an encrypted camera is found, on that camera. |
| Audio is off by default | MVP saves without audio and says so. Changing this needs a new board. |
| Live view stops at 30 s (battery) or 60 s (wired) | Not used. |
| Up to 1080p and 15 minutes per request | Do not promise 4K copies. |
| We cannot unlink the account from Ring | "Delete account" erases our data, then guides the customer to cancel and unlink in Ring My Apps. |
| Removing a camera in Ring may send no notice | Check the camera list daily. |

**Direction (stack owned by the Core Engineer)**

- One server with a fixed internet address for linking, events, the archive index and subscription status.
- **No video library on our servers.** We keep the index (camera, time, event type, where it was saved) and incident notes, encrypted. Video goes to the customer.
- **PC/NAS path:** the companion program fetches clips through short-lived Ring links. A PC that was off catches up when it returns, while Ring still holds the clips. This path is unproven and needs Ring's confirmation.
- **Google Drive path:** clips pass through our server's memory and are not kept. Google lists this narrow permission (`drive.file`) as [non-sensitive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), needing only basic app verification.
- **Subscription status** comes from Ring's activated and deactivated notices, checked against its Subscriptions API. If the customer's Ring plan is cancelled, Ring ends our subscription too. No card data ever reaches us.

**If Ring says no to the companion program**

| Ring's answer | What ships |
|---|---|
| Allowed | PC/NAS + Google Drive |
| Allowed, but not with direct download links | Same, with clips passing through our server |
| Not allowed, or no answer when the build is ready to submit | **Google Drive + web archive.** Remove every PC/NAS claim. A customer may use Google's own desktop sync for a local copy. |

The last row would remove our strongest difference and the feature owners asked for most, and leave us beside two $1.99 Google Drive apps. This is the most important question to Ring.

**Cost estimate**

- **Base:** about $30 to $36 a month (Core Engineer's estimate).
- **Google Drive traffic (Modeled):** 20 clips a day at 7.5 MB each is about 4.5 GB per camera per month. At an assumed $0.09 per GB, that is about **$0.40 per camera**, against the $2.69 we keep. With 100 accounts all on Drive it is roughly $94 a month after AWS's 100 GB free allowance. Clip size, volume and rate need checking, because busy cameras could be several times higher.
- PC/NAS downloads that bypass our server add almost no traffic cost.

## 6. Compliance & Certification Risks

### Top risks

**1. Companion program.** Ring has not confirmed that a program on the customer's PC or NAS may download clips. Response: ask now (section 7), build Google Drive alongside it, and use the fallback in section 5 if there is no approval when the build is ready.

**2. TAKE encryption.** Ring began rolling out [TAKE](https://ring.com/support/articles/m508l/Using-TAKE-Throw-Away-the-Key-Encryption) in September 2026 and plans to make it the [default](https://techcrunch.com/2026/08/26/ring-introduces-a-new-encryption-standard-makes-it-the-default-for-cloud-features/).

- **Today:** a TAKE camera still appears to us, but its video is unreadable, even though requests look successful. Ring lists Appstore apps among features that need TAKE **paused**, which affects all of the customer's enrolled cameras.
- **Coming, no date:** Ring says it is ["working to enable partner apps to process the most recent 24 hours"](https://developer.amazon.com/docs/ring/developer-faq.html) of TAKE video.
- **Why it matters:** if TAKE spreads first, our market shrinks. Every rival that reads recordings faces the same limit.
- **Response:** state the limit on the listing, then check Ring's encryption flag at setup and before each save. Alert the customer when it changes. Explain the trade-off neutrally and never pressure anyone to pause it. Finish saving well within 24 hours, which makes a PC that is off for days a weak only destination. Ask Ring for a date.

### Other risks

| Risk | Level | Response |
|---|---|---|
| Seen as a copy of existing backup apps (3.1, 3.3) | High | Local folder, archive and gap log shown first; light incident layer visible; pivot email checked for backup |
| Promoting before approval | High | Ring's [Schedule, section 4](https://developer.amazon.com/docs/ring/ring-appstore-schedule.html) says we may not "sell, make available, or promote" the product before Ring approves it. Ask whether a waitlist page is allowed before spending on ads |
| Contest audit | High | Count only active paid subscriptions from Ring's own records, per unique account. No fake accounts, bots, paid installs, reimbursements, giveaways or pricing timed to May 1 |
| Wrong price locked in | High | The plan is final once submitted. Check that it reads $2.99, monthly, no free trial before pressing Submit |
| Reviewer cannot pass the paywall | Medium | Ask Ring for the approved method. Never grant free access in production |
| Missed-clip overclaims | Medium | Show gaps. No "guaranteed", "tamper-proof", "court-ready" or "never lose a clip" |
| Deletion must cover all copies (4.1.3) | Medium | Erase server data. Offer to delete Drive and local copies in the same step, with confirmation and a record |
| Sharing with police (4.3.1) | Medium | Customer downloads and sends it. Clear confirmation each time |
| Accusing or shaming people (1.2.5 to 1.2.7) | Medium | No public pages, suspect lists or cross-customer data |
| App name | Medium | Never "Ring" or "Amazon" in name or domain. Confirm "Everkeep" is clear to use before certification |
| Privacy zones | Low | Ring [applies them to video before we receive it](https://developer.amazon.com/docs/ring/certify.html) (preflight check UX-20), so cameras with privacy zones can be saved without extra masking. Never show zone coordinates to customers. Confirm with one test clip in staging |

None of these holds up engineering. The full Official Rules text was not found on any page we opened, so contest facts come from Ring's Challenge page.

## 7. Founder Decisions Needed

**Nothing is blocking the build.** The Founder has cleared engineering to start.

| Decision | Status |
|---|---|
| Automatic PC/NAS and Google Drive backup first, incidents as a light layer | **Locked** |
| Ring bills customers, monthly per camera or doorbell, no free trial | **Locked** |
| Price: $2.99 per camera per month | **Locked** |

**Only the Founder can do this** (request goes through the Chief of Staff). A paid app cannot be published until it is complete. It needs a US legal entity (a person in the US may use their full legal name) and a US bank account.

| Step | Open | Do this | Send back |
|---|---|---|---|
| 1. Register | [Ring developer console](https://developer.amazon.com/ring/console) | Sign in with the Amazon account that will own the app and finish registration | The registered developer name |
| 2. Billing | [App list](https://developer.amazon.com/ring/console/apps), then the app, then **Pricing and billing** | Under **4.1 Billing option**, choose **Ring bills customers** and confirm | "Done" |
| 3. Tax and payout | The "Set up payments in Amazon Developer" banner on that page | **Go to Tax Identity** (ends in a signed Form W-9), then **Go to Stripe Connect** (business details, bank account) | That the step shows **Complete**. Never send bank or tax details |
| 4. Plan | **4.2 Plans**, then **Add plan** | Plan name: up to 40 characters, without "Ring" or "Amazon". **No free trial**. Monthly price **2.99**. Submit. It cannot be edited afterwards | The plan ID under **Offer**, once it shows **Live** |

Steps come from [Ring's billing guide](https://developer.amazon.com/docs/ring/billing.html). The console pages need a sign-in, so we have not seen them ourselves. The Client ID, Client Secret and HMAC key are shown only once: put them straight into the secrets manager, never in chat or the repo. Problems go to [Ring developer support](https://developer.amazon.com/support/cases/new).

**Ready-to-send request to Ring Developer Support** (not sent; goes through the Chief of Staff)

> Subject: Four questions before we submit our Ring Appstore app
>
> We are building an app that automatically saves a customer's new Ring recordings to storage they own. We could not find these answers in your documentation. Could you confirm them in writing?
>
> 1. **PC and NAS companion:** May a program the customer installs on their own PC or NAS download their recordings directly, using the short-lived pre-signed links our server gets from your API? If not, may the clips pass through our server instead?
> 2. **TAKE encryption:** When will partner apps be able to process the most recent 24 hours of TAKE-encrypted video?
> 3. **Reviewer access:** Our app has no free trial. How should your reviewers get past the subscription step during certification?
> 4. **Waitlist page:** Before the app is approved, may we publish a page that describes it and collects email addresses, with nothing for sale?

If there is no reply, raise question 1 first at Ring's office hours on January 8 and 13, and still ask for the answer in writing.
