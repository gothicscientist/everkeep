# Privacy Policy

> Made from `src/publicPages.ts`. Do not edit here. The live page has the real details instead of the [blanks].

Plain English about what Everkeep collects, what stays on your side, and how you delete it.

## At a glance

- **No video library on our servers.** New clips pass through server memory straight to your own Google Drive and are not stored on our disk.
- **No ads, no data sales, no AI training, no biometrics.** We never build profiles, sell data, run facial recognition, or train AI models on your footage.
- **Narrow Google Drive access.** We use the `drive.file` permission, so Everkeep can only touch files and folders Everkeep creates.
- **Delete anytime.** Remove your Everkeep data in Settings, or revoke access in Ring `My Apps` or Google Account settings.

## 1. Who we are

Everkeep is operated by **[Company legal name]**, [Postal address] ("Everkeep", "we", "us"), in business since [Year]. Everkeep is an independent app built for the Ring Appstore and is not owned by or affiliated with Ring or Amazon.

Everkeep is offered in the United States. It is not directed to children under 13, and we do not knowingly collect personal information from children under 13.

## 2. Information we collect

We collect only the information needed to save new recordings to your own Google Drive, show your archive and offline gaps, and run your account:

- **From your Ring account (after you link):** your Ring account identifier, the email address returned by Ring, linked camera and doorbell names and identifiers, online/offline status, video-encryption status (`e2e_encryption`), motion and doorbell event timestamps, subscription status and covered devices, and new motion or doorbell MP4 recordings (without audio by default) streamed through memory during backup.
- **From your Google account (after you connect Drive):** encrypted Google OAuth tokens and the identifiers of the `Everkeep` folder and files created in your Drive. We request only `https://www.googleapis.com/auth/drive.file`, so Everkeep cannot see or read your other Drive files.
- **From you directly:** incident folder names, short notes you write on clips or cases, any external MP4 files you manually add to an incident (`Added by you`, stored in your Google Drive), your time zone, your email alert choices and the alerts we sent, and messages you send to support or abuse channels.
- **Security and service records:** sign-in records (email address, times and one-way hashes of codes), short-lived webhook delivery IDs used to prevent duplicate backups, and server logs. The logs can show your Ring account number, but not your email address, clips, notes or sign-in tokens.

## 3. How we use your information

- Transfer new motion and doorbell clips to your own Google Drive as plain MP4 files.
- Show your searchable clip index, camera online/offline gaps, and subscription status. The small pictures next to your clips come from Ring when you open the page; our servers do not store them.
- Group clips into incidents and generate downloadable case exports and clear summaries when you ask.
- Send sign-in codes, offline-camera alerts, and monthly backup summaries according to your preferences.
- Protect accounts against unauthorized access, troubleshoot issues you report, and meet legal obligations.

**What we never do:** we do not sell your personal information, use your Ring or Google data for advertising or marketing profiles, train AI or machine-learning models on your footage or notes, collect biometric identifiers (such as facial geometry or voiceprints), or share clips with law enforcement on your behalf. Only you decide whether to download and share a file.

## 4. Google API Services User Data Policy (Limited Use)

> Everkeep's use and transfer of information received from Google APIs to any other app will adhere to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

No human at Everkeep reads your Google Drive files or recordings unless you give explicit agreement for a specific support request, or it is required for security or to comply with applicable law.

## 5. Service providers and sharing

We share data only with the infrastructure providers required to deliver Everkeep:

- **Amazon Web Services (AWS, US):** server hosting, encrypted database storage and backups, the key that protects your sign-in tokens (AWS KMS), and email delivery (Amazon SES).
- **Google LLC (Google Drive API):** uploads clips and incident files directly into your own Drive at your direction.
- **Ring / Amazon:** handles account linking, device/event APIs, and Native Ring Billing. Everkeep never receives or stores your payment card.

We do not embed third-party ad trackers inside the Everkeep app. We may disclose information if required by valid legal process or to protect against fraud or harm.

## 6. Security and retention

- **No server-side video archive:** clips stream through memory directly to your own Google Drive and are not written to an Everkeep video library.
- **Encryption:** connections use TLS; Ring and Google sign-in tokens are encrypted with a key protected by AWS KMS; the database disk and database backups are encrypted.
- **Retention:** we keep your account index while your account is active. Webhook receipt IDs expire automatically. Encrypted database backups are deleted within 14 days, so deleted accounts age out of backups as well. Server logs are deleted after 14 days. Our record of a deletion does not say whose account it was. For up to 14 days we also keep a coded mark of the deletion, so that restoring a backup cannot bring the account back.

## 7. Your choices, consent withdrawal, and deletion

You can withdraw consent or delete your Everkeep server data at any time: delete your account in Everkeep (**Settings → Delete account**), remove Everkeep in the Ring app (**My Apps → Everkeep**), revoke Drive access in your Google Account permissions, or email `privacy@[domain]`. See our [Data Deletion Instructions](./delete-data.md) for step-by-step details.

Questions or privacy requests: email `privacy@[domain]` or write to [Company legal name], [Postal address].
