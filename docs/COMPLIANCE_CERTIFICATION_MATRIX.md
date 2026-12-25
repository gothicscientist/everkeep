# Compliance & Certification Matrix

**Checked:** December 25, 2026. **Use:** advisory. Risks and options for the team, not a veto. No internal build dates: ship as soon as ready. The dates below are Ring's, or worked backward from Ring's.

## 0. Read this first

| Priority | Risk | Option |
|---|---|---|
| 🔴 | **"Friends pay, we give it back"** is a named ban in the Official Rules. It can disqualify the whole entry. | Friends who want the product pay with their own money, or try it free as testers who do not count (section 3). |
| 🔴 | **The entry is a team**, while the Charter says "Founder (solo)". | Confirm who the Team Leader is, that Finalist status is confirmed, that only one entry names each member, and which entry email the developer account uses. |
| 🟠 | **Billing setup** has no published processing time, and a paid app cannot be approved without it. | Start now. Do not submit the price plan until price and trial are final. |
| 🟠 | **100 accounts and $500 are both required.** 100 one-camera accounts at $2.99 is only $299. | Sell to multi-camera owners (average above 1.67 cameras at $2.99). |
| 🟠 | **Looking like another backup app** risks rejection (Content Policy 3.1, 3.3, and the Rules' originality clause). | Make the incident file the headline (section 2). |

## 1. Certification checklist

In order. Steps 1 to 3 can run alongside the build.

- [ ] **1. Developer account** uses the same email as the Challenge entry, or judging may not track the app. Add teammates to it; do not open a second one.
- [ ] **2. Team paperwork.** Every member eligible (US resident, 18+, work-authorized, enrolled in a degree program at entry). Finalist status confirmed.
- [ ] **3. Billing:** US legal entity or individual, US bank account, tax interview, Stripe Connect, one monthly per-device USD price. No "Ring" or "Amazon" in plan names. The billing option cannot change once certification starts, and the plan cannot be edited after submit.
- [ ] **4. Production URLs** live and saved: account linking, token exchange, webhook, homepage.
- [ ] **5. Account-linking validation** (portal: Test > Validate account linking) passes against production. Re-run after any URL change. It does **not** test webhooks or token refresh, so test those separately.
- [ ] **6. Privacy:** policy published, in-app account and data deletion covering backups, deletion requests logged, consent screens, Privacy & Legal questionnaire (5 tabs).
- [ ] **7. Reviewer notes**, three fields of 20 to 4,000 characters: create an account, link it, test end to end **with and without** a subscription. Show the incident file first.
- [ ] **8. Identity verification.**
- [ ] **9. Preflight gate:** run `ring_appstore_check.md` ([Ring's copy](https://developer.amazon.com/docs/ring/certify.html#preflight-checklist), version 2.16.2 when checked). Fix all blockers and critical issues.
- [ ] **10. Submit for certification.** Common delays: broken production links, missing nonce or webhook signature checks, webhooks slower than 5 seconds, incomplete privacy disclosures, no deletion controls, reviewer cannot test, features differ from the description.
- [ ] **11. Beta rollout** (after approval and billing, maximum 10 users): make a real purchase, check subscription events, cancel, and lapsed access. Beta users count only if they install the live app after launch.
- [ ] **12. Full publish on March 1.** US only. Keep it available through May 1.

**Preflight blockers (15):** AUTH-01, 04, 05, 06, 09, 10; TOK-01, 04; STR-01; WH-01, 03; POL-09, 10, 11, 21. Any blocker, or a score under 70, means "not ready". It is a self-check, not Ring's approval.

## 2. Content Policy 3.1 / 3.3 differentiation

**Pivot approval (Ring support case 24266473801, December 10).** The request described a video documentation and incident management app **with automated backups as a supporting feature**. Ring said that direction is fine to build, that it must still pass certification and all program rules, and that they "can't approve a specific design in advance". So: the direction is approved, the design is not.

**The tests.** 3.1: no copies, no minor changes to another app's name or UI. 3.3: no multiple versions of one app; saturated categories need a unique, high-quality experience. Official Rules: an entry must not "substantially duplicate" an app on the Appstore, judged at Ring's discretion.

Competitor features below come from the Design Board's December 25 listing check ([PR #3](https://github.com/gothicscientist/everkeep/pull/3)). Not re-verified here. "Not advertised" does not prove absence.

| Capability | Everkeep (planned) | Footage Forever | Vault | VideoArchiver |
|---|---|---|---|---|
| Automatic clip backup | ✓ | ✓ | ✓ | ✓ |
| Report or export for a time window | ✓ | ✓ | ✓ | — |
| Ongoing incident file (days, notes, claim numbers, status) | ✓ | — | — | — |
| Add outside evidence | ✓ | — | — | — |
| Packet states what is missing | ✓ | — | — | — |

**Ready when all are true**
- The first screenshot, listing title and reviewer notes show an incident file, not a backup.
- The three incident rows above work in the certified build.
- Name, icon and screens do not resemble the three apps.
- A PDF export or file fingerprint is never presented as the difference on its own. Vault already has a report.
- No "first", "only" or "best", and no "court-ready", "tamper-proof", "never lose" or "100% uptime".

## 3. MRR and Friends-and-Family risk

### What counts (Official Rules)

- Active paid monthly subscriptions at May 1, normalized monthly, **capped at $25 per account** (8 cameras at $2.99; a 9th adds nothing counted).
- Minimum **100 unique verifiable accounts and $500**, or no Grand Prize is awarded.
- Each customer's Ring account is at least **2 months old** before purchase.
- **Excluded:** trials, one-time charges, the entrants' own accounts, immediate family and household, and anything refunded, charged back or cancelled by **May 15**.
- Ring can audit, and decides disqualification at its sole discretion.

Rule text: "Entrants agree not to artificially inflate revenue and/or user counts, including through, but not limited to, the use of bots, fake Appstore accounts, payments or other incentives to Appstore users to install the app, **reimbursements to Appstore users for payment**, loss-leader giveaways or pricing stunts timed to the measurement date, or any other artificial or deceptive method".

### The "they pay, but it is free to them" idea

**Do not do this.** It is a reimbursement, however it is paid back: cash, Venmo, gift card, credit, favor, forgiven debt, or a promise to settle later. The likely downside is disqualification from the $250,000 prize, and Ring can also withhold proceeds for deceptive activity. A few friends at a few dollars each are not worth that.

| Approach | Verdict |
|---|---|
| Friends who want it pay with their own money and keep or cancel freely | ✅ Allowed, if not family or household and their Ring account qualifies |
| Friends try it free as staging testers (maximum 10) | ✅ Allowed. They do not count |
| Beta rollout with friends before March 1 (Ring's FAQ suggests it) | ✅ Allowed. Real charges, no refunds from us, counts only after a live install |
| Asking happy users to tell others, with nothing in return | ✅ Allowed |
| Paying creators for content, disclosed as sponsored | ✅ Likely fine. Never pay or reimburse their subscription |
| Testimonials from friends | ✅ Only if real, with the relationship disclosed |
| Referral rewards, account credits, gift cards, giveaways | 🟠 Falls under "incentives". Do not offer without Ring's written yes |
| Friends subscribing just to help, planning to cancel after May 15 | 🔴 Artificial revenue |
| Reimbursing, or paying for someone else's subscription | 🔴 Named ban |
| Fake accounts, bots, paid installs, price stunts near May 1 | 🔴 Named ban |

**Keep an audit folder:** marketing spend, creator agreements, Ring approvals and weekly Ring reports.

## 4. Backward schedule from May 1, 2027

| Date | What must be true |
|---|---|
| ~Jun 3 | Demo Day. At least one member attends, or the prize is forfeited |
| ~May 17 | Winners selected. Forms due back within 3 business days; background checks |
| **Sat May 15** | Refund and cancellation window closes. Keep service quality and support up until here |
| **Sat May 1, 11:59 PM ET** | MRR snapshot. App must have stayed available since March 1 |
| **Wed Mar 17** | **45-day cutoff:** a price or material feature change notified later cannot take effect before May 1. Better: no changes at all |
| **Mon Mar 1** | Certified, billing complete, live in the Ring Appstore |
| **Mon Feb 15** | Latest recommended certification submission (holiday; aim before it). Review is 1 to 2 weeks in Challenge guidance, so a late failure has no slack |
| **Wed Feb 10** | Latest to send launch video or press release to Ring PR (12 business days before March 1) |
| Jan 8 and Jan 13 | Ring office hours, useful for the open questions below |
| **Now** | Billing setup, developer account, team confirmation. Build, validate, preflight, submit as early as possible |

**Price and features lock at certification submission.** Material changes (features added or removed, data use, terms, third-party services) need re-certification and 45 days' notice. Bug fixes and small copy edits do not.

**Promotion:** the Appstore Schedule (§4) bars selling or promoting the product before Ring's approval. The developer FAQ allows waitlists, demos and previews before March 1. Safest: until approval, promote the problem and a waitlist without claiming a Ring Appstore product. Submit every app video and press release to Ring PR 10 to 12 business days ahead. No paid subscriptions before launch.

## 5. Notes on the open drafts

- **Growth plan ([PR #1](https://github.com/gothicscientist/everkeep/pull/1)):** the 9-camera revenue example exceeds the $25 counted cap. Soften "Never lose critical footage" and "100% backup uptime". February 11 is only 11 business days if February 15 is a holiday, so use February 10.
- **Design Board ([PR #3](https://github.com/gothicscientist/everkeep/pull/3)):** the pivot question it raises is answered in section 2. The full Official Rules it could not find are [here](https://ring.com/appchallenge#official-rules).

## 6. Open questions for Ring (not sent)

1. Are referral rewards or account credits ever allowed during the Challenge?
2. Is judged MRR before or after Ring's 10% fee?
3. Which developer account email will judging track for our team?
4. May we say "coming to the Ring Appstore" before certification approval?

## Sources

- [Official Rules](https://ring.com/appchallenge#official-rules)
- [Challenge developer FAQ](https://community.amazondeveloper.com/t/ring-app-challenge-developer-faq/30168) (updated December 22, 2026)
- [Onboarding kit](https://developer.amazon.com/docs/ring/ring-app-challenge-onboarding-kit.html)
- [Certification and preflight](https://developer.amazon.com/docs/ring/certify.html), [Content Policy](https://developer.amazon.com/docs/ring/content-policy.html), [Marketing Guidelines](https://developer.amazon.com/docs/ring/marketing-guidelines.html)
- Ring Appstore knowledge tool: billing, publish, program requirements, Appstore Schedule, account linking
