# Accounts, connectors and setup needed from the Founder

**Checked:** 2026-12-25. See [`ARCHITECTURE.md`](ARCHITECTURE.md) for the reasons. There are no internal target dates: do each item as early as possible. The order below is by what it unblocks. Requests reach the Founder through the Chief of Staff.

> **Never paste passwords, keys or secrets into chat, GitHub or documents.** Ring shows its three credentials only once: save them in your password manager straight away. Core Engineer will collect them through OpenBot's secure key box, or you can enter them into AWS yourself.

## Now

| # | What | What you do | Why it cannot wait |
|---|---|---|---|
| 1 | **Written pivot approval** | Share the text with the team. Check it covers downloading and backing up recordings. | Everything depends on it. |
| 2 | **Questions to Ring developer support** | Send the five questions below (we can draft them). | Answers change the design. |
| 3 | **Ring Developer Portal** | Confirm access at [developer.amazon.com/ring/console](https://developer.amazon.com/ring/console). If someone else should work in the portal, add them under User Settings, User Permissions, as Developer. | Registration is the gate to all testing. |
| 4 | **Public app entry** | Create it once the name is cleared (type cannot be changed). Save **Client ID, Client Secret, HMAC signing key**. | Needed for staging, Emulator and certification. |
| 5 | **Private app (optional)** | Create one for development, connected to your own Ring account. | Real devices without certification, up to 5 accounts. |
| 6 | **Ring account for testing** | US-created Ring account with two-factor sign-in, at least one camera or doorbell, and an active Ring Protect plan or trial. Do **not** turn on video encryption (E2EE or TAKE) on the test devices. | Real clip download tests. |
| 7 | **Business identity** | Confirm you have a **US legal entity and US bank account** (a sole US individual can use their full legal name). If not, start now. | Without it Ring cannot bill, and a paid app cannot be published. |
| 8 | **Name and domain** | Approve the name after a clearance check (not done here). Register a domain with no "Ring" or "Amazon" in it. | The name is burned into every video watermark. |
| 9 | **Email addresses** | `support@`, `privacy@`, `abuse@` on that domain. | Listing, deletion requests, abuse reports. |
| 10 | **AWS account** | Create it in the business name, turn on two-factor sign-in, set a budget alert at 40 USD a month, and give Core Engineer a limited deploy role (not the root login). | Hosting and the fixed IP address. |
| 11 | **GitHub** | Keep `gothicscientist/everkeep` private. Require pull requests on `main` (private repos may need a paid GitHub plan). | Protects the release branch. |
| 12 | **Where you live** | Tell us the country. | Decides how the Windows program can be code-signed. |
| 13 | **Google Cloud project** | Create it, turn on the Drive API, set the consent screen to **In production** (in "Testing", sign-ins expire after 7 days), ask only for the `drive.file` permission, and create a web OAuth client. Google's basic app verification will likely need your domain and privacy policy. | Google Drive backup ships first. |

### Questions for Ring developer support

1. May a certified app include a separately installed PC or NAS program that downloads the customer's own recordings?
2. May our server pass the pre-signed download link to that program? How long does it stay valid?
3. Can we register a fixed server IP in advance to avoid HTTP 406 blocks?
4. With a hard paywall and no trial, how do reviewers reach paid features?
5. Does the Ring Emulator support recording download for virtual cameras?
6. When will partner apps be able to read TAKE-encrypted video?
7. May we use "You bill customers" for a 4.99 USD per account monthly price (Program Requirements 2.15)?

## Before certification

| What | Details |
|---|---|
| **Ring billing setup** | Two options, pick before certification starts. **Ring bills:** tax interview (W-9), Stripe Connect, one monthly per-device price, no trial; the plan cannot be edited after submission. **You bill** (needed for 4.99 USD per account): ask Ring for written permission (Program Requirements 2.15), then create your own Stripe account with a 4.99 USD monthly price; you handle tax and refunds. |
| **Portal URLs** | Token Exchange, Account Link, Webhook and App Homepage, for staging and production. Core Engineer supplies them; then run "Validate account linking". |
| **Public pages** | Privacy policy, terms of service, data deletion instructions, support page, website. The team drafts, you approve. |
| **Listing assets** | Name, 1024x1024 icon, short (125) and long (500) descriptions, 1 to 5 screenshots, optional video up to 30 s. |
| **Certification forms** | Privacy and legal questionnaire, reviewer notes, **identity verification** (yours to complete). |
| **Email sending** | Ask AWS to move SES out of test mode (we prepare the request). |
| **Code signing** | Windows: Microsoft Artifact Signing (about 10 USD a month; individuals only in the US or Canada) or a certificate from another authority. Start identity checks early. |
| **Static IP** | Send it to Ring support once the server exists. |

## Launch (Ring: live by March 1, 2027)

| What | Details |
|---|---|
| **Beta rollout** | Up to 10 real users through Ring's beta link, including real checkout. |
| **Release choice** | Full or gradual release, US only. |
| **Reports** | Check that the Reports tab is available in the portal once live. |
| **Ring review of press or video** | Allow 10 to 12 business days. |
| **Support cover** | Name who answers within 24 hours (Ring critical) or 5 business days. |
| **macOS program (optional)** | Apple Developer account, only if a Mac version is approved. |

Marketing accounts (analytics, waitlist email, ads, social) are listed in the Growth Lead's `GROWTH_PLAN.md` (open pull request #1) and are not repeated here.

## Connectors for the engineering agent

| Connector | Status | Needed for |
|---|---|---|
| Ring Appstore knowledge (MCP) | Working | Documentation checks |
| GitHub (MCP) | Working | Pull requests |
| AWS deploy access | **Needed** (item 10) | Infrastructure and deploys |
| Ring app credentials | **Needed** (items 4 and 5) | Linking, webhooks, API calls |
| Google OAuth client | **Needed** (item 13) | Drive backup |
| DNS access for the domain | **Needed** (item 8) | TLS certificate and email records |

## Decisions that block setup

| Decision | Owner | Needed by |
|---|---|---|
| Final name and domain | Founder | Before creating the public app |
| Billing option and price (4.99 USD per account wanted) | Founder, Ring | Before billing setup |
| Companion PC/NAS program ships only if Ring allows it | Founder, Product Lead (after Ring answers) | Design Board v1 |
| Audio in backups (off by default) | Product Lead | Design Board v1 |
