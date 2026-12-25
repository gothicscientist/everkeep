# Design Playbook

How we make Everkeep sell in three seconds, look like a product somebody cared about, and keep people paying. Every screen and listing image is checked against this page before it ships.

**Last updated:** 2026-12-25. **Owner:** Product & Design Lead. **See it applied:** [Design Board 002](design-boards/002-visual-design-board-v2.md).

**The one thing to remember:** on Ring, people pay on Ring's page *before* they ever open Everkeep. **Our listing is our paywall.** App Store advice about paywall screens therefore applies to our listing images and text, not to a screen inside the app.

**How far to trust each source**

| Mark | Meaning |
|---|---|
| **A** | Platform owner's own guidance, or something we measured ourselves |
| **B** | Large vendor data set. Self-reported, mostly iPhone apps with trials, and the vendor sells paywall tools |
| **C** | One practitioner's experience on X. Useful taste, not proof |

Nothing here has been tested on Ring's store or on a day-one paywall there. Treat every number as a reason to try something, not a forecast.

## 1. Listing images: sell it in three seconds

**What we measured (A).** Ring shows listing images about **171 px wide**, one sixth of the 1024 px file. Anything small in the file is unreadable until someone clicks it.

**Rules**

1. **One image, one promise.** Each later image adds one benefit. ([Apple](https://developer.apple.com/app-store/product-page/), A; [Paul Solt](https://x.com/PaulSolt/article/2045580498232373433), C)
2. **The first image must work alone.** On Apple's store the first one to three images appear in search and must carry the essence of the app. (Apple, A)
3. **Headline of about six words, at least 96 px tall in the 1024 px file.** That is about 16 px on Ring's page. (Measured, A)
4. **Show the real product, enlarged.** Crop to the part that proves the headline. Do not shrink a whole dashboard into a laptop picture. Ring also requires images to represent the app accurately. (Ring and Apple, A)
5. **Say the result, not the feature.** "Your copies don't expire", not "Unlimited retention engine". ([Jorge Castillo](https://x.com/JorgeCastilloPr/status/1959518319393796405), C)
6. **Tell a story in order.** Promise, how it happens, why it lasts, the bonus, the price. (Paul Solt and Jorge Castillo, C)
7. **End on price and limits.** Nobody should be surprised at checkout.

**Our five frames**

| # | Headline | The doubt it answers |
|---|---|---|
| 1 | Own your Ring footage. | What is this? |
| 2 | New clips save themselves. | How much work is it? |
| 3 | Your copies don't expire. | Why pay, if Ring already stores clips? |
| 4 | The whole incident in one download. | What do I do when something happens? |
| 5 | $2.99 per camera, per month. | What does it cost, and what's the catch? |

**How to stand out on Ring.** [Footage Forever](https://ring.com/appstore/footage-forever) uses pale grey, two-colour headlines and a laptop with tiny screens. [Vault](https://ring.com/appstore/home-field-vault) uses dark navy, orange accents and logo grids. Neither leads with a large camera picture. We lead with the footage itself.

## 2. Charging from day one

- **A hard paywall is a reasonable bet.** Across RevenueCat's apps, hard paywalls converted 10.7% by day 35 against 2.1% for freemium, with almost equal one-year retention (27% and 28%). ([RevenueCat 2026](https://www.revenuecat.com/blog/growth/subscription-app-trends-benchmarks-2026), B.) Many of those apps offer a trial and we do not, so **do not use 10.7% as our forecast**.
- **It suits a painful, specific problem.** RevenueCat advises small, self-funded teams solving an acute problem to stay hard. It also reports one app losing more than half its conversion after going freemium, and another gaining 75% lifetime value. ([Source](https://www.revenuecat.com/blog/growth/hard-paywall-vs-freemium), B)
- **Simple wins.** Superwall reports that one visual, one headline and one button beat a detailed comparison by 111%, and tidier pricing added 10%. ([Superwall](https://superwall.com/blog/the-paywall-tactics-behind-usd100k-month-apps), B)
- **Say "cancel any time" right beside the price.** (Superwall, B)
- **Counter-evidence we keep in view:** one developer found 84% of buyers paid only *after* skipping the first paywall. ([Sina Sinry](https://x.com/SinaSinry/status/2047931508950724696), C.) Ring gives us no second chance inside the app, so the listing, video and website must answer every doubt first.

**We never use** fake countdowns, hidden close buttons, invented discounts, pre-ticked extras, surprise "wait, don't go" offers, or review requests in the middle of setup. Some of the sources above recommend a few of these. They create refunds, and refunded revenue does not count for us.

## 3. Clean design, not AI slop

**Principles**

- **Not everything deserves equal weight.** Linear dimmed its sidebar, used fewer and smaller icons, and removed separators. "Structure should be felt, not seen." ([Linear](https://linear.app/now/behind-the-latest-design-refresh))
- **Hide the rare things.** Things keeps extra fields tucked away until you need them. ([Things](https://culturedcode.com/things/features/))
- **Put what matters at the top left, align it, and group with space.** ([Apple Layout](https://developer.apple.com/design/human-interface-guidelines/layout), A)
- **Few typefaces, no thin weights, readable sizes.** ([Apple Typography](https://developer.apple.com/design/human-interface-guidelines/typography), A)
- **Delete words first, then boxes.** ([Hewar](https://x.com/hewarsaber/article/2133864530132214094), C; [Elia](https://x.com/eliakuratli/status/2124850779639181567), C)

**Our house rules**

| Thing | Rule |
|---|---|
| Type | Hanken Grotesk only. Regular and semibold. App sizes 13, 15, 20, 28 (17 for phone body text) |
| Colour | Black, white and warm grey. **Green means saved or working. Amber means not saved.** Neither is ever decoration |
| Buttons | One solid black button per screen |
| Space | Multiples of 4. Group with space first, a thin line second, a box last |
| Boxes | Only for something you can choose or open |
| Pictures | Camera footage is the only imagery |
| Words | Sentence case. Short. Name the camera, the time and the folder |
| Motion | Under 0.3 seconds, and only to show what changed |

**Banned:** purple or neon gradients, glow, glass blur, grids of feature cards, an icon beside every label, emoji in the interface, tiny capital labels above headings, badges on everything, fake charts, stock people, "seamless", "powerful", "effortless", "AI-powered".

**Use messy, honest sample data.** Include a camera that is offline, a clip still copying and a gap. Perfect data looks fake and hides design problems.

## 4. Trust, and keeping people

**Why people leave.** RevenueCat lists not using it enough (37%), cost (35%), a better alternative (10%) and technical trouble (7%). ([Source](https://www.revenuecat.com/blog/growth/subscription-app-churn-reasons-how-to-fix), B.) A backup app is quiet by nature, so **"not using it enough" is our biggest danger**. We have to show the work it does.

1. **Get to the first saved clip fast.** Many early cancellations come in the first 24 to 48 hours. Guide everyone to one clear win. ([RevenueCat](https://www.revenuecat.com/blog/growth/premium-win-lifecycle-messaging), B)
2. **Keep setup short.** Simple tools need little onboarding. Teach by doing and postpone everything optional. ([Apple Onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding), A; [Jake Castillo](https://x.com/jakecastilloooo/article/2080670471394091502), C)
3. **Answer "is it working?" first.** The top of the main screen says so in one sentence, with the time of the last clip.
4. **Never hide a gap.** Say what was missed, why, and where to fix it in the Ring app.
5. **Prove ownership.** Show the real file name and folder. Always offer the plain MP4.
6. **Be neutral about encryption.** Say a TAKE or end-to-end encrypted camera can't be saved. Offer to drop it from the plan so nobody pays for nothing. Never push anyone to turn encryption off.
7. **Make leaving easy.** Show plan, price, renewal date and the way to Ring My Apps. Say that saved files stay. A clean exit is better than a chargeback.
8. **Send a monthly summary** of clips saved, gaps found and storage left. *(Idea, not designed yet.)*

## 5. Checklists

**Every listing image**

- [ ] The headline reads at 171 px wide
- [ ] One promise, and the picture proves it
- [ ] The screen exists in the app and looks the same
- [ ] No banned claim: "24/7", "guaranteed", "never lose a clip", "tamper-proof", "court-ready"
- [ ] No real person, house number, number plate or private footage
- [ ] 1024 × 1024, under 2 MB

**Every app screen**

- [ ] Squint: one thing stands out, and it is the right thing
- [ ] One solid button
- [ ] Remove one more element. Does anything break? If not, leave it out
- [ ] Green means only saved or working, amber means only not saved, always with words beside them
- [ ] Works with an offline camera, an empty list and a very long camera name
- [ ] Text contrast at least 4.5 to 1, touch targets at least 44 px, works by keyboard
- [ ] Looked at as a real screenshot, on phone and desktop

**Every payment moment**

- [ ] Price per camera, billing by Ring, no trial, and how to cancel are all visible
- [ ] Limits appear before payment
- [ ] A customer would not feel tricked if a friend explained it to them

## 6. Keep learning

When a design choice is about to be made or a result comes in, add one line below: what we saw, where, and which rule it changes. A rule with no evidence after real customers arrive is up for removal.

**First things to learn from real traffic:** which first image earns more clicks to subscribe, whether the price belongs earlier, and how long people take to reach a first saved clip. Change one thing at a time. With small traffic, small differences mean nothing.

| Date | What we learned | Source | What changed |
|---|---|---|---|
| 2026-12-25 | Ring shows listing images about 171 px wide | Measured on ring.com | Headlines at least 96 px |
| 2026-12-25 | Payment comes before our first screen | Ring billing flow | Limits and price moved into the listing |

**Also read:** [Linear's 2024 redesign](https://linear.app/now/how-we-redesigned-the-linear-ui), [César Álvarez on 200 onboardings](https://x.com/cesaralvarezll/article/2058845832816816566), [Paul Solt on screenshots](https://x.com/PaulSolt/status/2037875777392271444), and part of [Zach Shakked's 50 tips](https://threadreaderapp.com/thread/1499403409731973140.html) (2022).
