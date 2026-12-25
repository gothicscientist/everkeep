# Design Playbook

How we make Everkeep sell in three seconds, feel wonderful to use, and keep people paying. Every screen and store picture is checked against this page before it ships.

**Last updated:** 2026-12-25. **Owner:** Product & Design Lead. **See it applied:** [Design Board 002, the Pine](design-boards/002-visual-design-board-pine-v3.md).

**Four rules above all others**

1. **The pine is the brand.** Lit door, layered boughs, golden sun. It appears wherever Everkeep introduces itself, and its height means something.
2. **Color with depth.** Deep evergreen, lamplight gold, cedar and ivory. Never plain black and white. Never purple or neon.
3. **Cut the words.** If the picture says it, delete the sentence. No walls of limits on store pictures or in normal use.
4. **Reward real progress.** Every saved clip feels good. Milestones feel great. Nothing is faked to get there.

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
| **Forest** | A tree grows as you succeed. Headlines of three or four words, with one glowing, growing object. (Seen, A; [App Store](https://apps.apple.com/us/app/forest-focus-for-productivity/id866450515); [Trophy](https://trophy.so/blog/forest-gamification-case-study), B) | The growing pine. **Not** the dying tree: we never punish a customer for a camera going offline |
| **Duolingo** | Milestones get a special animation on chosen days only, so they stay special ([design post](https://blog.duolingo.com/streak-milestone-design-animation/), A). Animating the moment a streak grows lifted new learners' seven-day return by 1.7% ([habit post](https://blog.duolingo.com/how-duolingo-streak-builds-habit/), A) | Small joy on every save, the big show only on chosen days |
| **Opal** | A milestone you crack open like a gem ([RevenueCat](https://www.revenuecat.com/blog/growth/kenneth-schlenker-sub-club-podcast-2026), B). A number that counts up lands harder than one that sits still ([Botsi](https://www.botsi.com/resources/flows/apps/opal), B) | Cedar badges that stamp down with weight. A counter that rolls |
| **Copilot Money** | Color carries meaning, and charts answer to touch ([Apple](https://developer.apple.com/articles/copilot-money/), A) | Green is saved, gold is light, ember is missed. The timeline is the chart |
| **Gentler Streak** | A warm companion, and progress measured only against yourself ([Apple](https://developer.apple.com/news/?id=3m0ht22s), A) | "245 days kept", never a score or a comparison with other homes |
| **Things 3** | A task lifts into a card while the list steps back. Objects feel picked up ([MacStories](https://www.macstories.net/reviews/things-3-beauty-and-delight-in-a-task-manager/), B) | Cards lift under your finger. Clips hop into the folder you download |
| **Cash App** | One owned green, objects with real weight, motion written into the brand rules ([BUCK](https://buck.co/work/cash-app-visual-identity), B; [Creative Bloq](https://www.creativebloq.com/design/branding/cash-apps-new-brand-guidelines-make-style-guides-fun), B) | Chunky buttons with a real edge, and motion kept in one file everyone copies |
| **Apple Photos** | Your own pictures fill the screen, and the controls stay out of the way (our own reading, C) | Clips are large. Captions are a name and a time |

**The pattern behind all of them:** one hero object, one huge number, one owned color world, and a small physical response to every touch.

## 2. Store pictures: sell it in three seconds

**What we measured (A).** Ring shows listing pictures about **171 px wide** and the icon about **54 px**. Anything small is unreadable.

1. **The icon comes first.** It is the largest thing on a Ring store card. Judge it at 54 px, on light and on dark.
2. **One picture, one promise.** ([Apple](https://developer.apple.com/app-store/product-page/), A; [Paul Solt](https://x.com/PaulSolt/article/2045580498232373433), C)
3. **Headline of two to four words, at least 130 px tall in the 1024 px file.** It should read before the eye reaches the picture.
4. **Sell the result.** "Outlives 180 days", not "Unlimited retention". ([Jorge Castillo](https://x.com/JorgeCastilloPr/status/1959518319393796405), C)
5. **No caveats, footnotes or helper sentences on a picture.** Limits belong in the listing text beside it.
6. **Show only what the app really does.** Ring requires accurate pictures. If the pine is in the picture, the pine is in the app.
7. **Pine in every frame, a different light in each.** Forest, morning, dusk, gold, night. The row should look like one place.

## 3. Words

- **Screen title:** up to four words. **Button:** up to three. **Helper line:** only if someone would otherwise get stuck, up to ten words.
- Read the screen, delete a line, and read it again. If nothing is lost, it stays deleted.
- Numbers beat adjectives. "11,418 clips kept" beats "Your footage is safe".
- **Where the must-say facts go**

| Fact | Place |
|---|---|
| Encryption (TAKE and end-to-end) | Listing text. In the app, only when an encrypted camera is found |
| Starts with new clips, saved without sound | Listing text |
| Price, no free trial, cancel in Ring My Apps | Listing text. Price and "Cancel any time" on frame 5. Settings, Plan |
| A clip that was not saved | On that clip, in ember |

We move these facts. We never drop them: a surprised customer is a refund, and refunded revenue does not count for us.

**Banned claims:** "24/7", "guaranteed", "never lose a clip", "tamper-proof", "court-ready", "forever". **Banned filler:** "seamless", "powerful", "effortless", "AI-powered".

## 4. Look and feel

| Thing | Rule |
|---|---|
| **Pine** | Use the drawing in [`pine.mjs`](design-boards/pine-v3/pine.mjs). Lit left, shaded right, glowing door. Do not redraw, tilt or recolor it |
| **Color** | Evergreen for saved and main buttons. Gold for light, rewards and the biggest action on a page. Ember only for not saved. Ivory pages, never pure white or black |
| **Type** | Bricolage Grotesque, heavy, for headlines and numbers. Hanken Grotesk for the rest |
| **Numbers** | One hero number per screen, at least three times the size of the text beside it |
| **Depth** | Buttons have a real edge. Cards lift softly. Badges have thickness. Light comes from the top left |
| **Buttons** | One main button per screen |
| **Pictures** | Real camera scenes and our own landscape. No stock people, no generic icons as decoration |
| **Space** | Multiples of 4. Group with space first, then a card |

**Banned:** purple or neon gradients, glass blur, grids of identical feature cards, an icon beside every label, emoji in the interface, tiny capital labels above headings, and pictures that could belong to any other app.

**Use honest sample data.** Include a camera that is offline and a clip still copying. Perfect data looks fake.

## 5. Motion

The code to copy is [`motion.css`](design-boards/pine-v3/motion.css). See it in [`motion-preview.html`](design-boards/pine-v3/motion-preview.html).

| Size of moment | Feels like | Length | How often |
|---|---|---|---|
| **Touch** | A button sinks, a card lifts | Under 0.3 s | Every time |
| **Small win** | A clip lands, the pine hops, the number rolls | About 2 s, never blocking | Each save while you watch |
| **Big win** | Sunrise, a new badge, sparks | 3 to 4 s | First clip, first case, and days 7, 30, 90, 180 and 365 |

- **Cause, then effect.** The clip lands first. Then a spark carries it to the pine. Then the pine grows. People should feel that *their* clip did it.
- **Fast in, soft landing.** Touch answers in under 0.3 s with only a little bounce. ([Emil Kowalski](https://emilkowal.ski/ui/7-practical-animation-tips), C)
- **Move the button's face, not its shadow.** It stays smooth. ([Josh Comeau](https://www.joshwcomeau.com/animation/3d-button/), C)
- **Rare means special.** If sparks appear every time, they stop working.
- **Never block, never nag.** Only the door light may glow on quietly. Respect the device's "reduce motion" setting.

**We never use** guilt, dying trees, streaks that can be lost, fake countdowns, invented discounts, pre-ticked extras or random prizes. Delight brings people back. Tricks bring refunds.

## 6. Charging from day one

- **A hard paywall is a reasonable bet.** Across RevenueCat's apps, hard paywalls converted 10.7% by day 35 against 2.1% for freemium, with almost equal one-year retention. ([RevenueCat 2026](https://www.revenuecat.com/blog/growth/subscription-app-trends-benchmarks-2026), B.) Many of those apps offer a trial and we do not, so **do not use 10.7% as our forecast**.
- **Simple wins.** Superwall reports that one visual, one headline and one button beat a detailed comparison by 111%. ([Superwall](https://superwall.com/blog/the-paywall-tactics-behind-usd100k-month-apps), B)
- **"Cancel any time" sits right beside the price.** (Superwall, B)
- **Counter-evidence:** Opal's founder reports that paid conversion fell from 20% to 9% after going freemium, while the audience grew. ([RevenueCat](https://www.revenuecat.com/blog/growth/kenneth-schlenker-sub-club-podcast-2026), B.) Another developer found 84% of buyers paid only after skipping the first paywall. ([Sina Sinry](https://x.com/SinaSinry/status/2047931508950724696), C)

## 7. Keeping people

**Why people leave.** RevenueCat lists not using it enough (37%), cost (35%), a better alternative (10%) and technical trouble (7%). ([Source](https://www.revenuecat.com/blog/growth/subscription-app-churn-reasons-how-to-fix), B.) A backup app works quietly, so **being forgotten is our biggest danger**. The growing pine is our answer: it makes months of quiet work visible, and something you would miss.

1. **Reach the first saved clip fast,** then celebrate it. ([RevenueCat](https://www.revenuecat.com/blog/growth/premium-win-lifecycle-messaging), B)
2. **Three setup steps.** Teach by doing. ([Apple](https://developer.apple.com/design/human-interface-guidelines/onboarding), A)
3. **Answer "is it working?" at a glance.** Count, pine, and a tick beside each place.
4. **Never hide a gap.** Show it once, clearly, on the clip.
5. **Stay neutral about encryption.** Offer both choices. Never push anyone to turn it off.
6. **Make leaving easy.** Say "Paid through" and the date, link to Ring My Apps, and keep their files theirs.
7. **Send good news.** A milestone or monthly note with the pine and one number. *(Idea, not designed yet.)*

## 8. Checklists

**Every store picture**

- [ ] Reads at 171 px wide
- [ ] Two to four words in the headline, and one promise
- [ ] The pine is there and the color is rich
- [ ] No caveats and no helper sentences
- [ ] The screen exists in the app and looks the same
- [ ] No banned claim, real person, house number or number plate
- [ ] 1024 × 1024, under 2 MB

**Every app screen**

- [ ] Squint: one thing stands out, and it is the right thing
- [ ] One more line deleted
- [ ] Cover the logo. Could it be another app? If so, start again
- [ ] Ember means only not saved, always with a symbol or word beside it
- [ ] Works with an offline camera, an empty list and a very long camera name
- [ ] Text contrast at least 4.5 to 1, touch targets at least 44 px, works by keyboard
- [ ] Looked at as a real picture, on phone and desktop

**Every animation**

- [ ] It follows something that really happened
- [ ] The button still works while it plays
- [ ] It is as rare as it is big
- [ ] The still, reduced-motion version is just as clear
- [ ] Smooth on an ordinary phone

## 9. Keep learning

When a design choice is about to be made or a result comes in, add one line below: what we saw, where, and which rule it changes. Change one thing at a time. With small traffic, small differences mean nothing.

**First things to learn from real traffic:** whether the pine or the clip should lead frame 1, whether the price belongs earlier, how long a first saved clip takes, and whether people open their pine again.

| Date | What we learned | Source | What changed |
|---|---|---|---|
| 2026-12-25 | Ring shows listing pictures about 171 px wide | Measured on ring.com | Big headlines only |
| 2026-12-25 | Payment comes before our first screen | Ring billing flow | The listing does the selling |
| 2026-12-25 | Black and white felt sterile, and caveats on pictures killed the desire to buy | Founder review of v2 | Pine brand, evergreen and gold, limits moved into the listing text |
| 2026-12-25 | Winning apps share one hero object, one huge number and one color world | Nine apps studied | Sections 1, 2 and 4 rewritten |
| 2026-12-25 | Rare milestones stay special | Duolingo | Big animations only on chosen days |
