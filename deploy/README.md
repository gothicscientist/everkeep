# Running Everkeep on AWS

One small server (EC2 `t4g.small`, us-east-2) with a fixed IP address. Caddy gets the HTTPS certificate, the app keeps its data in one SQLite file, and an encrypted copy goes to a private bucket every 6 hours. The server signs in to AWS with its own role, so no AWS keys are stored. Lightsail is cheaper to start, but we could not confirm that its servers can have such a role.

`<host>` is `geteverkeep.app`, and so is `EmailDomain`. Its DNS is at [Cloudflare](https://dash.cloudflare.com/?to=/:account/:zone/dns/records). Never put a key or password in chat or GitHub.

## First setup

You need the AWS CLI signed in as the profile `everkeep`. Copy [`staging.env.example`](staging.env.example) to `~/.everkeep/staging.env` and fill in `ALARM_EMAIL`. Then:

| Command | What it does |
|---|---|
| `npm run staging` | Says what is missing, and where to get it. Only reads, so it is free. It names settings, but never shows them. |
| `npm run staging:deploy` | Checks the same, then makes the server, its keys and its settings, releases `main` and tests it. **Starts costs on AWS.** |

The deploy stops when it needs you: once for the deploy key at GitHub, and for the DNS records if the domain is not in Route 53. It prints what to enter. Run it again afterwards, and it goes on from there. To add Ring, Google or company settings later, fill them in and run it again. Steps 2 and 8 below stay yours.

### The same by hand

| # | Open | Do this | Send back |
|---|---|---|---|
| 1 | [New stack](https://us-east-2.console.aws.amazon.com/cloudformation/home?region=us-east-2#/stacks/create) | **Upload a template file**: [`cloudformation.yaml`](cloudformation.yaml). Name `everkeep`. Fill in `Host`, `EmailDomain`, `AlarmEmail`, and leave `HostedZoneId` empty: it is only for a domain in Route 53. Leave `Image`. Under **Stack policy**, upload [`stack-policy.json`](stack-policy.json). Tick the IAM box, then **Submit**. | The **Outputs** tab. It holds no secrets. |
| 2 | Your email | Confirm the AWS alarm subscription. "Down" and "NoBackup" stay on until step 7 is done. | "Confirmed". |
| 3 | [Cloudflare DNS](https://dash.cloudflare.com/?to=/:account/:zone/dns/records) | Set each record to **DNS only**. Add an `A` record: `<host>` to `IpAddress`. Add the three `CNAME` records from `EmailDns1` to `EmailDns3`, and a `TXT` record: `_dmarc.<EmailDomain>` to `v=DMARC1; p=none`. | "Added". |
| 4 | The `Terminal` link in Outputs | Run `sudo cat /root/.ssh/id_ed25519.pub`. Paste the line in [New deploy key](https://github.com/gothicscientist/everkeep/settings/keys/new), title `everkeep-server`, **Allow write access off**. | "Added". |
| 5 | [CloudShell](https://us-east-2.console.aws.amazon.com/cloudshell/home?region=us-east-2) | Run the `WrappedKeyCommand` from Outputs **once**, then `openssl rand -base64 48`. Save both in your password manager as `TOKEN_ENCRYPTION_KEY_WRAPPED` and `SESSION_SECRET`. | "Saved". |
| 6 | [New parameter](https://us-east-2.console.aws.amazon.com/systems-manager/parameters/create?region=us-east-2) | Name `/everkeep/settings`, type **SecureString**, value as below. | "Created". |
| 7 | The `Terminal` link | Run `sudo everkeep-release`. The first run takes a few minutes. | The last line it prints. |
| 8 | [Email limits](https://us-east-2.console.aws.amazon.com/ses/home?region=us-east-2#/account) | **Request production access**, type **Transactional**, website `https://<host>`. Until then SES only sends to verified addresses. | AWS's answer. |

Settings for step 6. Leave out what you do not have yet: without the Ring keys the server runs, but serves only its health check and the public pages. Google and Ring want to see those before they approve the app: `/privacy`, `/terms`, `/delete-data` and `/support` appear once all six settings from `COMPANY_LEGAL_NAME` to `PAGES_EFFECTIVE_DATE` are filled in ([what each one means](../.env.example)). `SES_FROM_EMAIL` is the address sign-in codes and alerts come from: any name at your `EmailDomain`, for example `hello@geteverkeep.app`. It needs `COMPANY_POSTAL_ADDRESS`. Put a value that contains `$` or `#` in single quotes.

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

The Google sign-in needs the redirect URI `https://geteverkeep.app/api/drive/callback`, exactly.

> **Keep the `A` record on DNS only.** Cloudflare's proxy refuses uploads over [100 MB on the free plan](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/4xx-client-error/error-413/), and Everkeep takes videos up to 250 MB.

Then follow [`docs/RING_EMULATOR.md`](../docs/RING_EMULATOR.md). **Before real customers:** remove `APP_STAGE` and `BILLING_TEST_ACCOUNT_IDS`, and release again. The live server refuses to start with test accounts, without `SES_FROM_EMAIL`, or while one of the six company settings is missing.

> **Never change `TOKEN_ENCRYPTION_KEY_WRAPPED` or delete the KMS key.** The database and every backup become unreadable.

## Everyday work

All in the `Terminal`.

| Task | Command |
|---|---|
| Release the newest `main` | `sudo everkeep-release` |
| Release or go back to one commit | `sudo everkeep-release <commit>` |
| Change a setting | Edit [`/everkeep/settings`](https://us-east-2.console.aws.amazon.com/systems-manager/parameters/everkeep/settings/description?region=us-east-2), then release |
| Check Ring | `cd /opt/everkeep/deploy && sudo docker compose exec app node dist/ops/smokeRing.js` |
| Run HTTP smoke tests | `node deploy/smoke-test.mjs --base-url https://<host>` (see below) |
| See where customers drop off (totals only) | `cd /opt/everkeep/deploy && sudo docker compose exec app node dist/ops/counts.js` |
| Back up now | `cd /opt/everkeep/deploy && sudo docker compose exec app node dist/ops/db.js backup` |
| Serve companion downloads (optional) | [Prepare a read-only release folder](#saver-downloads-and-smoke-checks) |
| Read the logs | [CloudWatch, `everkeep`](https://us-east-2.console.aws.amazon.com/cloudwatch/home?region=us-east-2#logsV2:log-groups/log-group/everkeep) (kept 14 days). `app/` is Everkeep, `caddy/` is the web server. The server keeps no copy, so `docker compose logs` shows nothing |

A release backs up the database, waits for a clip on its way to be saved, and starts the new version. If that does not start, the version and settings from before come back by themselves. Requests wait for a moment meanwhile, and Ring repeats any webhook that was missed.

If the new version already changed the database's structure, the older one refuses it. Restore the backup that the release made.

## Saver downloads and smoke checks

1. On a build machine, [build and verify the packages](../companion/README.md#building-all-packages-at-once-with-manifestjson) for the exact public origin. Use a fresh folder per release. Place the verified files in a dedicated directory on the host outside the database volume, for example `/srv/saver-packages/r1`. The app user (UID 1000) needs read access. Keep older folders available for rollback.
2. Set `COMPANION_PACKAGES_DIR=/srv/saver-packages/r1` in `/etc/everkeep/server.env`. Use an absolute path without spaces or symlinks. Set `COMPANION_ENABLED=true` in the settings parameter and release normally. Compose mounts this folder read-only. Omitting the folder keeps pairing available without downloads. Removing the flag disables both.
3. Run `node deploy/smoke-test.mjs --base-url https://<host> --json` from the repository, or set `BASE_URL`. Only loopback permits HTTP. The CLI checks health, readiness, security headers, rejection of invalid Ring signatures and unauthenticated access. Each request has a 60 second timeout including the body, adjustable with `--timeout-ms`. A failure exits nonzero.
4. Supply credentials through the process environment only. `RING_HMAC_KEY` enables a signed synthetic webhook for an unlinked account. It creates a queue entry without camera or billing actions. `EVERKEEP_COOKIE` takes a signed-in test session cookie and enables streamed hash checks. With no credentials these probes report skips. Use `--expect-signed --expect-companion` to require both probes and all four packages.

For a restore drill inside the deployed app, run from `/opt/everkeep/deploy`:

```bash
sudo docker compose exec -T app node deploy/smoke-test.mjs --base-url https://<host> --expect-signed --backup-dir /data/backups
```

This checks the newest local encrypted backup, including deletion replay, using the app's key settings (KMS in production). Alternatively `--db-path /data/everkeep.db` snapshots the running database and tests a fresh backup. Both restore into private temporary storage and remove it afterwards. Ensure enough temporary space for several database copies. The HTTP checks need only Node. Local drills also use Everkeep's compiled modules, already in the image. No remote database access or restore endpoint is provided.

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

1. [Stack](https://us-east-2.console.aws.amazon.com/cloudformation/home?region=us-east-2#/stacks), `everkeep`, **Update**, same template. Set `Image` to the newest Ubuntu 24.04 `arm64` image for us-east-2 from [Ubuntu's list](https://cloud-images.ubuntu.com/locator/ec2/), and override the stack policy for this update with `{"Statement":[{"Effect":"Allow","Principal":"*","Action":"Update:*","Resource":"*"}]}`. The new server takes over the same IP address. The old one is kept until you delete it.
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
| **Down** | `https://<host>/readyz`. No answer: `sudo docker compose ps`, then the logs. `database`: the disk (`df -h`). `not_configured`: the Ring keys are missing. If the page opens for you, read what the check saw in [`everkeep-uptime`](https://us-east-2.console.aws.amazon.com/cloudwatch/home?region=us-east-2#logsV2:log-groups/log-group/everkeep-uptime). It runs every minute in the same AWS Region, so it stays silent if the whole Region is down. |
| **NoBackup** | The logs for `database backup failed`: its `reason` names the step. `deletion record not stored` usually has the same cause, and is tried again every 15 seconds. |
| **RingRefreshFailed** | The logs for `ring refresh rejected` or `ring refresh failed`. A single rejected account means the customer has to link Ring again; many accounts at once points to Ring credentials or a Ring outage (`node dist/ops/smokeRing.js`). |
| **RingBlocked** | Ring returned HTTP 406 (firewall or IP block, not retryable). Check the logs for `ring request blocked`, then contact Ring Developer Support with the stack's `IpAddress` output and the time it started. |
| **ServerErrors** | The logs for `request failed` with `status >= 500`, and check `/readyz` plus disk space (`df -h`). |
| **AppCrashed** | The logs for `crashed` (stack frames in `at`) or `could not start` (`reason` names the missing or invalid setting). |
| **CriticalOpsFailed** | The logs for `deletion record not stored` (check S3 access and disk space; retried every 15 seconds) or `job dropped after a day of failures` (check Ring/Drive health). |

## Deleted data and the 14 days

The privacy page promises that deleted customers are gone from backups within 14 days. Copies on the server are deleted after 13 days, the bucket's after 12 plus up to a day. The deletion records go at the same time. All logs go to CloudWatch only, which drops them after 14 days, sometimes up to 3 days later. **Do not add** disk snapshots, AWS Backup or bucket versions: they would keep the database for longer.
