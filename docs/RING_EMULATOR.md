# Testing with the Ring Emulator

`npm test` uses local stand-ins for Ring and Google (`test/helpers/`). They follow
the public documentation but they are **not** the Ring Emulator, and passing tests
prove nothing about Ring's real behaviour. This page is the next step.

## What you need

- The app registered in the Ring developer portal (client ID, client secret, HMAC key).
- This server running at a public HTTPS address.
- In the portal's staging settings:
  - Token Exchange URL: `<PUBLIC_BASE_URL>/ring/token`
  - Account Link URL: `<PUBLIC_BASE_URL>/ring/link`
  - Webhook URL: `<PUBLIC_BASE_URL>/webhooks/ring`
- A Google Cloud OAuth web client with redirect URI `<PUBLIC_BASE_URL>/api/drive/callback`.

## Steps

1. Portal, **Test**, **Test with Ring Emulator**: create a virtual user, a location
   and a virtual camera.
2. Emulator subscriptions are webhooks only, so nothing shows in the Subscriptions
   API. Set `APP_STAGE=staging` and put the virtual user's ID in
   `BILLING_TEST_ACCOUNT_IDS`.
3. Press **Link account**, finish linking, then connect Google Drive.
4. On the camera, trigger a motion event. Watch the server log.

## What it can and cannot show

| Check | Emulator |
|-|-|
| Account linking and token exchange | Documented |
| Signed motion and subscription webhooks | Documented |
| Event History and clip download for virtual cameras | **Not documented**, unverified |
| A real saved MP4 | Needs a staging Ring account with a real camera |

A staging Ring account must be a US account with an active Ring Protection plan.
