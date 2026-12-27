# Everkeep cloud: setup and switch-on

Customers without Google Drive or a computer can keep clips in our own private S3 bucket. **It is off, and no bucket exists in production.** Turning it on costs money for as long as customers stay, so the Founder decides, after reading [the costs](CLOUD_COSTS.md).

We hold this video ourselves. It is encrypted in transit and at rest, with our key, so it is **not** end-to-end encrypted. Clips of customers who use only Google Drive, a PC or a NAS never go to this bucket.

## How it works

| Part | What happens |
|---|---|
| Saving | Only after the customer's own tap, with a paid plan. One private folder with a random name per Ring account. |
| Playing and downloading | Everkeep checks the owner and the plan, then sends the browser to a signed link that works for five minutes. No file is ever public. |
| Monthly space | `CLOUD_MONTHLY_GB_PER_CAMERA` times the paid cameras, shared by the account. One email at `CLOUD_WARN_PERCENT`. Above the limit doorbell presses still save. Others are listed as "Monthly space used" and can be saved by hand while Ring has them. Deleting a clip does not give space back in that month. Nothing saved is deleted because of the limit. |
| After 30 days | S3 moves a clip to Glacier Instant Retrieval. It still plays at once. |
| Plan ended | No new clips. One email, then `CLOUD_DAYS_AFTER_PLAN` days to download, then everything is deleted. Everkeep asks Ring about the plan once more just before. |
| Deleting | One clip, all clips, the account, or removal in the Ring app. The files go on a list in the same database step, so a restart cannot lose them. Every version and unfinished upload is removed. It counts as done only after the folder was found empty twice, ten minutes apart. The customer gets a page that shows when it is done. |

## Set it up

Try it on staging first. Use only `us-east-2`.

1. Create a stack from [`cloud-storage.yaml`](../deploy/cloud-storage.yaml). `ServerRoleName` is the physical name of `Role` in the server's stack. `KeyId` is the key of that environment. Set `BucketPrefix` to `everkeep-<environment>-clips`.
2. Add these to the server's settings, with the values from the stack's **Outputs**. Leave the switch out for now.

   ```
   CLOUD_S3_BUCKET=
   CLOUD_KMS_KEY_ID=
   ```

3. Release. Every screen still looks as before, because the switch is off.

## Before switching on

- [ ] The Founder accepted the cost, and the monthly limit is set to match.
- [ ] A person looked at every screen on staging with the switch on, on a phone and a computer.
- [ ] A real Ring clip with sound was saved, played, put in an incident and deleted on staging.
- [ ] The certification answers were changed ([list](CERTIFICATION_SUBMISSION_PACK.md#if-everkeep-cloud-is-switched-on)), and Ring got notice if the app was certified without it.
- [ ] The privacy page, terms and store text were read again with the switch on.
- [ ] An AWS budget alarm covers the bucket.

Then set `EVERKEEP_CLOUD_ENABLED=true` and release.

## Do not switch it off while customers have clips there

They could no longer play or download them. No days run out meanwhile, and deletions that customers ask for still reach the bucket, as long as `CLOUD_S3_BUCKET` and `CLOUD_KMS_KEY_ID` stay set. To close it for good, tell customers first and give them time to download.

## Known limits

- **Restored database.** A clip deleted just before a restore can be listed again, although its video is gone. Folders in the bucket that the database does not know are logged for a person to check. They are never deleted by a guess.
- **Ring sign-in needed.** While a Ring account has to be linked again we cannot tell whether its plan ended, so its clips stay, at our cost.
- **Recordings Ring changes later** count twice toward the month.

## Proof on staging, 2026-12-27

A temporary bucket, the staging key and the server's own role, with a synthetic clip. All 20 checks passed: saved and encrypted with our key, played back byte for byte by signed link, part of a clip read, a large file sent in parts, unsigned, changed and extended links refused, another account got no link, a stopped upload refused, and the clip and every version gone after deletion. The bucket and the extra rights were removed afterwards.

Not proven there: the screens with the switch on, a real Ring recording, and the move after 30 days.
