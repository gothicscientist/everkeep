# Design Playbook

How we make Everkeep sell in three seconds, feel wonderful to use, and keep people paying. Every screen and store picture is checked against this page before it ships.

**Last updated:** 2026-12-25. **Owner:** Product & Design Lead. **See it applied:** [Design Board 002, the Pine](design-boards/002-visual-design-board-pine-v4.md).

**Four rules above all others**

1. **The pine is the brand.** Layered boughs, a dark natural trunk, a crisp white moon, and one glow behind it. It never changes shape and never keeps score.
2. **Color with depth.** Deep evergreen, mint aurora, moon white, a little gold, and ivory. Never plain black and white. Never purple or neon.
3. **Cut the words.** If the picture says it, delete the sentence. No walls of limits on store pictures or in normal use.
4. **No gamification. No growing tree. No earned badges.** Dopamine comes from tactile utility, atmospheric glow, and crisp motion.

**Our listing is our paywall.** On Ring, people pay on Ring's page *before* they ever open Everkeep. Advice about paywall screens therefore applies to our listing.

**How far to trust each source**

| Mark | Meaning |
|---|---|
| **A** | The company's own published result, a platform owner's guidance, or something we saw or measured ourselves |
| **B** | A vendor's data, a case study or a review. Often self-reported |
| **C** | One practitioner's experience. Useful taste, not proof |

Nothing here has been tested on Ring's store yet. Treat every number as a reason to try something, not a forecast.

## 1. What winning apps do, and what we took

"Seen" means we opened the app's own store pictures on December 25, 2026.

| App | What it does so well | What we took |
|---|---|---|
| **Flighty** | One rich color world, one hero object, one huge number (51,100 mi), and scenery that runs on into the next picture. (Seen, A; [App Store](https://apps.apple.com/us/app/flighty-live-flight-tracker/id1358823008)). Color-coded chapters ([Floow](https://www.floow.design/aso-screens/flighty), B) | One pine, one number, one color world per frame. A single forest through all five frames |
| **Lumy** | A sky that tells you something. Apple praised its carefully chosen colors and its elegant widgets ([Apple Design Awards 2025 finalist](https://developer.apple.com/design/awards/2025/), A) | The sky is the status. The aurora breathes while Everkeep is saving, and lifts when a clip lands |
| **Copilot Money** | Color carries meaning, and charts answer to touch ([Apple](https://developer.apple.com/articles/copilot-money/), A) | Green is saved, gold is light, ember is missed. The timeline is the chart |
| **Gentler Streak** | Warm and calm, with no comparison to other people ([Apple](https://developer.apple.com/news/?id=3m0ht22s), A) | A calm status line. Never a score, a streak or a comparison with other homes |
| **Things 3** | A task lifts into a card while the list steps back. Objects feel picked up ([MacStories](https://www.macstories.net/reviews/things-3-beauty-and-delight-in-a-task-manager/), B) | Cards lift under your finger. Clips hop into the folder you download |
| **Cash App** | One owned green, objects with real weight, motion written into the brand rules ([BUCK](https://buck.co/work/cash-app-visual-identity), B; [Creative Bloq](https://www.creativebloq.com/design/branding/cash-apps-new-brand-guidelines-make-style-guides-fun), B) | Chunky buttons with a real edge, and motion kept in one file everyone copies |
| **Apple Photos** | Your own pictures fill the screen, and the controls stay out of the way (our own reading, C) | Clips are large. Captions are a name and a time |

**The pattern behind all of them:** one hero object, one huge number, one owned color world, and a small physical response to every touch.

**Studied and turned down:** Forest's growing tree, Duolingo's streaks and Opal's milestone gems. They suit habits people are trying to build. Everkeep does its job by itself, so there is nothing for a customer to win. The Founder ruled this out on December 25, 2026.

## 2. Store pictures: sell it in three seconds

**What we measured (A).** Ring shows listing pictures about **171 px wide** and the icon about **54 px**. Anything small is unreadable.

1. **The icon comes first.** It is the largest thing on a Ring store card. Judge it at 54 px, on light and on dark.
2. **One picture, one promise.** ([Apple](https://developer.apple.com/app-store/product-page/), A; [Paul Solt](https://x.com/PaulSolt/article/2045580498232373433), C)
3. **Headline of two to five short words, at least 130 px tall in the 1024 px file.** It should read before the eye reaches the picture. Name the thing: "Keep clips past 180 days", not "Keep past 180 days".
4. **Sell the result.** "Outlives 180 days", not "Unlimited retention". ([Jorge Castillo](https://x.com/JorgeCastilloPr/status/1959518319393796405), C)
5. **No caveats, footnotes or helper sentences on a picture.** Limits belong in the listing text beside it.
6. **Every frame shows the real app.** Only the price frame may stand without a picture. Ring requires accurate pictures. Only the pine world and the headline are drawn. Mark sample footage SAMPLE until it is our own.
7. **Pine in every frame, a different light in each.** Aurora, morning, moonlight, dawn, night. The row should look like one place.
8. **One enlarged piece of the real page, not the whole screen.** A row, a card or a button. The words that sell need about 48 px or more in the 1024 px file to be read at 160 px. Never redraw a part to make it look better. (Our judgment, C. See [before and after](design-boards/006-conversion-and-certification-pack.md#before-and-after).)
9. **Two lines, and the second one pays off.** Give it the accent color: "Plain MP4s. **Yours to keep.**" (Seen at rivals, A. That it sells more is our judgment, C.)

## 3. Words & Clean UI Rules

Distilled from Apple HIG, Refactoring UI, X/Reddit mobile design studies (`r/UI_Design`, `r/iOSProgramming`, `r/UXDesign`), and Flighty / Apple Photos / Things 3 / Copilot Money:

1. **The Halving Rule:** Whatever copy is on a screen, cut it in half, then cut it in half again. Zero semantic disclaimers, zero CYA notes, zero storage-math footnotes, zero troubleshooting lectures on primary screens.
2. **One Primary Action & 0.5-Second Squint Test:** Every screen has one unmistakable focal point and at most one primary button. Never stack warning cards and upsell banners.
3. **Progressive Disclosure (Apple Photos / Things 3):** Default screens show clean thumbnails, crisp 2-line rows, and generous whitespace. Tuck secondary actions (overflow `⋯`), filters, encryption instructions, manual timezone override, and help/FAQ links behind taps or the Help tab.
4. **Typography & Whitespace Over Heavy Boxes (Refactoring UI):** Strict 4pt/8pt spacing scale, 2–3 type sizes max, weight and subtle hairline dividers instead of heavy nested borders and drop shadows.
5. **Thumb-Zone Ergonomics & Smart Defaults (Apple HIG):** Primary controls comfortably reachable (`>= 44px` targets), tinted pine charcoal instead of `#000`, and silent browser timezone detection (`Intl.DateTimeFormat().resolvedOptions().timeZone`) during onboarding instead of raw dropdowns.
6. **1–2 Word Status Chips:** Cameras and incidents use crisp scannable chips (`Saving`, `Offline`, `Encrypted`, `Not in plan`, `Ready`) — never explanatory paragraphs.

- **Screen title:** up to four words. **Button:** up to three. **Helper line:** only if someone would otherwise get stuck, up to ten words.
- Numbers beat adjectives. "11,418 clips saved" beats "Your footage is safe".
- **Where key facts live**

| Fact | Place |
|---|---|
| Encryption (TAKE and end-to-end) | Listing text; in the app, a crisp `Encrypted` chip plus a collapsed disclosure |
| Starts with new clips, with sound if the camera records it | Listing text and Help |
| Price, no free trial, cancel any time | Listing text; `$2.99/camera/mo` on Landing and Plan |
| How to cancel (Ring My Apps) | Settings, Plan (one calm line) |
| A clip that was not saved | On that clip, in ember |

**The word "Ring" never appears in our name, short description or detailed description** ([Ring Program Requirements, section 3](https://developer.amazon.com/docs/ring/program-requirements.html)). The short description is one sentence.

**Banned claims:** "24/7", "guaranteed", "never lose a clip", "tamper-proof", "court-ready", "forever". **Banned filler:** "seamless", "powerful", "effortless", "AI-powered".

## 4. Look and feel

| Thing | Rule |
|---|---|
| **Pine** | Use the drawing in [`pine.mjs`](design-boards/pine-v4/pine.mjs). Lit left, shaded right, dark trunk with roots. Nothing shines from the trunk. Do not redraw, tilt, resize to show progress, or recolor it |
| **Moon** | Crisp white with faint grey seas. Never yellow |
| **Glow** | One glow per scene, and it means *live*. Aurora is the working choice until the Founder picks from [four options](design-boards/pine-v4/png/logo-options.png) |
| **Color** | Evergreen for saved and main buttons. Mint light for live and just saved. Gold for a clip still copying and the biggest action on a page. Ember only for not saved. Ivory pages, never pure white or black |
| **Type** | Bricolage Grotesque, heavy, for headlines and numbers. Hanken Grotesk for the rest |
| **Numbers** | One hero number per screen, at least three times the size of the text beside it |
| **Depth** | Buttons have a real edge. Cards lift softly. Light comes from the top left |
| **Buttons** | One main button per screen |
| **Pictures** | Real camera scenes and our own landscape. No stock people, no generic icons as decoration |
| **Space** | Multiples of 4. Group with space first, then a card |

**Banned:** purple or neon gradients, glass blur, grids of identical feature cards, an icon beside every label, emoji in the interface, tiny capital labels above headings, and pictures that could belong to any other app.

**Use honest sample data.** Include a camera that is offline and a clip still copying. Perfect data looks fake.

## 5. Motion

The code to copy is [`motion.css`](design-boards/pine-v4/motion.css). See it in [`motion-preview.html`](design-boards/pine-v4/motion-preview.html).

| Size of moment | Feels like | Length | How often |
|---|---|---|---|
| **Touch** | A button sinks, a card lifts | Under 0.3 s | Every time |
| **A clip saves** | The card lands, its check draws, light leaves the card, the aurora lifts, the number rolls | About 2 s, never blocking | Each save while you watch |
| **First clip** | The same moment, full screen: the sky lights up behind the pine | About 2 s | Once |
| **Download a case file** | The button fills with the real progress, a check draws, and the label comes back after 3 s | As long as the real download | Every ZIP and PDF |
| **Live** | The status dot and the aurora breathe slowly | 5 s, on a loop | While saving works. Still when it does not |

- **Cause, then effect.** The clip lands first. Then its check draws. Then the light and the number answer. People should feel that *their* clip did it.
- **Fast in, soft landing.** Touch answers in under 0.3 s with only a little bounce. ([Emil Kowalski](https://emilkowal.ski/ui/7-practical-animation-tips), C)
- **Move the button's face, not its shadow.** It stays smooth. ([Josh Comeau](https://www.joshwcomeau.com/animation/3d-button/), C)
- **The reward is the result.** Show the clip, the check, the file. No points, no confetti, no "+1".
- **Never block, never nag.** Only the live glow may keep moving. With the device's "reduce motion" setting on, nothing moves at all, buttons and cards included.
- **Never claim early.** "Saved" and "Downloaded" play only after the real event, never on a timer. If the page is in the background, the moment waits until the customer looks.

### Tactile polish for three core moments (zero gamification)

| Moment | Pattern distilled from top utilities | How Everkeep applies it |
|---|---|---|
| **Timeline scrubbing** | **Apple Photos** (continuous thumbnail clarity, zero modal jumps) + **Copilot Money** (color-coded bars that answer to touch) | Synchronized multi-camera lanes on one clock rail. Saved clips stay evergreen, manual uploads carry an explicit gold `"Added by you"` tag, and offline gaps stay striped ember so silence is never hidden. Hovering or tapping a segment jumps straight to its inline clip note without leaving the timeline. |
| **Export completion** | **Things 3** (items visibly gather into a physical destination) + **Flighty** (calm, unmistakable confirmation card with real data) | Pressing `Download case ZIP` fills the button itself with real byte progress. Then a check draws, the button says `Downloaded` for 3 s, and the real file size stays under it. The summary PDF answers the same way. A partial or failed download never gets a check. Satisfaction comes from holding a verifiable bundle, never confetti or badges. |
| **First-session activation** | **Lumy** (the sky itself confirms the state) + **Flighty** (one immediate real artifact before asking for anything else) | Keep first link + Drive connect to three short steps, land directly on a live status hero (aurora breathing only once saving is actually active), and surface the very first saved clip large at the top with a crisp check draw. For returning devices, email magic-link + 6-digit code avoids password friction while keeping a one-tap Ring relink path visible. |

**We never use** growing or dying trees, badges, medals, streaks, levels, points, guilt, fake countdowns, invented discounts, pre-ticked extras or random prizes. Good tools bring people back. Tricks bring refunds.

## 6. Charging from day one

- **A hard paywall is a reasonable bet.** Across RevenueCat's apps, hard paywalls converted 10.7% by day 35 against 2.1% for freemium, with almost equal one-year retention. ([RevenueCat 2026](https://www.revenuecat.com/blog/growth/subscription-app-trends-benchmarks-2026), B.) Many of those apps offer a trial and we do not, so **do not use 10.7% as our forecast**.
- **Simple wins.** Superwall reports that one visual, one headline and one button beat a detailed comparison by 111%. ([Superwall](https://superwall.com/blog/the-paywall-tactics-behind-usd100k-month-apps), B)
- **"Cancel any time" sits right beside the price.** (Superwall, B)
- **Counter-evidence:** Opal's founder reports that paid conversion fell from 20% to 9% after going freemium, while the audience grew. ([RevenueCat](https://www.revenuecat.com/blog/growth/kenneth-schlenker-sub-club-podcast-2026), B.) Another developer found 84% of buyers paid only after skipping the first paywall. ([Sina Sinry](https://x.com/SinaSinry/status/2047931508950724696), C)

## 7. Keeping people

**Why people leave.** RevenueCat lists not using it enough (37%), cost (35%), a better alternative (10%) and technical trouble (7%). ([Source](https://www.revenuecat.com/blog/growth/subscription-app-churn-reasons-how-to-fix), B.) A backup app works quietly, so **being forgotten is our biggest danger**. Our answer is usefulness you can see: a live status, one honest count, how many clips have outlived Ring's 180 days, and a whole case in one tap.

1. **Reach the first saved clip fast,** then show it large, ready to watch. ([RevenueCat](https://www.revenuecat.com/blog/growth/premium-win-lifecycle-messaging), B)
2. **Three setup steps.** Teach by doing. ([Apple](https://developer.apple.com/design/human-interface-guidelines/onboarding), A)
3. **Answer "is it working?" at a glance.** "Saving new clips", the count, and a tick beside each place.
4. **Never hide a gap.** Show it once, clearly, on the clip.
5. **Stay neutral about encryption.** Offer both choices. Never push anyone to turn it off.
6. **Make leaving easy.** Say "Paid through" and the date, link to Ring My Apps, and keep their files theirs.
7. **Send good news.** A short monthly note: clips kept, clips past 180 days, anything missed (designed in [Board 004](design-boards/004-design-kit-emails-search-and-public-pages.md)). In month 1, omit "past 180 days" and tell the owner the exact date their first clip crosses 180 days. A month in which Ring reported nothing says "No new clips", in green, because nothing failed. When clips were missed, name the main reason ("Garage wasn't in your plan."). Say Drive, PC or NAS only where the clips of that month really are.

### The first week: one clear next step

There is no free trial, so a new customer has already paid when they first open Everkeep. In every state the top card answers three things, in this order: is it working, what do I have, and what do I do now. See [before and after](design-boards/first-week/README.md). These rules come from looking at our own screens (A for what we saw, no customer data yet).

| State | The card says | Next step |
|---|---|---|
| No plan | Start your plan | **How to start** opens Your cameras: numbered steps, then **Check my plan** |
| Ring did not answer about the plan | The count stays. Plan not confirmed. If you already paid, do not pay again | **Check again** |
| Every camera encrypted, with or without a plan | No camera to save. Without a plan: no price and no steps to pay | **Review cameras** |
| Drive not connected | One step left | **Connect Google Drive** |
| Connected, nothing yet | Ready for your first clip | Press the doorbell or walk past a camera |
| Nothing saved yet, and Ring had no recording of the newest event | Waiting for Ring. No recording from Ring | One line: cameras need a Ring Protect plan to record. The only place the app says it |
| First clip copying | Your first clip is on its way | None. Nothing to do |
| First clip saved | Your first clip is saved | **Watch it** |
| Any day after the first month | The count, then "277 in the last 30 days": what the last bill paid for. Hidden when it is zero or the same number | None |
| Quiet day | The count, the last clip, "Nothing new from Ring since." | None |
| One camera offline | The count, then a note that names the camera | Check its power and Wi-Fi |
| No camera from Ring, or none it can save (also before Drive) | The count stays. No camera to save | **Review cameras** |
| Drive full | The count stays. Google Drive is full | **See what fills it** |
| Drive signed out | The count stays. Google Drive signed out | **Reconnect Drive** |
| Ring signed out | The count stays. Ring is signed out | Open Everkeep from the Ring app |
| Plan ended | The count stays. Your plan ended, with the date | **How to restart** opens Your cameras: the end date and the steps in Ring My Apps |

1. **One next step per state.** One gold button at most. When there is nothing to do, show no button.
2. **Fix the first broken link first.** Check in this order: Ring, plan, cameras, Drive. Name one problem, not four. One exception: when no camera can be saved, say that before the plan. With several Ring accounts, a paid one whose clips cannot reach Google Drive leads, because waiting clips are given up after a day. Every other account that needs something gets a note with its name and its link.
3. **Say "saving" only when all four work.** A live light over a broken link is the worst thing we can show. All four must work in the same Ring account, and a confirmed plan alone never promises saving.
4. **Trouble never hides what they own.** The count stays on the card.
5. **Words before a zero.** "Ready for your first clip" beats "0 clips kept". Hide numbers that are still zero.
6. **Celebrate the first clip once.** The sky lights up only when an open page sees the count go from none to one. A reload shows the same words, still. With "reduce motion" on, only the words change.
7. **Quiet is a state.** Show when the last clip came, so silence does not look like a fault.
8. **The panel that needs them goes first,** with a gold edge. When it is done, it goes back to its place.
9. **Tools wait.** Search stays closed until someone opens it, and is not there before the first clip.
10. **Check marks are earned.** No check beside a camera that is not in the plan.
11. **Cancelling is in plain sight.** Under "Change or cancel" in Settings, with "Saved clips stay where they are."
12. **A picture that fails becomes a plain green tile,** never a broken icon.

### The Clips page: find it, open it, use it

1. **Order each row the way people look for it:** time and event, camera and length, then one status.
2. **An icon and a word for every status.** Green only when the clip is saved.
3. **Results before the form.** After a search, close the form and show each filter as a chip that one tap removes.
4. **No offers during a search.** The person came to find something.
5. **Offline is a fact, not an alarm.** An ember `!`, the word "Offline" and the exact times, the same as in an incident.

Before and after pictures: [Clips archive](design-boards/clips-archive/README.md).

### From first opening the app to a paid camera

Ring sells the plan and takes the payment. We cannot link to the listing or charge anyone, so our screens have two jobs: say exactly where to go, and notice when they come back.

1. **Start is the Ring Appstore. Restart is Ring My Apps.** Never mix them, and never show a Subscribe button that cannot subscribe.
2. **The price sits beside the place it is paid:** "$2.99/camera/mo", large and on its own line, then "Billed by Ring". One place in the code holds these words: `src/ui/plan.ts`.
3. **Coming back must show a change.** **Check my plan** asks Ring and always answers: active, none yet, or no answer. After the first answer the button says **Check again**.
4. **"Ring did not answer" is not "no plan".** Never tell a paying customer that they have not paid. Every page says "Plan not confirmed" until Ring answers, and the way to pay stays closed under "If you have no plan yet".
5. **Tick only what is true now.** A setup step goes back to undone when Google Drive signs out.
6. **A dead end gets a way on.** Signed out and expired-link pages both offer sign-in.
7. **An email says what happened and what to do.** No button when only the Ring app can fix it. The first-clip email comes once and sells nothing: camera data is not for marketing. The email about an added camera outside the plan comes once per camera, says only that it is not being saved, and leaves the price to the page.

8. **Say what they get beside the price,** in one sentence that is true today, before any step.
9. **A button names what the next page gives.** "How to start" opens the steps. It never looks like the payment itself.
10. **Ring does not tell us why a plan ended.** Say "If a payment failed", never "Your payment failed".
11. **Someone who left sees what they still own first,** then one way back. No pressure and no countdown.
12. **Can we save it? Then the price.** When every camera is encrypted, say so first and show no price. A plan would save nothing yet.
13. **One panel for one job.** Two Ring accounts without a plan share one panel that names the cameras of each. Never the same panel twice.
14. **One wide gold button on a phone.** It fills the card. Any other button beside it is quiet, and Google Drive before a plan is one row.
15. **Before the first clip, the picture is the page.** Clips shows a tall night sky with the next step under it. It shrinks to a normal card when there is something to list.

Before and after pictures: [The paid path](design-boards/paid-path/README.md) and [Pay and get started](design-boards/start-and-pay/README.md).

## 8. Checklists

**Every store picture**

- [ ] Reads at 171 px wide
- [ ] Two to five short words in the headline, and one promise. It names the thing
- [ ] The pine is there and the color is rich
- [ ] No caveats and no helper sentences
- [ ] One real capture, taken from the current app code, and it looks the same in the app (the price frame needs none)
- [ ] No banned claim, real person, house number or number plate
- [ ] 1024 × 1024, under 2 MB

**Every app screen**

- [ ] Squint: one thing stands out, and it is the right thing
- [ ] One more line deleted
- [ ] Someone who just paid can tell if it is working, and what to do next
- [ ] Cover the logo. Could it be another app? If so, start again
- [ ] Ember means only not saved, always with a symbol or word beside it
- [ ] Works with an offline camera, an empty list and a very long camera name
- [ ] Text contrast at least 4.5 to 1, touch targets at least 44 px, works by keyboard
- [ ] Looked at as a real picture, on phone and desktop

**Every animation**

- [ ] It follows something that really happened
- [ ] The button still works while it plays
- [ ] It helps someone see what happened. It is not a prize
- [ ] The still, reduced-motion version is just as clear
- [ ] Smooth on an ordinary phone

## 9. Keep learning

When a design choice is about to be made or a result comes in, add one line below: what we saw, where, and which rule it changes. Change one thing at a time. With small traffic, small differences mean nothing.

**First things to learn from real traffic:** whether the pine or the clip should lead frame 1, whether the price belongs earlier, how long a first saved clip takes, and how often people come back to look at clips.

| Date | What we learned | Source | What changed |
|---|---|---|---|
| 2026-12-25 | Ring shows listing pictures about 171 px wide | Measured on ring.com | Big headlines only |
| 2026-12-25 | Payment comes before our first screen | Ring billing flow | The listing does the selling |
| 2026-12-25 | Black and white felt sterile, and caveats on pictures killed the desire to buy | Founder review of v2 | Pine brand, evergreen and gold, limits moved into the listing text |
| 2026-12-25 | At 160 px, whole app screens turned into gray lines, and "Saves itself." did not say what is saved | Our five listing frames at real store size, before and after | Headline and picture rules in section 2 |
| 2026-12-25 | Winning apps share one hero object, one huge number and one color world | Nine apps studied | Sections 1, 2 and 4 rewritten |
| 2026-12-25 | A growing tree and earned badges felt like a gimmick. The golden trunk looked out of place and matched the moon | Founder review of Pine v3 | No gamification, no growing tree, no earned badges. White moon, dark trunk, one intentional glow. Rules 1, 2 and 4 and sections 1, 4, 5 and 7 rewritten |
| 2026-12-25 | With Ring signed out, the Clips page still said "Copying new clip". Before Drive was connected, it said "0 clips kept" and gave no next step | Captures of 16 states on phone and desktop | First-week rules in section 7, and a new line in the screen checklist |
| 2026-12-25 | Without a plan, pages sent new customers to Ring My Apps, where there is nothing to start, and going back to the page looked the same after paying | Captures of the path from landing to a paid camera | The paid-camera rules in section 7 |
| 2026-12-25 | Live SVG blur filters dropped hero frame rate to 52 fps, and companion pairing uses an 8-character `XXXX-XXXX` device code approved in the signed-in web app | Local Chrome measurement & `src/routes/companion.ts` | Pre-rendered 3-layer WebP hero for 60 fps compositor motion; added zero-gamification tactile rules for timeline scrubbing, export completion, and first-session activation |
| 2026-12-25 | On a phone, the open search form pushed the results below the first screen, and each clip was one long sentence | Captures of `/clips` in 8 states | The Clips page rules in section 7 |
| 2026-12-25 | Ring Appstore catalog reached 110 apps: a `$1.99` Drive-only backup rival (`Save To Google Drive`) sits alongside `Vault` (`$1.99`) and `Footage Forever` (`$2.99`, 7.22% link rate), while uptime alerts (`Cam Uptime Alerts`, 7,392 clicks) remain the top click driver | Live check of `pubstoop.com/index.md` | Keep `$2.99/camera/mo` locked; describe our own incident ZIP + PDF clear record, offline-gap tracking and alerts, and searchable clip library. Rival features were not compared: never say in public copy that a rival lacks them |
| 2026-12-25 | Sub-44 px buttons/links and `< 16 px` mobile inputs hurt thumb accuracy and triggered iOS zoom; raising incident timeline rows to 48 px also increased the frame 4 capture height | Chrome audit of 31 screens (851 controls) and frame 4 re-capture at `0ebf219` | Enforce 44 px minimum touch targets and 16 px form text across all live screens; always re-verify listing cutouts by eye after UI geometry changes |
| 2026-12-25 | Without a plan, "Check my plan" was the first gold button, before anyone had been told where to start or what they get. The screens promised that new clips save, but not that the clips stay theirs | Captures of 20 screens on the paid path at 320, 390 and 1280 px | Rules 8 to 11 of the paid path in section 7 |
| 2026-12-25 | After "Ring did not answer", the next page still said "No active plan". With every camera encrypted, three pages asked for payment before saying that nothing could be saved | Codex review of the paid path, then captures of 10 more screens | Rules 4, 12 and 13 of the paid path, and two rows in the first-week table |
| 2026-12-25 | Stacked warning/upsell boxes, repeated per-row "Saved on Google Drive" / "Open in Google Drive" copy, onboarding storage math, and raw timezone dropdowns made primary screens cluttered and hard to scan | Founder review of live screens + mobile design research (`RESEARCH.md`) | Clean UI & Copy Declutter Overhaul: Halving Rule, 0.5-second squint test, visual-first 2-line clip cards with `⋯` overflow, single slim status bar max, 1–2 word camera chips, silent browser timezone auto-detection on onboarding with manual override in Settings |
| 2026-12-25 | The closest paid rivals (Footage Forever, Vault, Save To Google Drive, VideoArchiver) all offer a 7-day trial. Most show whole laptop or desktop screens that turn gray at store size. The two apps with the highest link rates we looked at show one thing, large: Video Wall (37.24%) fills the picture with footage, Cam Uptime Alerts (16.83%) enlarges one card. They sell other things, so this is a hint, not proof | Listing pictures in Ring's public catalog, and [Pubstoop](https://pubstoop.com/index.md) figures as of Dec 1, 2026 | **Borrowed:** a two-line headline with the payoff in color, one enlarged real card per frame, footage as the hero of the clip frame. **Left out:** device mockups, provider logos, captions. Rules 6, 8 and 9 in section 2. See [Board 006](design-boards/006-conversion-and-certification-pack.md#rival-pictures-looked-at-again) |
| 2026-12-26 | On problem days, every waiting clip repeated the reason already at the top. An incident explained five colors when one was on screen, and PC setup asked for a time zone we already had | Captures of 25 signed-in states | Say a reason once, at the top, and keep rows to one word. Show a legend only for what is on screen. Never ask for something already saved. Rare actions share one card. See [the pictures](design-boards/signed-in-cleanup/README.md) |
| 2026-12-26 | Someone who paid in Ring before linking was told to start a plan when Ring's list was late. Paid, encrypted cameras counted as "0 of 2 in plan" | Nine walks from Ring to the first clip, on phone and desktop | Never ask for money while a payment notice is open. Count what is paid, not what can be saved |
| 2026-12-26 | The offer of another camera gave no reason and no way to do it, and came before the first clip. The clips those cameras missed were counted but shown nowhere | Captures of 9 states with 1, 3 and 4 of 4 cameras in the plan | Offer another camera only after the first saved clip. Give a true, counted reason, or none. The page it leads to says how. See [the pictures](design-boards/more-cameras/README.md) |
| 2026-12-27 | Before a customer had picked a place for clips, pages already spoke of Google Drive and offered to keep clips "Forever" | Captures of every state between paying and the first clip, with Everkeep cloud as a third place | Ask first. Name a place, and how long it keeps clips, only after the customer picked it. Equal choices get equal rows, and each says what it takes. See [the pictures](design-boards/where-clips-live/README.md) |
