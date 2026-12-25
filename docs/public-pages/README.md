# Everkeep Public Compliance & Support Pages

Plain-English drafts and static Pine v4 Aurora HTML for the four public pages required before Ring Appstore certification and Google Drive OAuth verification (`docs/CONNECTORS_AND_INFRA.md`).

| Route | Draft copy | Static HTML | Covers |
|---|---|---|---|
| `/privacy` | [privacy.md](./privacy.md) | [site/privacy.html](./site/privacy.html) | Ring Content Policy 4.1, Ring Privacy & Legal Questionnaire, Google Drive `drive.file` Limited Use verbatim disclosure, COPPA/US scope |
| `/terms` | [terms.md](./terms.md) | [site/terms.html](./site/terms.html) | `$2.99/cam/mo`, no free trial, Native Ring Billing, Ring `My Apps` cancel path, forward-only/E2EE/watermark/"clear record" limits, non-alarm disclaimer (Program Requirements 2.8) |
| `/delete-data` | [delete-data.md](./delete-data.md) | [site/delete-data.html](./site/delete-data.html) | Ring Content Policy 4.1.3 & Program Requirements 2.11, in-app deletion, explicit billing-not-cancelled warning, email fallback, snapshot roll-off & de-identified audit log |
| `/support` | [support.md](./support.md) | [site/support.html](./site/support.html) | Ring Appstore Schedule §9 SLA (24 h critical / 5 business days general), public abuse reporting channel (`abuse@`, Program Requirements 2.14), zero-JS FAQ |

## Drive-only default (`DEC-005`)

The committed files are generated in **Google Drive only** mode (`companion: false`), with an automated guard that fails the build if `PC`, `NAS`, or `companion` appears anywhere in the output. Once Ring confirms the PC/NAS companion in writing, regenerate with:

```sh
node docs/public-pages/build.mjs --companion
```

To verify both variants without overwriting the Drive-only files:

```sh
node docs/public-pages/build.mjs --check
```

## Placeholders to fill before publishing

These drafts intentionally leave legal-entity and domain fields bracketed so nothing is invented before Founder setup (`docs/CONNECTORS_AND_INFRA.md` items 7–9):

- `[Company legal name]` and `[Postal address]`
- `[State, USA]` (governing law)
- `[domain]` (`support@[domain]`, `privacy@[domain]`, `abuse@[domain]`)
- `[Effective date]`
- `[7 to 14 days]` (confirm final AWS EBS snapshot retention window with Core Engineer)

Review with the Founder (and counsel if desired) before publishing to the live domain.

## Strict CSP & serving notes for Core Engineer

All four HTML files have zero scripts and zero inline styles, and pass the server's strict CSP (`default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'`) when `/assets/` serves `docs/design-boards/pine-v4-kit/app/`.
