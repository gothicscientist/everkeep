# Data Deletion Instructions

> Made from `src/publicPages.ts`. Do not edit here. The live page has the real details instead of the [blanks].

How to delete your Everkeep account and server data, stop Ring billing, and decide what to do with your saved MP4 files.

## At a glance

- **Fastest way:** open Everkeep → **Settings → Delete account**. Deletion from our servers is immediate.
- **Also cancel billing in Ring:** deleting your Everkeep account does **not** cancel your Ring subscription. Cancel in Ring `My Apps`.
- **Your MP4 files stay safe:** clips already saved in your own Google Drive remain under your control unless you delete that folder yourself.

## 1. Delete your account inside Everkeep

1. Sign in to Everkeep and open **Settings**.
2. Choose **Delete my account**, tick the box and confirm.
3. Everkeep immediately stops all backup jobs, deletes your account record, camera list, clip index, offline gap history, incident notes, and encrypted Ring and Google tokens from our servers, and displays a confirmation screen.

> **Deleting your Everkeep account does not cancel billing.** Ring controls your subscription and one-way app link. To stop future $2.99/camera/month charges and unlink Everkeep, open the Ring app → **My Apps** → **Everkeep** → cancel and remove the app.

## 2. Remove Everkeep from the Ring app

If you remove Everkeep in Ring **My Apps** first, Ring revokes our access tokens and sends Everkeep an automatic removal notice. When we receive that notice, Everkeep deletes your server data automatically as well.

## 3. Request deletion by email (if you cannot sign in)

Email `privacy@[domain]` from the email address linked to your Ring account with the subject **Delete my Everkeep data**. After verifying ownership, we delete all server data and send confirmation within 5 business days.

## 4. What happens to your saved clips and Google access

- **Saved MP4 files:** clips already written to your Google Drive (`Everkeep` folder) are **not** deleted when you delete your Everkeep account, so you never lose your archive by mistake. Delete that folder anytime if you want the video files gone too.
- **Google Drive permission:** Everkeep revokes its stored Google token on deletion. You can also confirm removal under your Google Account → **Security → Third-party apps with account access**.
- **Encrypted backups and logs:** encrypted database backups and server logs are deleted automatically within 14 days. The log line for your deletion shows when it happened, not whose account it was. If we restore a backup in that time, we repeat your deletion.
