# Everkeep — Privacy Policy

> **Draft for launch review** (Google Drive only — active default per DEC-005). Effective: [Effective date]. Fill bracketed placeholders before publishing.

Plain English about what Everkeep collects, what stays on your side, and how you delete it.

## At a glance

- **No video library on our servers.** New clips pass through server memory straight to your own Google Drive and are not stored on our disk.
- **No ads, no data sales, no AI training, no biometrics.** We never build profiles, sell data, run facial recognition, or train AI models on your footage.
- **Narrow Google Drive access.** We use the `drive.file` permission, so Everkeep can only touch files and folders Everkeep creates.
- **Delete anytime.** Remove your Everkeep data in Settings, or revoke access in Ring `My Apps` or Google Account settings.

## 1. Who we are

Everkeep is operated by **[Company legal name]**, [Postal address] ("Everkeep", "we", "us"). Everkeep is an independent app built for the Ring Appstore and is not owned by or affiliated with Ring or Amazon.

Everkeep is offered in the United States. It is not directed to children under 13, and we do not knowingly collect personal information from children under 13.

## 2. Information we collect

We collect only the information needed to save new recordings to your own Google Drive, show your archive and offline gaps, and run your account:

- **From your Ring account (after you link):** your Ring account identifier, the email address returned by Ring, linked camera and doorbell names and identifiers, online/offline status, video-encryption status (`e2e_encryption`), motion and doorbell event timestamps, subscription status and covered devices, and new motion or doorbell MP4 recordings (without audio by default) streamed through memory during backup.
- **From your Google account (after you connect Drive):** encrypted Google OAuth tokens and the identifier of the `Everkeep` folder created in your Drive. We request only `https://www.googleapis.com/auth/drive.file`, so Everkeep cannot see or read your other Drive files.
- **From you directly:** incident folder names, short notes you write on clips or cases, any external MP4 files you manually add to an incident (`Added by you`, stored in your Google Drive), your email alert choices, and messages you send to support or abuse channels.
- **Security and operational logs:** sign-in records, short-lived webhook delivery IDs used to prevent duplicate backups, and minimal de-identified deletion audit records.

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

- **Amazon Web Services (AWS, US):** server hosting, encrypted database storage and snapshots, KMS key encryption for tokens, and Amazon SES for transactional emails.
- **Google LLC (Google Drive API):** uploads clips and incident files directly into your own Drive at your direction.
- **Ring / Amazon:** handles account linking, device/event APIs, and Native Ring Billing. Everkeep never receives or stores your payment card.

We do not embed third-party ad trackers inside the Everkeep app. We may disclose information if required by valid legal process or to protect against fraud or harm.

## 6. Security and retention

- **No server-side video archive:** clips stream through memory directly to your own Google Drive and are not written to an Everkeep video library.
- **Encryption:** connections use TLS; Ring and Google OAuth tokens are encrypted using AWS KMS; database disks and rolling snapshots are encrypted at rest.
- **Retention:** we keep your account index while your account is active. Webhook receipt IDs expire automatically. Encrypted server snapshots roll off within [7 to 14 days], so deleted accounts age out of backups as well. We keep a de-identified deletion audit record (no personal data) to demonstrate compliance with Ring rules.

## 7. Your choices, consent withdrawal, and deletion

You can withdraw consent or delete your Everkeep server data at any time: delete your account in Everkeep (**Settings → Delete account**), remove Everkeep in the Ring app (**My Apps → Everkeep**), revoke Drive access in your Google Account permissions, or email `privacy@[domain]`. See our [Data Deletion Instructions](./delete-data.md) for step-by-step details.

Questions or privacy requests: email `privacy@[domain]` or write to [Company legal name], [Postal address].
