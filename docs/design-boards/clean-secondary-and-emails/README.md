# Sign-in, email settings and customer emails

Before (`main` `ba54bae`) and after, rendered in Chrome from the real app and the real email templates with sample data.

| Screen | Words before | Words after |
|---|---|---|
| Sign in | 46 | 19 |
| Enter code | 50 | 19 |
| Wrong or expired code | 33 | 17 |
| Confirm sign in | 18 | 10 |
| Sign in, email unavailable | 55 | 20 |
| Email alerts | 91 | 25 |
| Turn off an email | 20 | 17 |
| First clip email | 56 | 37 |
| Ring signed out email | 67 | 43 |
| Offline email | 65 | 48 |
| Monthly email | 66 | 64 |
| Monthly email, plan ended | 34 | 36 |
| Sign-in email | 48 | 28 |

Phone counts, with the tab bar and legal footer included. The monthly email gains one line, `Plan ended <date>`, only when Ring has confirmed that every plan on the account ended.

The script fails on sideways scroll, low contrast on solid backgrounds, or a tap target under 44 px in either direction. Screens are checked at 320, 390 and 1280 px, emails at 320 and 390 px. It does not check real email apps.

```bash
node docs/design-boards/clean-secondary-and-emails/capture.mjs . docs/design-boards/clean-secondary-and-emails/png/after
```
