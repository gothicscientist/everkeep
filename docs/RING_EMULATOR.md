# Testing with the Ring Emulator

`npm test` uses local stand-ins for Ring and Google (`test/helpers/`). They follow
the public documentation but they are **not** the Ring Emulator, and passing tests
prove nothing about Ring's real behaviour. This page is the next step.
`test/ringEmulator.test.ts` plays the same journey with the payloads Ring documents.

The Emulator is a page of the Ring developer portal, not a program to download. It
sends events to the **staging** addresses, signed with the app's real HMAC key.

## What you need

1. The app in the [Ring developer portal](https://developer.amazon.com/ring/console/apps):
   a **Public** app with the **Cameras and Doorbells** scope only. The portal shows the
   Client ID, Client Secret and HMAC Signature Key **once**. Put them straight into the
   server's secret store (`deploy/README.md`), never in chat or in a file here.
2. This server running at a public HTTPS address (`deploy/README.md`), with `APP_STAGE=staging`.
3. In the portal, **Configure**, the staging addresses, then **Save** (this unlocks **Test**):

   | Field | Value |
   |-|-|
   | Token Exchange URL | `<PUBLIC_BASE_URL>/ring/token` |
   | Account Link URL | `<PUBLIC_BASE_URL>/ring/link` |
   | Webhook URL | `<PUBLIC_BASE_URL>/webhooks/ring` |
   | App Homepage URL | `<PUBLIC_BASE_URL>/ring/linked` |

4. A Google Cloud OAuth web client with redirect URI `<PUBLIC_BASE_URL>/api/drive/callback`.

## Steps

1. On the server, run the smoke test. It checks the public addresses, the webhook
   signature and the Ring keys, changes nothing, and names what is wrong:
   `npm run smoke:ring`, or in the container `node dist/ops/smokeRing.js`.
2. Portal, **Test**, **Test with Ring Emulator**, **Create virtual user**. Copy the user ID
   from its page into `BILLING_TEST_ACCOUNT_IDS` and restart the server.
3. **Locations**, **Add location**, **Generate location**, **Add virtual device**, camera, **Create**.
4. **Link account**, finish linking, then connect Google Drive.
5. Run `npm run smoke:ring -- --linked`. It reads the linked account's profile,
   cameras, subscriptions and event history from Ring.
6. On the camera's card, turn **Online** off and on. The Cameras page follows.
7. **Trigger an event**, motion, **Trigger**. Watch the server log.
8. The user's **Account events**: start a trial or a subscription, trigger motion, end it,
   trigger motion again. Nothing more may be saved after the end.
9. **Unlink account**. The server deletes the account's data.
10. Clean up with **Delete virtual user**, and empty `BILLING_TEST_ACCOUNT_IDS`.

## How a test account's plan works

The Emulator's subscription events are notifications only: the Subscriptions API stays
empty. So an account in `BILLING_TEST_ACCOUNT_IDS` is treated as paid, with a made-up plan
of 30 days, as soon as it is linked. An end event stops saving for the whole account, also
after a restart, until the next start event or a new link. The live server refuses to start
with test accounts.

## What it can and cannot show

| Check | Emulator |
|-|-|
| Account linking and token exchange | Documented |
| Signed motion, camera, subscription and removal webhooks | Documented |
| Event History and clip download for virtual cameras | **Not documented**, unverified |
| Subscriptions API with a real plan | No, it stays empty |
| A real saved MP4 | Needs a staging Ring account with a real camera |

A staging Ring account must be a US account with an active Ring Protection plan. Ring sends
it no subscription events: only the Emulator does.
