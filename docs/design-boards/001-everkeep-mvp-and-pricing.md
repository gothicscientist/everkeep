# Design Board: Everkeep MVP and Pricing (v1)

- **Status:** Product focus and main price locked by the Founder. One choice left: the fallback price (section 7)
- **Owner:** Product, Pricing & Design Lead
- **Target Milestone:** Certification as soon as the build passes preflight. Ring's own deadlines: submission recommended by February 15, certified and live by March 1, 2027
- **Last Updated:** 2026-12-25

**In one minute**

- **Product (locked):** automatic backup of new Ring clips to the customer's own PC, NAS and Google Drive, as normal MP4s they keep, with a searchable archive. Incident folders, gap notes and case downloads are a light extra.
- **Price (locked):** **$4.99 per account per month, all cameras included, no free trial.** We bill through our own Stripe checkout.
- **Needs Ring's written yes, twice:** permission to bill customers ourselves (rule 2.15), and confirmation that this revenue counts toward the Challenge. We have neither yet.
- **Watch the $1 gap:** 100 accounts at $4.99 is $499, and the Grand Prize needs $500. **Our qualifying floor is 101 paying accounts.**
- **Needed from the Founder:** one letter. If Ring says no to our own billing, do we charge **A: $1.99** or **B: $4.99** per camera?

How to read the numbers: **Measured** means a published figure we opened. **Modeled** means our arithmetic on assumptions. Quotes come from public posts and are not customers of ours.

## 1. Customer Pain & Value Proposition

**Value proposition:** *Every new Ring clip, saved automatically to your own computer and Google Drive. Normal video files. Yours to keep, even if you cancel.*

| Pain | What owners say | What Everkeep does |
|---|---|---|
| **Owners want a local copy** | "just want a local storage option. Such an option would silence many of the Ring critics." Asked about automatic backup to a computer or NAS at $5 a month: "Yes, that would be great!" ([validation thread](https://www.reddit.com/r/Ring/comments/1ygmyyu/comment/19txz6cp6jpmq/)) | Saves each new clip to a normal folder on a Windows PC or NAS |
| **Clips expire or vanish** | "in the 2 days that it was down there's a video I need" ([Ring Community](https://community.ring.com/t/subscription-lapsed-and-i-need-lost-videos/7015), about 15,000 views). "Cloud Storage set to 180 days but only saves 90 days" ([r/Ring, Aug 2026](https://www.reddit.com/r/Ring/comments/1w220y5/videos_deleted_after_90_days_instead_of_180_days/)) | Keeps a separate copy that does not expire with Ring's storage period |
| **Bulk export is tedious** | "Lots of clicking... There is no 'Select All'" ([r/Ring, Sep 2026](https://www.reddit.com/r/Ring/comments/1wgq6ub/batchbulk_export_again/)). Owners maintain scripts for it ([RingVideos](https://github.com/mmckechney/RingVideos), [ring-bulk-downloader](https://github.com/goravsoni/ring-bulk-downloader)) | Saves continuously, so there is nothing to export by hand |
| **Per-camera fees add up** | "paying another $3 per device per month, NOT including storage? Definitely not worth it" ([r/Ring, Dec 2026](https://www.reddit.com/r/Ring/comments/1ygje0u/i_built_an_app_that_copies_new_ring_clips_into/)) | One flat price for every camera on the account |
| **Finding the right clip later** | Someone who needed video as evidence found days of history gone ([r/Ring, Jan 2026](https://www.reddit.com/r/Ring/comments/1qaf0ou/in_major_need_of_help_video_evidence_of_a_crime/)). Another did not know how to give police a two-hour window ([r/Ring, May 2026](https://www.reddit.com/r/Ring/comments/1tqtk8h/how_to_share_a_certain_dates_video_with_the_police/)) | Search by camera, date, time and event type, then download one clip or a set |

**What "yours to keep" means, exactly:** files already saved stay in the customer's folder and Drive after they cancel, and they open without Everkeep. It does **not** mean we can recover clips recorded before linking.

**Limits of this evidence**

- The $5 "yes" is one person. The same thread has "Nope! No more subscription !!!".
- Another owner wrote "If I don't need the footage within 60 days, I am not likely to need it enough". Our best buyers are people who already want their own copy: NAS and PC users, multi-camera homes, landlords and small businesses.

## 2. Competitive Differentiation (Content Policy 3.1 / 3.3 Check)

Checked on December 25, 2026 against each app's Ring Appstore listing and, for Vault, its website. "Not advertised" means we did not find it there. It does not mean the app lacks it.

| Capability | Everkeep (planned) | Footage Forever | Vault | VideoArchiver |
|---|---|---|---|---|
| Automatic copy of new clips | Yes | Yes | Yes | Yes |
| **Price** | **$4.99 flat, all cameras** (if Ring approves) | $2.99 per camera | $1.99 per camera | $2.99 per camera |
| **Plain folder on a Windows PC or home NAS** | **Yes**, no public address needed | Not advertised | NAS only with S3 storage at a public HTTPS address | Not advertised |
| Google Drive | Yes | Hosted in their cloud | Yes, plus OneDrive, Dropbox, Box, pCloud, S3 | Yes, plus Dropbox, OneDrive, S3 |
| Search | Camera, date, time, event type | Plain-language search | Not advertised | Not advertised |
| Shows what was **not** saved, and why | **Yes** | Not advertised | Not advertised | Per-clip status log |
| Incident folder and case download | Yes, light | Time-span MP4 | "Claim Kit" (timeline, stills, video, PDF) | Not advertised |
| Share by link | No, customer sends the file | Yes | Yes | Not advertised |
| Free trial | None | 7 days | 7 days | 7 days |

Sources: [Footage Forever](https://ring.com/appstore/footage-forever), [Vault](https://ring.com/appstore/home-field-vault) and [its site](https://homefield.tv/), [VideoArchiver](https://ring.com/appstore/videoarchiver).

**What we lead with**

1. **Your own PC or NAS,** with no router setup and no public address.
2. **One price for the whole home.** Cheaper than the $2.99 apps from two cameras, and cheaper than Vault from three.
3. **Two copies at once:** local and Google Drive.
4. **Honest status.** If a clip was not saved, we say so and say why.

**Policy position.** Backup first puts us close to three existing apps, so 3.1 (Copycats) and 3.3 (Spam, saturated categories) are a real risk. We answer it in two ways:

- **Real differences, shown first:** local folder, flat price and the gap log appear in the first screenshots and reviewer notes.
- **A visible incident layer:** Ring's pivot approval was relayed to us as "video documentation and incident management app". The listing line should honestly cover both halves, for example *"Automatic video backup and incident records"*. We have not seen the original email, so Ring should confirm that automatic backup is inside the approved scope.

## 3. Pricing & Hard-Paywall Math

### Main plan (locked): $4.99 per account per month, 0-day trial

One Ring account, every camera and location on it, one flat monthly price, paid on our own Stripe page.

**What Ring's rules say**

| | Ring bills customers | **You bill customers (our plan)** |
|---|---|---|
| Flat price per account | Not supported. One fixed monthly price **per camera or doorbell** | **Possible.** We set and collect it |
| Ring's fee | 10% | **0%** ([rule 5.2](https://developer.amazon.com/docs/ring/program-requirements.html)) |
| Permission | Standard | **Ring's written permission** ([rule 2.15](https://developer.amazon.com/docs/ring/program-requirements.html)). ["Ring reviews each app that uses this option"](https://developer.amazon.com/docs/ring/billing.html) |
| Can it be taken away? | Not applicable | **Yes, with at least 30 days' written notice** |
| Tax, refunds, failed cards | Ring handles billing, and tax for US customers | **We do** |
| When it locks | When certification starts | When certification starts |

**Three things Ring must confirm in writing before we rely on this**

1. **Permission** to charge $4.99 per account through our own checkout.
2. **Prize eligibility.** The [Challenge page](https://ring.com/appchallenge) counts "active, paid subscription fees" and says Ring verifies revenue. It does not say whether revenue billed outside Ring counts, or what proof is needed.
3. **Stability.** A withdrawal on 30 days' notice between launch and May 1 could erase our MRR. Ask Ring to keep permission in place through the two-week refund window after May 1.

**Path to the prize**

| Paying accounts on May 1 | MRR at $4.99 flat |
|---|---|
| 100 | **$499.00, misses the $500 minimum by $1** |
| **101** | **$503.99, qualifies** |
| 250 | $1,247.50 |
| 500 | $2,495.00 |
| 1,000 | $4,990.00 |

- **Aim well past 101.** With Growth's 85% retention assumption, 101 surviving accounts need about **119** sign-ups (Modeled). Refunds, chargebacks and cancellations in the two weeks after May 1 remove an account.
- **Accounts are now the only lever.** A tenth camera adds value for the customer but $0 of MRR. Growth should chase households, not camera count.
- **$500 only qualifies us.** The highest MRR wins, and we do not know rivals' numbers.
- **Reach check (Modeled):** Footage Forever had 1,219 listing clicks in 30 days. That pace over our 61 days is about 2,480 clicks, or 151 links at a 6.09% link rate. About 79% of those would have to pay to give us 119. Appstore browsing alone is unlikely to be enough.

**What the customer pays**

| Cameras | **Everkeep flat** | Vault at $1.99 | Apps at $2.99 |
|---|---|---|---|
| 1 | $4.99 | $1.99 | $2.99 |
| 2 | $4.99 | $3.98 | $5.98 |
| 3 | **$4.99** | $5.97 | $8.97 |
| 4 | **$4.99** | $7.96 | $11.96 |
| 8 | **$4.99** | $15.92 | $23.92 |

Single-camera homes are our hardest sale. The local folder has to justify the difference there.

**What we keep (Modeled)**

- About **$4.49 of each $4.99**, after card, subscription and tax-tool fees on [Stripe's pricing page](https://stripe.com/pricing) (2.9% + $0.30, 0.7% and 0.5%). Confirm these at setup.
- Google Drive traffic costs roughly $0.40 per camera per month (section 5). An average Drive account still leaves about $3.46. **An account with about 11 or more busy cameras all on Drive would cost more than it pays.** Offer those accounts the PC or NAS copy first, and publish a clear fair-use limit instead of a hidden one.

**What we take on by billing ourselves:** checkout, receipts, sales tax, refunds, failed-card retries, one-tap cancel, and an audit export that matches each Stripe payment to one Ring account. Only paid, active, non-refunded accounts count as MRR in our own reports.

### Fallback: Ring bills, priced per camera

Used only if Ring declines our own billing, or has not approved it **when the build is ready to submit**. We do not hold the launch for an answer. The billing choice locks when certification starts, so whichever plan we submit with is, in practice, our contest plan.

| | **A: $1.99 per camera** | **B: $4.99 per camera** |
|---|---|---|
| Average counted per account (Modeled) | **$5.05** | **$11.83** |
| MRR at 100 accounts | $505 | $1,183 |
| MRR at 250 accounts | $1,264 | $2,957 |
| MRR at 500 accounts | $2,527 | $5,915 |
| We keep per account, after Ring's 10% | $4.55 | $11.41 |
| A 1-camera home pays | $1.99 | $4.99 |
| A 4-camera home pays | $7.96 | $19.96 |
| Against rivals | Matches Vault, the cheapest | The most expensive of the four |
| Link rate at this price (Measured) | 6.20% | 2.94% |

**Recommendation: A.** B earns 2.34 times as much per account, so it wins on money if it keeps more than about **43%** of A's customers. The market data suggests about 47%, which is too close to call. The tie-breaker is the 100-account minimum: at that 47%, a price that would bring 150 accounts at $1.99 brings only about 71 at $4.99, and **we would not qualify at all**. A is also closest to the Founder's $4.99 per household.

*Pick B only if* we expect well over 210 accounts at the lower price, enough for B to clear 100 as well.

*A's weak spot:* it needs an average of 2.51 cameras to reach $500 at 100 accounts. At 2.21 cameras it takes 114 accounts.

**Where these numbers come from**

- **Market signal (Measured):** Ring-published 30-day figures as of December 1, 2026, via [Pubstoop](https://pubstoop.com/), for apps with 50 or more clicks, excluding one outlier (Video Wall Live).

  | Price per camera | Apps | Clicks | Accounts linked | Link rate |
  |---|---|---|---|---|
  | $1.99 | 8 | 4,710 | 292 | 6.20% |
  | $2.99 | 13 | 3,824 | 233 | 6.09% |
  | $3.99 | 4 | 1,401 | 35 | 2.50% |
  | $4.99 | 17 | 8,660 | 255 | 2.94% |

  A hint, not proof: these are different apps, and a link is not a paid subscription. **Nothing here tests a flat account price or a 0-day paywall.**
- **Camera mix (assumption):** average 2.54 per account (35% have 1, 27% have 2, 16% have 3, 10% have 4, 5% have 5, 3% have 6, 3% have 8, 1% have 10). The nearest benchmark is 2.21 devices per owning household ([Parks Associates](https://www.parksassociates.com/blogs/press-releases/parks-associates-30-of-internet-households-own-either-a-smart-camera-or-a-smart-video-doorbell), read in a search summary only).
- **Cap:** the Challenge counts at most $25 per account. Flat $4.99 never reaches it. A reaches it at 13 cameras, B at 6.

**Reducing paywall fear without a trial:** a short product video, a sample folder to look through, plain "what we can't do" copy, and one-tap cancel. All three rivals offer 7 days free, so this page has to work hard.

## 4. Core User Flows & UI Direction

**Design rule:** most people arrive on a phone from the Ring app, so the first saved clip must not depend on a computer. Google Drive finishes on the phone. The PC or NAS copy is offered right after.

```mermaid
flowchart TD
  A[Ring Appstore listing] --> B[Ring: choose cameras, consent]
  B --> C[Everkeep opens, no password or form]
  C --> D{Any camera encrypted?}
  D -- Yes --> E[Show which cameras cannot be saved]
  D -- No --> F[Pay $4.99 a month]
  E --> F
  F --> G{Where should clips go?}
  G -- Google Drive --> H[Approve access on phone]
  G -- PC or NAS --> I[Email link, install, enter short code]
  H --> J[First clip saved]
  I --> J
  J --> K[Archive: browse, search, download]
  K -.optional.-> L[Incident folder and case download]
```

Billing ourselves has one real advantage: we can check encryption **before** charging. On the fallback plan, payment happens inside Ring's flow instead. Confirm the exact order in staging for both.

### 4.1 Link and pay
- Ring starts the link. Our site sends people to the Ring Appstore listing and never shows a "Connect Ring" button.
- We identify the customer on the server from Ring's one-time code and Ring's user record. **An email supplied by the browser is never trusted.**
- No password, form or email check during linking. Returning visitors sign in with a 6-digit emailed code.
- Checkout shows the price, the monthly renewal, which cameras can be saved, and how to cancel. If none can be saved, we do not take payment.
- Stop billing when the customer cancels, deletes the account or unlinks from Ring.

### 4.2 Choose where clips go
- **Windows PC or NAS:** normal MP4s in readable folders, such as `Front Door / 2027-03-12 / 14-14-05 Motion.mp4`. Nothing to open on the router.
- **Google Drive:** access only to files Everkeep creates or the customer picks.
- One destination is required. Both are encouraged.
- **Storage warning:** at our traffic estimate, an average home adds about 11 GB a month, so a free 15 GB Google account could fill in about six weeks. Show the estimate at setup and warn before it is full. Never delete old clips without being told to.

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
| Linking, checkout, cancel, billing states | AI search, summaries or descriptions |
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
| Encrypted cameras (E2EE or TAKE) are unsupported | Say so on the listing, before payment, and in the app. |
| Audio is off by default | MVP saves without audio and says so. Changing this needs a new board. |
| Live view stops at 30 s (battery) or 60 s (wired) | Not used. |
| Up to 1080p and 15 minutes per request | Do not promise 4K copies. |
| We cannot unlink the account from Ring | "Delete account" erases our data and stops billing, then guides the customer to Ring My Apps. |
| Removing a camera in Ring may send no notice | Check the camera list daily. |

**Direction (stack owned by the Core Engineer)**

- One server with a fixed internet address for linking, events, the archive index and billing.
- **No video library on our servers.** We keep the index (camera, time, event type, where it was saved) and incident notes, encrypted. Video goes to the customer.
- **PC/NAS path:** the companion program fetches clips through short-lived Ring links. A PC that was off catches up when it returns, while Ring still holds the clips. This path is unproven and needs Ring's confirmation.
- **Google Drive path:** clips pass through our server's memory and are not kept. Google lists this narrow permission (`drive.file`) as [non-sensitive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), needing only basic app verification.
- **One "is this account paid?" switch,** fed by Stripe on the main plan or by Ring's subscription notices on the fallback. The rest of the app should not care which, so Ring's answer changes one part instead of the product.
- **Not documented by Ring:** whether its subscription notices, automatic cancellation when a Ring plan ends, and My Apps controls work for apps that bill customers themselves. Assume they do not until Ring answers.

**If Ring says no to the companion program**

| Ring's answer | What ships |
|---|---|
| Allowed | PC/NAS + Google Drive |
| Allowed, but not with direct download links | Same, with clips passing through our server |
| Not allowed, or no answer when the build is ready to submit | **Google Drive + web archive.** Remove every PC/NAS claim. A customer may use Google's own desktop sync for a local copy. |

The last row would remove our strongest difference and the feature owners asked for most, so this question to Ring matters as much as billing.

**Cost estimate**

- **Base:** about $30 to $36 a month (Core Engineer's estimate).
- **Google Drive traffic (Modeled):** 20 clips a day at 7.5 MB each is about 4.5 GB per camera per month. At an assumed $0.09 per GB, that is about **$0.40 per camera**. With 100 accounts all on Drive it is roughly $94 a month after AWS's 100 GB free allowance. Clip size, volume and rate need checking, because busy cameras could be several times higher.
- PC/NAS downloads that bypass our server add almost no traffic cost.

## 6. Compliance & Certification Risks

### Top risks

**1. Billing approval.** No written permission, no confirmation that the revenue counts, and permission can be withdrawn on 30 days' notice. Response: ask Ring now (draft in section 7), build the payment switch, and keep the fallback plan ready to submit.

**2. TAKE encryption.** Ring began rolling out [TAKE](https://ring.com/support/articles/m508l/Using-TAKE-Throw-Away-the-Key-Encryption) in September 2026 and plans to make it the [default](https://techcrunch.com/2026/08/26/ring-introduces-a-new-encryption-standard-makes-it-the-default-for-cloud-features/).

- **Today:** a TAKE camera still appears to us, but its video is unreadable, even though requests look successful. Ring lists Appstore apps among features that need TAKE **paused**, which affects all of the customer's enrolled cameras.
- **Coming, no date:** Ring says it is ["working to enable partner apps to process the most recent 24 hours"](https://developer.amazon.com/docs/ring/developer-faq.html) of TAKE video.
- **Why it matters:** if TAKE spreads first, our market shrinks. Every rival that reads recordings faces the same limit.
- **Response:** check Ring's encryption flag before payment and before each save. Alert the customer when it changes. Explain the trade-off neutrally and never pressure anyone to pause it. Finish saving well within 24 hours, which makes a PC that is off for days a weak only destination. Ask Ring for a date.

### Other risks

| Risk | Level | Response |
|---|---|---|
| Ring disallows the companion program | High | Written answer from Ring; Google Drive fallback above |
| Seen as a copy of existing backup apps (3.1, 3.3) | High | Local folder, flat price and gap log shown first; light incident layer visible; pivot scope confirmed |
| Privacy zones | High | Ring says apps must not store video from areas marked as privacy zones, and its docs do not say whether delivered clips are already masked. Test in staging and ask Ring. If they are not masked, the MVP does not save cameras that have a privacy zone, and says so before payment |
| Promoting before approval | High | Ring's [Schedule, section 4](https://developer.amazon.com/docs/ring/ring-appstore-schedule.html) says we may not "sell, make available, or promote" the product before Ring approves it. Ask whether a waitlist page is allowed before spending on ads |
| Contest audit | High | Stripe records matched to unique Ring accounts. No fake accounts, bots, paid installs, reimbursements, giveaways or pricing timed to May 1 |
| Wrong price locked in | High | Do not confirm the billing option at submission, or press Submit on a Ring plan, until Ring's answer or the fallback letter is in hand |
| Reviewer cannot pass the paywall | Medium | Ask Ring for the approved method. Never grant free access in production |
| Missed-clip overclaims | Medium | Show gaps. No "guaranteed", "tamper-proof", "court-ready" or "never lose a clip" |
| Deletion must cover all copies (4.1.3) | Medium | Erase server data. Offer to delete Drive and local copies in the same step, with confirmation and a record |
| Sharing with police (4.3.1) | Medium | Customer downloads and sends it. Clear confirmation each time |
| Accusing or shaming people (1.2.5 to 1.2.7) | Medium | No public pages, suspect lists or cross-customer data |
| App name | Medium | Never "Ring" or "Amazon" in name or domain. Confirm "Everkeep" is clear to use before certification |

None of these holds up engineering. The full Official Rules text was not found on any page we opened, so contest facts come from Ring's Challenge page.

## 7. Founder Decisions Needed

**Locked by the Founder**

- **Product:** automatic PC/NAS and Google Drive backup first. Incidents are a light layer.
- **Price:** $4.99 per account per month, no trial, billed by us once Ring approves.

**One choice left. Reply "A" or "B".**

> If Ring declines our own billing, or has not approved it when the build is ready to submit, we charge per camera through Ring:
>
> - **A: $1.99 per camera** (recommended). About $5.05 per account. Safer for reaching 100 accounts.
> - **B: $4.99 per camera.** About $11.83 per account. Higher ceiling, but likely to bring fewer than half as many accounts.

**Only the Founder can do this:** complete the Ring developer portal, tax form and Stripe setup, because they need the Founder's identity, a US bank account and tax details. Set up both our own Stripe account and Ring's Stripe Connect, so the fallback is ready.

**Ready-to-send request to Ring** (not sent; goes through the Chief of Staff)

> Subject: Written permission for "You bill customers" and Challenge eligibility
>
> We are a Ring Appstore Challenge entrant building an app that automatically backs up a customer's new Ring recordings to storage they own, and organizes them into incident records. We would like to choose "You bill customers" and charge a flat $4.99 per month per account, covering all of that customer's cameras. Please confirm in writing:
>
> 1. Do you permit this under Program Requirements 2.15? If so, can the permission stay in place through at least May 15, 2027?
> 2. Does revenue billed this way count toward Grand Prize MRR, and what records will you need to verify it?
> 3. Do Ring's subscription notices, automatic cancellation and My Apps controls apply to apps that bill customers themselves? How is the price shown on the listing?
> 4. May a companion program on the customer's own PC or NAS download their clips using short-lived links issued through our server?
> 5. Is automatic backup within the scope of our approved pivot?
> 6. When will partner apps be able to process TAKE-encrypted video?
> 7. Are privacy zones already masked in the clips delivered to apps?
> 8. How should your reviewers get past a paywall with no free trial?
> 9. May we run a waitlist page before the app is approved?

If there is no reply, raise questions 1, 2 and 4 at Ring's office hours on January 8 and 13, and still ask for the answer in writing.

**What starts now:** the Core Engineer can build linking, saving, the archive and the payment switch, since none of them depends on the letter. Growth should replace $2.99 per camera with $4.99 per account and track paying accounts, with 101 as the floor.
