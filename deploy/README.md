# Running Everkeep on AWS

One small server (EC2 `t4g.small`, us-east-1) with a fixed IP address. Caddy gets the HTTPS certificate, the app keeps its data in one SQLite file, and an encrypted copy goes to a private bucket every 6 hours. The server signs in to AWS with its own role, so no AWS keys are stored. Lightsail is cheaper to start, but we could not confirm that its servers can have such a role.

`<host>` is the server's address, for example `app.example.com`. Never put a key or password in chat or GitHub.

## First setup

| # | Open | Do this | Send back |
|---|---|---|---|
| 1 | [New stack](https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks/create) | **Upload a template file**: [`cloudformation.yaml`](cloudformation.yaml). Name `everkeep`. Fill in `Host`, `EmailDomain`, `AlarmEmail`, and `HostedZoneId` if the domain is in [Route 53](https://us-east-1.console.aws.amazon.com/route53/v2/hostedzones). Leave `Image`. Under **Stack policy**, upload [`stack-policy.json`](stack-policy.json). Tick the IAM box, then **Submit**. | The **Outputs** tab. It holds no secrets. |
| 2 | Your email | Confirm the AWS alarm subscription. "Down" and "NoBackup" stay on until step 7 is done. | "Confirmed". |
| 3 | Your DNS provider, only if the domain is **not** in Route 53 | Add an `A` record: `<host>` to `IpAddress`. Add the three `CNAME` records from `EmailDns1` to `EmailDns3`. | "Added". |
| 4 | The `Terminal` link in Outputs | Run `sudo cat /root/.ssh/id_ed25519.pub`. Paste the line in [New deploy key](https://github.com/gothicscientist/everkeep/settings/keys/new), title `everkeep-server`, **Allow write access off**. | "Added". |
| 5 | [CloudShell](https://us-east-1.console.aws.amazon.com/cloudshell/home?region=us-east-1) | Run the `WrappedKeyCommand` from Outputs **once**, then `openssl rand -base64 48`. Save both in your password manager as `TOKEN_ENCRYPTION_KEY_WRAPPED` and `SESSION_SECRET`. | "Saved". |
| 6 | [New parameter](https://us-east-1.console.aws.amazon.com/systems-manager/parameters/create?region=us-east-1) | Name `/everkeep/settings`, type **SecureString**, value as below. | "Created". |
| 7 | The `Terminal` link | Run `sudo everkeep-release`. The first run takes a few minutes. | The last line it prints. |
| 8 | [Email limits](https://us-east-1.console.aws.amazon.com/ses/home?region=us-east-1#/account) | **Request production access**, type **Transactional**, website `https://<host>`. Until then SES only sends to verified addresses. | AWS's answer. |

Settings for step 6. Leave out what you do not have yet: without the Ring keys the server runs, but serves only its health check and the public pages. Google and Ring want to see those before they approve the app: `/privacy`, `/terms`, `/delete-data` and `/support` appear once all six settings from `COMPANY_LEGAL_NAME` to `PAGES_EFFECTIVE_DATE` are filled in ([what each one means](../.env.example)). `SES_FROM_EMAIL` is the address sign-in codes and alerts come from: any name at your `EmailDomain`, for example `hello@example.com`. Put a value that contains `$` or `#` in single quotes.

```
APP_STAGE=staging
RING_CLIENT_ID=
RING_CLIENT_SECRET=
RING_HMAC_KEY=
SESSION_SECRET=
TOKEN_ENCRYPTION_KEY_WRAPPED=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
SES_FROM_EMAIL=
COMPANY_LEGAL_NAME=
COMPANY_POSTAL_ADDRESS=
COMPANY_STATE=
COMPANY_SINCE_YEAR=
CONTACT_EMAIL_DOMAIN=
PAGES_EFFECTIVE_DATE=
BILLING_TEST_ACCOUNT_IDS=
```

Then follow [`docs/RING_EMULATOR.md`](../docs/RING_EMULATOR.md). **Before real customers:** remove `APP_STAGE` and `BILLING_TEST_ACCOUNT_IDS`, and release again. The live server refuses to start with test accounts, without `SES_FROM_EMAIL`, or while one of the six company settings is missing.

> **Never change `TOKEN_ENCRYPTION_KEY_WRAPPED` or delete the KMS key.** The database and every backup become unreadable.

## Everyday work

All in the `Terminal`.

| Task | Command |
|---|---|
| Release the newest `main` | `sudo everkeep-release` |
| Release or go back to one commit | `sudo everkeep-release <commit>` |
| Change a setting | Edit [`/everkeep/settings`](https://us-east-1.console.aws.amazon.com/systems-manager/parameters/everkeep/settings/description?region=us-east-1), then release |
| Check Ring | `cd /opt/everkeep/deploy && sudo docker compose exec app node dist/ops/smokeRing.js` |
| Back up now | `cd /opt/everkeep/deploy && sudo docker compose exec app node dist/ops/db.js backup` |
| Read the logs | [CloudWatch, `everkeep`](https://us-east-1.console.aws.amazon.com/cloudwatch/home?region=us-east-1#logsV2:log-groups/log-group/everkeep) (kept 14 days). `app/` is Everkeep, `caddy/` is the web server. The server keeps no copy, so `docker compose logs` shows nothing |

A release backs up the database, waits for a clip on its way to be saved, and starts the new version. If that does not start, the version and settings from before come back by themselves. Requests wait for a moment meanwhile, and Ring repeats any webhook that was missed.

If the new version already changed the database's structure, the older one refuses it. Restore the backup that the release made.

## Restore

Tested on every change (`test/databaseBackup.test.ts`, `test/repeatDeletions.test.ts` and `deploy/test/release.test.sh`). Practise it once on staging before launch.

```bash
cd /opt/everkeep/deploy
sudo ls /srv/everkeep/backups                      # pick a file
sudo docker compose run --rm --no-deps app node dist/ops/db.js verify /data/backups/<file>
sudo docker compose stop app
sudo docker compose run --rm --no-deps app node dist/ops/db.js restore /data/backups/<file> --replace
sudo docker compose up -d --wait
```

The replaced database stays beside the new one and is deleted after 13 days.

**What a restore undoes.** Anything since that backup, at most about 7 hours if you take the newest:
- Customers whose Ring sign-in was renewed since then have to link again.

**Deleted customers stay deleted.** Each deletion leaves a small `deletion-…json` file beside the backups and in the bucket. It holds the time and a coded mark, not whose account it was. The restore reads these files, erases those accounts again and says how many: `Deletion records found: 3. Accounts erased again: 1.` It refuses if one of the files is damaged.

### The server itself is lost

1. [Stack](https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks), `everkeep`, **Update**, same template. Set `Image` to the newest Ubuntu 24.04 `arm64` image for us-east-1 from [Ubuntu's list](https://cloud-images.ubuntu.com/locator/ec2/), and override the stack policy for this update with `{"Statement":[{"Effect":"Allow","Principal":"*","Action":"Update:*","Resource":"*"}]}`. The new server takes over the same IP address. The old one is kept until you delete it.
2. Repeat steps 4 and 7 of the first setup with the new `Terminal` link.
3. Fetch the newest backup **and all deletion records**, then restore as above. Without the records, customers who deleted their account since that backup would be back.

```bash
sudo aws s3 ls s3://<BackupBucket>/
sudo install -d -m 700 -o 1000 -g 1000 /srv/everkeep/backups
sudo aws s3 cp s3://<BackupBucket>/<file> /srv/everkeep/backups/
sudo aws s3 cp s3://<BackupBucket>/ /srv/everkeep/backups/ --recursive --exclude "*" --include "deletion-*"
sudo chown -R 1000:1000 /srv/everkeep/backups
```

## When an alarm arrives

| Alarm | Look at |
|---|---|
| **Down** | `https://<host>/readyz`. No answer: `sudo docker compose ps`, then the logs. `database`: the disk (`df -h`). `not_configured`: the Ring keys are missing. |
| **NoBackup** | The logs for `database backup failed`: its `reason` names the step. `deletion record not stored` usually has the same cause, and is tried again every 15 seconds. |
| **RingRefreshFailed** | The logs for `ring refresh rejected` or `ring refresh failed`. A single rejected account means the customer has to link Ring again; many accounts at once points to Ring credentials or a Ring outage (`node dist/ops/smokeRing.js`). |
| **RingBlocked** | Ring returned HTTP 406 (firewall or IP block, not retryable). Check the logs for `ring request blocked`, then contact Ring Developer Support with the stack's `IpAddress` output and the time it started. |
| **ServerErrors** | The logs for `request failed` with `status >= 500`, and check `/readyz` plus disk space (`df -h`). |
| **AppCrashed** | The logs for `crashed` (stack frames in `at`) or `could not start` (`reason` names the missing or invalid setting). |
| **CriticalOpsFailed** | The logs for `deletion record not stored` (check S3 access and disk space; retried every 15 seconds) or `job dropped after a day of failures` (check Ring/Drive health). |

## Deleted data and the 14 days

The privacy page promises that deleted customers are gone from backups within 14 days. Copies on the server are deleted after 13 days, the bucket's after 12 plus up to a day. The deletion records go at the same time. All logs go to CloudWatch only, which drops them after 14 days, sometimes up to 3 days later. **Do not add** disk snapshots, AWS Backup or bucket versions: they would keep the database for longer.
