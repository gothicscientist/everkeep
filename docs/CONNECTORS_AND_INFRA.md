# Accounts, connectors and setup needed from the Founder

**Checked:** 2026-12-25. See [`ARCHITECTURE.md`](ARCHITECTURE.md) for the reasons. There are no internal target dates: do each item as early as possible. The order below is by what it unblocks. Requests reach the Founder through the Chief of Staff.

> **Never paste passwords, keys or secrets into chat, GitHub or documents.** Ring shows its three credentials only once: save them in your password manager straight away. Core Engineer will collect them through OpenBot's secure key box, or you can enter them into AWS yourself.

## Now

`<domain>` means the web address from item 8. "Secure box" means OpenBot's secure key box: tell the Chief of Staff you are ready, and Core Engineer collects the value there.

| # | What | Open | Do this | Send back |
|---|---|---|---|---|
| 1 | **Written pivot approval** | Your approval message from Ring | Check it covers downloading and backing up recordings. | The approval text. |
| 2 | **Questions to Ring support** | [New support case](https://developer.amazon.com/support/cases/new) | Send the request in [Design Board v1](./design-boards/001-everkeep-mvp-and-pricing.md), section 7. Add the questions below that it does not cover. | Ring's reply. |
| 3 | **Ring Developer Portal** | [Ring console](https://developer.amazon.com/ring/console) | Register or sign in. To add someone: User Settings, User Permissions, role Developer. | "Done", or the error shown. |
| 4 | **Public app** | [Ring console](https://developer.amazon.com/ring/console) | Create a **Public** app (type cannot be changed) named `Everkeep`, once the name is cleared. | Secure box: Client ID, Client Secret, HMAC signing key. |
| 5 | **Private app (optional)** | [Ring console](https://developer.amazon.com/ring/console) | Create one for development and connect your own Ring account. | Secure box: its three keys. |
| 6 | **Ring test account** | [Ring Protect plans](https://ring.com/plans) | US account, two-step sign-in, at least one camera or doorbell, active plan or trial. Leave video encryption (E2EE and TAKE) **off** on test devices. | "Ready" and the camera model. No password. |
| 7 | **Business identity** | [US tax number (EIN)](https://www.irs.gov/businesses/small-businesses-self-employed/get-an-employer-identification-number), if a company needs one | Confirm a US legal entity and US bank account (a sole US individual can use their full legal name). | Yes or no, and four values for the public pages: the exact legal name, a postal address that can be public, the US state whose law the terms follow (for example `Delaware`), and the year the business started (for example `2026`). No bank or tax numbers. |
| 8 | **Name and domain** | [US trademark search](https://tmsearch.uspto.gov/), [Route 53 domains](https://console.aws.amazon.com/route53/) | Search `Everkeep`. Register a domain without "Ring" or "Amazon" (needs item 10 if bought in Route 53). | The domain. |
| 9 | **Email addresses** | Your domain or email provider | Create `support@<domain>`, `privacy@<domain>`, `abuse@<domain>`, forwarding to you. | "Working". |
| 10 | **AWS account** | [Create account](https://signin.aws.amazon.com/signup?request_type=register), [budgets](https://console.aws.amazon.com/billing/home#/budgets) | Use the business name, turn on two-step sign-in, set a 40 USD monthly budget alert. | The 12-digit account ID. Then follow [First setup](../deploy/README.md#first-setup) (needs item 8). |
| 11 | **GitHub** | [Branch settings](https://github.com/gothicscientist/everkeep/settings/branches) | Keep the repository private. Add a rule for `main`: require a pull request (may need a paid plan). | "Done". |
| 12 | **Where you live** | No link | | The country. |
| 13a | **Google project** | [New project](https://console.cloud.google.com/projectcreate) | Project name `Everkeep`. | The project ID. |
| 13b | **Drive API** | [Enable Drive API](https://console.cloud.google.com/apis/enableflow;apiid=drive.googleapis.com) | Pick that project, then Enable. | "Enabled". |
| 13c | **Consent screen** | [Branding](https://console.developers.google.com/auth/branding), [Data access](https://console.developers.google.com/auth/scopes) | App name `Everkeep`, user type **External**. Add only the scope `https://www.googleapis.com/auth/drive.file`. | "Done". |
| 13d | **Publish** | [Audience](https://console.developers.google.com/auth/audience) | **Publish app** so the status is **In production** (in "Testing", sign-ins expire after 7 days). Google may ask for your domain and privacy policy. | The status shown. |
| 13e | **Sign-in client** | [Clients](https://console.developers.google.com/auth/clients) | Type **Web application**. Redirect URI `http://localhost:3000/api/drive/callback` now; add `https://<domain>/api/drive/callback` when hosted. | Secure box: Client ID and Client secret. |

### Earlier questions for Ring developer support (reference only)

1. Disclose [local saver delivery and policy 2.4](SAVER_REVIEW.md) in the submission. No separate request for permission.
2. The server streams clips to the saver and keeps Ring URLs private.
3. Can we register a fixed server IP in advance to avoid HTTP 406 blocks?
4. With a hard paywall and no trial, how do reviewers reach paid features?
5. Does the Ring Emulator support recording download for virtual cameras?
6. When will partner apps be able to read TAKE-encrypted video?

## Before certification

| What | Details |
|---|---|
| **Ring billing setup** | [Ring console](https://developer.amazon.com/ring/console), your app, **Pricing and billing**: choose **Ring bills customers**, then **Go to Tax Identity** (W-9) and **Go to Stripe Connect** (Ring's payouts). Under **4.2 Plans**, **Add plan**: name `Automatic backup`, **No free trial**, monthly `2.99`. Check it, then **Submit** (it cannot be edited afterwards). Send back the plan ID. |
| **Portal URLs** | In the same app: Token Exchange `https://<domain>/ring/token`, Account Link `https://<domain>/ring/link`, Webhook `https://<domain>/webhooks/ring`, App Homepage `https://<domain>/ring/linked`. The server must be running first. Then run "Validate account linking" and send back the result. |
| **Public pages** | Once the server runs, read `https://<domain>/privacy`, `/terms`, `/delete-data` and `/support`. Send back "Approved" or your changes. The effective date is the day they are published. |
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

Marketing accounts (analytics, waitlist email, ads, social) are listed in the Growth Lead's [`GROWTH_PLAN.md`](./GROWTH_PLAN.md) and are not repeated here.

## Connectors for the engineering agent

| Connector | Status | Needed for |
|---|---|---|
| Ring Appstore knowledge (MCP) | Working | Documentation checks |
| GitHub (MCP) | Working | Pull requests |
| AWS server | **Needed** (item 10, then [`deploy/README.md`](../deploy/README.md)) | Hosting. No AWS keys are shared: the server has its own role |
| Ring app credentials | **Needed** (items 4 and 5) | Linking, webhooks, API calls |
| Google OAuth client | **Needed** (item 13) | Drive backup |
| DNS access for the domain | **Needed** (item 8) | TLS certificate and email records |

## Decisions that block setup

| Decision | Owner | Needed by |
|---|---|---|
| Final name and domain | Founder | Before creating the public app |
| Launch price: **locked at $2.99** per camera or doorbell per month, no free trial | Founder (decided) | Done |
| Include local saving alongside Drive. Disable it if Ring objects. | Core Engineer | [Saver review](SAVER_REVIEW.md) |
| Sound in backups: **on**, with one switch in Settings (DEC-015) | Founder (decided) | Done |
