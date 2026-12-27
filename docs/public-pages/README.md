# Public pages

The app serves four pages that Ring and Google require: `/privacy`, `/terms`, `/delete-data` and `/support`. No sign-in, no scripts, no inline styles.

| Page | Text | Covers |
|---|---|---|
| `/privacy` | [privacy.md](./privacy.md) | Ring Content Policy 4.1, Ring Privacy & Legal Questionnaire, Google's Limited Use statement word for word, US and age limits |
| `/terms` | [terms.md](./terms.md) | `$2.99/cam/mo`, no free trial, Ring billing and how to cancel, limits of the service, not an alarm (Program Requirements 2.8) |
| `/delete-data` | [delete-data.md](./delete-data.md) | Ring Content Policy 4.1.3 and Program Requirements 2.11: deletion in the app or by email, billing is not cancelled, backups gone within 14 days |
| `/support` | [support.md](./support.md) | Answer times (24 hours urgent, 5 business days general), abuse reports (Program Requirements 2.14), common questions |

## Changing a text

1. Edit [`src/publicPages.ts`](../../src/publicPages.ts). It is the only source.
2. Run `npx vitest run test/publicPages.test.ts -u`. This rewrites the `.md` files here, which are copies for reading and review.
3. Set `PAGES_EFFECTIVE_DATE` on the server to the day the new text goes live.

## Company details

The words in brackets in the `.md` files come from six server settings ([`.env.example`](../../.env.example)). While one is missing or still in brackets, the pages answer 404 "This page is not published yet." and the live server does not start.

## PC and NAS program (`DEC-005`)

The submission sets `COMPANION_ENABLED=true`. The pages include local saving with that setting. If Ring objects, use `false` to remove those references and offer Google Drive alone.
