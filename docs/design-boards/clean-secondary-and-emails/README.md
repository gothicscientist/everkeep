# Sign-in, email settings and customer emails

Before (`main` `ba54bae`) and after, rendered in Chrome from the real app and the real email templates with sample data.

| Screen | Words before | Words after |
|---|---|---|
| Sign in | 46 | 19 |
| Enter code | 50 | 19 |
| Wrong or expired code | 33 | 17 |
| Confirm sign in | 18 | 10 |
| Sign in, email unavailable | 55 | 20 |
| Email alerts | 91 | 21 |
| Turn off an email | 20 | 17 |
| First clip email | 56 | 37 |
| Ring signed out email | 67 | 43 |
| Offline email | 65 | 48 |
| Monthly email | 66 | 64 |
| Monthly email, plan ended | 34 | 36 |
| Sign-in email | 48 | 28 |
| Google Drive full email | 69 | 28 |
| Google Drive disconnected email | 62 | 25 |
| Finish linking Ring email | 58 | 27 |
| Camera back online email | 43 | 31 |
| Several cameras back online email | 56 | 44 |

The last five rows came later, with "before" from `main` `184c44c`. The linking email has no button: its code goes into the page that is already open. In the same change, "Offline emails" moved in under "Offline & back online" on the Email alerts screen.

A last pass fixed line breaks at 320 and 390 px. The choices are now "Daily" and "Weekly", so the menu stays beside its label. Times and lengths such as "(1 hr 25 min)" stay whole. For these, "before" is `main` `9f933a7`: see `06-alerts-emails-320` and `email-12-back-online-long`.

Phone counts, with the tab bar and legal footer included. The monthly email gains one line, `Plan ended <date>`, only when Ring has confirmed that every plan on the account ended.

The script fails on sideways scroll, low contrast on solid backgrounds, or a tap target under 44 px in either direction. Screens are checked at 320, 390 and 1280 px, emails at 320 and 390 px. It does not check real email apps.

```bash
node docs/design-boards/clean-secondary-and-emails/capture.mjs . docs/design-boards/clean-secondary-and-emails/png/after
```
