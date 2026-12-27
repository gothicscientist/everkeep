# Everkeep cloud costs per paid camera

**Keep the switch off pending a cost decision.** At 20 GB of new clips every month, the estimated monthly cost reaches $1.75 at month 12 and exceeds the $2.69 available at month 22. A single full download after a year could cost another $26.65. These are scenarios, not measurements or spending limits.

## Monthly estimates in USD, Ohio (us-east-2)

Each row prices one month at the indicated library size. Revenue available is $2.99 less Ring's 10%, rounded to $2.69. The remaining amount must also cover tax, servers, email, support and other costs. The total includes $0.01 per camera for a shared encryption key, assuming 100 cameras. Components round separately.

| New GB/month | Month | Standard | Glacier Instant | Requests incl. KMS | Glacier reads | To viewer | Total | Left |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4.6 | 2 | 0.099 | 0.017 | 0.017 | 0.001 | 0.042 | **0.19** | **2.50** |
| 4.6 | 6 | 0.099 | 0.086 | 0.017 | 0.006 | 0.058 | **0.28** | **2.41** |
| 4.6 | 12 | 0.099 | 0.188 | 0.018 | 0.014 | 0.081 | **0.41** | **2.28** |
| 20 | 2 | 0.428 | 0.075 | 0.074 | 0.006 | 0.184 | **0.78** | **1.91** |
| 20 | 6 | 0.428 | 0.373 | 0.076 | 0.028 | 0.251 | **1.17** | **1.52** |
| 20 | 12 | 0.428 | 0.820 | 0.078 | 0.061 | 0.352 | **1.75** | **0.94** |

## How to reproduce it

- **Input.** The 4.6 GB estimate assumes 20 clips a day for 30 days, 30 seconds each, 2 Mbit/s video and 64 kbit/s sound. Scale the same average clip size to 20 GB for about 2,609 files. Doorbell presses and manual saves can exceed that threshold.
- **Storage.** At month `m`, charge one full month of new video in Standard (`B`) and `A = (m − 1) × B` in Glacier Instant Retrieval after 30 days. Assume all clips stay, with no extra versions. Convert the app's decimal GB to AWS billing units with `B = new GB × 10⁹ / 2³⁰`. Monthly storage is `0.023 × B + 0.004 × A`. This end-of-month estimate slightly overstates average storage during a growing month.
- **Viewing.** Assume customers play or download 10% of recent footage and 1% of older footage every month. Charge `0.03 × 0.01 × A` for retrieval and `0.09 × (0.10 × B + 0.01 × A)` for traffic to the viewer. Use the first paid internet tier, with no share of the global 100 GB allowance, discounts or credits.
- **Requests.** For each new file, count one Standard PUT and one lifecycle move per month of steady arrivals. Per 1,000 operations those cost $0.005 and $0.020 respectively. Count one GET per clip viewed at $0.0004 per 1,000 recent or $0.010 per 1,000 older clips. Count one symmetric key request per PUT or GET at $0.03 per 10,000 before free allowances. Multiple range requests, retries, multipart uploads, inventory and deletion scans cost extra. One customer-managed key costs $1/month before rotations, prorated hourly. With just one camera sharing that key, add $0.99 to each total before allowances.

## What could change the decision

- **Cancellation.** Downloading every file once at month 12 adds about $6.13 at 4.6 GB/month or $26.65 at 20 GB/month, including GETs, decryption, older reads and traffic. This assumes one month still in Standard. During the 30 days after cancellation storage continues without plan revenue and more clips can move into Glacier. Glacier Instant bills at least 90 days after each move, even on early deletion. Deleting a newly transitioned 20 GB batch immediately could therefore cost about $0.22 in remaining storage. Always honor deletion requests promptly.
- **Recommendation.** Consider 10 GB/month per camera before launch if heavy users are common. At month 36 that costs about $2.05 versus $4.08 at 20 GB. Even 10 GB exceeds the available amount by month 50 under these assumptions. No positive monthly allowance alone bounds the cost of keeping every clip for the life of a plan. Measure bytes saved, older bytes read, downloads after cancellation and the share of cameras near the limit before committing. The configured default remains 20 GB.

## Rate sources

Checked 2026-12-27 against [Amazon S3 pricing](https://aws.amazon.com/s3/pricing/), [AWS KMS pricing](https://aws.amazon.com/kms/pricing/) and the Ohio AWS Price List files for [S3](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/us-east-2/index.json) (Dec 14), [data transfer](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSDataTransfer/current/us-east-2/index.json) (Dec 16) and [KMS](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/awskms/current/us-east-2/index.json) (Dec 10). The model assumes files above the [128 KB default lifecycle threshold](https://docs.aws.amazon.com/AmazonS3/latest/userguide/lifecycle-transition-general-considerations.html).
