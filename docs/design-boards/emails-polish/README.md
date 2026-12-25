# Emails and empty pages

Pictures of the real emails and pages with sample data. Retake and check them with `node capture.mjs <app checkout> png`. Add `--only month` to run one part.

## Emails

- **Each fact is said once.** The banner, the numbers and the text below no longer repeat each other.
- **The plain version says the same** as the designed one, and the inbox line adds to the subject.
- **Long camera names wrap** inside the card, up to 44 characters without a space.
- **Links at the bottom are 44 px tall**, so a finger hits the right one.

| Email | What changed |
| --- | --- |
| Monthly summary | Large numbers stay whole at 320 px. A month without clips has no green "good news" banner. One camera gets no chart. After a plan ends, no camera is counted as "in your plan". Several offline times of one camera on one day are one line with a total. After three lines, the rest are counted, not left out. |
| First clip | Shows the camera and time as a receipt. Says "eligible clips", because an encrypted camera cannot be saved even when it is paid for. |
| Sign-in | The button is right under the code. A copied code is only its six digits. |
| Linking code | Both versions say when it expires and that it works once. |
| Ring signed out | One step, then a warning not to remove Everkeep in the Ring app. It deletes the account only when that was the last linked Ring account. |
| Saving stopped, Drive full | The button has the same name in both versions. |
| Back online | One camera: one line. Several: one row each, with the time under the name. |

![A busy month at 320 px](png/email-month-busy-320.png)

![The first month](png/email-month-first-390.png)

![A month without clips](png/email-month-quiet-390.png)

![Nothing saved, some missed](png/email-month-none-saved-390.png)

![First clip](png/email-first-clip-390.png)

![Sign-in](png/email-sign-in-390.png)

## Empty pages

- **Activity:** a week without clips says so, instead of seven zeros in the "saved" green. The page no longer promises new clips when no plan is active.
- **Incidents:** the button no longer touches the notes box.
- **Clips:** checked, not changed.

![Activity at 320 px](png/activity-none-320.png)

![Incidents at 320 px](png/incidents-none-320.png)

## Checked

`capture.mjs` opens every email in Chrome at 320 and 390 px, and every page at 320, 390 and 1280 px. It looks for text that is cut off, too small or too pale, small buttons, repeated sentences, and words missing from the plain version.

Text over the drawn night sky on Clips is checked by eye only.

Not tested: Gmail, Outlook, Apple Mail, real sending, Safari, Firefox, real phones and screen readers.
