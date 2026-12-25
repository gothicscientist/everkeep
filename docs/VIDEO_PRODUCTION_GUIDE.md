# Everkeep — Founder Video Production Guide (30s Listing Cut & 48s PR Cut)

- **Owner:** Product & Design Lead
- **Last Updated:** 2026-12-25
- **Hard External Deadline:** **Submit PR Cut by Feb 10, 2027** (Ring PR review requires **10–12 business days** before the **March 1, 2027** launch)
- **PR Review Contact:** `rbks-pr-team@amazon.com` (and your primary Ring Appstore contact) — include exact target publication date (`March 1, 2027`).
- **Active Submission Mode:** **Google Drive only** (`DEC-005`) unless Ring confirms the PC/NAS companion in writing before Feb 10. Swap lines for the PC/NAS variant are clearly marked below.
- **Storyboards & Captions:** Visual frames in `docs/design-boards/pine-v4-full/png/video-storyboard.png`; ready-to-upload `.srt` files in `docs/design-boards/pine-v4-full/` (`everkeep-video-drive-only.srt`, `everkeep-video-30s-drive-only.srt`, `everkeep-video.srt`, `everkeep-video-30s.srt`). The storyboard pictures only plan the shots. They show sample photos and older screen designs, so film the live app and do not edit the pictures into the video.

---

## 1. Ring Marketing Guidelines & Device Imagery Checklist (`marketing-guidelines.md`)

Check every single box before exporting or emailing `rbks-pr-team@amazon.com`:

### Ring Appstore Badge Rules
- [ ] Download official unmodified badge ZIP: `https://m.media-amazon.com/images/G/01/AmazonKey/2026/RingAppstore3p/RingAppstore_Badge_US_EN.zip`
- [ ] Place **one** badge in the **opening frame** (0:00–0:05) and **one** in the **closing frame** (0:42–0:48 / 0:28–0:30) ONLY.
- [ ] Keep badge subordinate to Everkeep's headline/visual (never the dominant artwork).
- [ ] **Minimum width:** at least `100 px` (1x) or `200 px` (2x / 1080p) — target `240–280 px` wide on 1080p (`180–220 px` on 720p).
- [ ] **Clear margin:** at least **¼ of the badge's height** empty on all four sides.
- [ ] **Never** animate, rotate, tint, add drop shadows to, remove the outline from, or recreate the badge.

### Ring Device Imagery Rules
- [ ] **Option A (Real film):** Film your own real, unmodified Ring Video Doorbell on your own door/porch. The guideline names official product imagery or approved renders, so ask in the PR review whether your own footage is accepted; Option B is the fallback.
  - Zero human faces, zero visible house numbers, zero vehicle license plates, zero shipping label addresses, zero third-party smart-home hardware or competitor logos in frame.
  - Plain brown cardboard parcel with no Amazon/UPS/FedEx logo visible.
- [ ] **Saved clips carry Ring's overlay** (logo, device ID, app name, time). Do not remove or edit it. Film with a test device and check nothing private shows.
- [ ] **Option B (Official Renders):** If not filming a physical doorbell, use ONLY official, unmodified product imagery from **Ring Press Center** (`https://ring.com/press`). Never place another company's hardware in the same shot.

### Copy & Claims Rules
- [ ] Use **`Available in the Ring Appstore`** (`"in"`, never `"on"`), and always spell out **`Ring Appstore`**.
- [ ] Approved compatibility phrasing: `"Compatible with Ring cameras"`, `"Integrates with Ring devices"`, `"Available in the Ring Appstore"`.
- [ ] **Zero** implied partnership/endorsement (`"Powered with Ring"`, `"Built with Ring"`, `"Exclusive to Ring"`).
- [ ] **Zero** unsubstantiated superlatives (`"first"`, `"best"`, `"only"`) and zero banned claims (`"24/7"`, `"guaranteed"`, `"never lose a clip"`, `"court-ready"`, `"tamper-proof"`, `"forever"`).
- [ ] **Zero negative caveat wall on Shot 6:** Price frame shows ONLY `$2.99 per camera, per month` + `Cancel any time. Keep your files.` (Required limits stay in the Ring Appstore 500-char listing description and in-app settings.)

---

## 2. One-Session 15-Minute Filming & Capture Plan

You can record all raw footage for both cuts in a single **15-minute session**:

| Block | Minutes | What You Record | Tips |
|---|---:|---|---|
| **1. Prep** | 0–3 | Clean browser profile (no bookmarks bar, no extensions), Everkeep open on a real US test account with 2–3 cameras (`Front Door`, `Driveway`, `Backyard`), a few saved clips, one incident folder, clean Google Drive folder `Everkeep`, Do Not Disturb ON | Set browser zoom to `100%`; hide personal email/address; check that the header shows `Saving new clips`. Needs `main` at `0921a6c` or later deployed |
| **2. Doorstep B-Roll** | 3–6 | Phone on tripod (horizontal `1920×1080`, 30fps): set down plain brown parcel by your real Ring doorbell and press the button (2 takes, 8 seconds each) | Natural daylight; frame tightly on hand + parcel + doorbell so no house number or street plates appear |
| **3. Screen Captures** | 6–11 | Record 4 short clips at `1920×1080`, 30fps (OBS / macOS QuickTime / Windows Clipchamp):<br>1. A new Front Door clip appearing in `/clips` under today (header `Saving new clips`)<br>2. Opening the plain `.mp4` in Google Drive (`Everkeep/Front Door/<date>/...`) and playing 3 seconds<br>3. Scrolling the dated day folders in Google Drive (a new account has nothing past 180 days yet; never fake dates)<br>4. Opening an Incident (`/incidents/...`), clicking **Download case bundle (ZIP)**, then **Download case summary (PDF)** and opening it | Pause 1 second before and after each click so edits stay calm and steady |
| **4. Voiceover** | 11–15 | Quiet room, phone voice memo or USB mic 6 inches away: read the 48s script twice at a calm, unhurried pace (~110 words/min) | Smile slightly, drop pitch cleanly on periods, pause half a beat between shots |

---

## 3. Exact Screen-Recording & Export Encoding Settings

### Master Recording Settings
*(On macOS or Linux, replace `NUL` in the export command below with `/dev/null`.)*
- **Resolution & Frame Rate:** `1920×1080` (16:9), constant `30 fps` (avoid variable frame rate so captions stay locked).
- **Cursor & UI:** Clean OS cursor, zero desktop notifications, `1280×720` or `1440×900` browser window centered cleanly on an ivory/deep-pine backdrop if framing desktop + phone side-by-side.
- **Audio (48s PR Cut):** Mono or stereo AAC, `48 kHz`, `128 kbps`, normalized to `-16 LUFS` (warm voiceover, optional ultra-subtle acoustic bed at `-34 LUFS` or clean voice-only).
- **Audio (30s Listing Cut):** Works **100% muted** with bold Pine v4 on-screen titles; optional clean voiceover track included.

### Exact `ffmpeg` Export Commands

**1) 30-Second Ring Appstore Listing Cut (Strict Spec: MP4, ≥ 720p, ≤ 30.0s, ≤ 5.0 MB):**
```bash
# Two-pass H.264 encode targeting ~4.3 MB total (leaves safe headroom under Ring's 5.0 MB cap)
ffmpeg -y -i everkeep-30s-master.mov -t 30 -vf "scale=1280:720:flags=lanczos,fps=30" \
  -c:v libx264 -preset slow -profile:v high -pix_fmt yuv420p -b:v 1080k -maxrate 1250k -bufsize 2160k \
  -pass 1 -an -f mp4 NUL && \
ffmpeg -y -i everkeep-30s-master.mov -t 30 -vf "scale=1280:720:flags=lanczos,fps=30" \
  -c:v libx264 -preset slow -profile:v high -pix_fmt yuv420p -b:v 1080k -maxrate 1250k -bufsize 2160k \
  -pass 2 -c:a aac -b:a 96k -movflags +faststart everkeep-listing-30s.mp4
```
*(Verify output size before uploading: must be `< 5,000,000` bytes and duration `<= 30.00` seconds.)*

**2) 48-Second PR / Launch Cut (1080p Master for Ring PR Review & Social/YouTube):**
```bash
ffmpeg -y -i everkeep-48s-master.mov -vf "scale=1920:1080:flags=lanczos,fps=30" \
  -c:v libx264 -preset slow -profile:v high -pix_fmt yuv420p -crf 18 \
  -c:a aac -b:a 160k -movflags +faststart everkeep-pr-48s.mp4
```

---

## 4. 48-Second PR & Launch Cut — Second-by-Second Script

**Active Default: Google Drive Only (`DEC-005`, ~85 spoken words).** Caption file: `docs/design-boards/pine-v4-full/everkeep-video-drive-only.srt`.

| Time | Shot & Visual Action | On-Screen Title (Pine v4) | Spoken Voiceover (Drive-Only Default) |
|---|---|---|---|
| **0:00–0:05** | Real Ring doorbell at porch; hand sets down plain brown parcel and presses doorbell. Official **Ring Appstore badge** sits calmly in lower-right corner (static, unmodified). | `Own your footage.` | *"It happened at your door. The footage should be yours."* |
| **0:05–0:13** | Cut to the live Everkeep `/clips` screen: header shows `Saving new clips` with the `Google Drive` pill, and the new Front Door clip is in today's list. *(PC/NAS swap if Ring approves Q#1: show the `PC or NAS` and `Google Drive` pills.)* | `Saves itself.` | *"Everkeep saves new clips by itself, straight to your own Google Drive."*<br>*(PC/NAS swap: "Everkeep saves new clips by itself. To your own PC, and your Google Drive.")* |
| **0:13–0:19** | Open `Google Drive / Everkeep / Front Door` folder, double-click the `.mp4` file; it plays immediately in the native player. *(PC/NAS swap: open `D:\Everkeep\` local folder.)* | `Plain video files.` | *"They're plain video files. Open them anywhere, with or without us."* |
| **0:19–0:26** | Scroll the Drive `Everkeep / Front Door` folder of dated day folders, then open a saved clip. The headline is a title card; do not show invented old dates. | `Outlives 180 days.` | *"Ring keeps clips for up to 180 days. Yours stay as long as you want them."* |
| **0:26–0:36** | Open `Missing parcel` Incident: show 3-camera timeline with offline gap (`Garage offline`), click the golden **Download case bundle (ZIP)** button, then open the summary PDF. | `One tap. Whole case.` | *"Parcel gone? One tap gives you the clips, the timeline, and a clear summary, ready to share."* |
| **0:36–0:42** | Deep pine night sky with breathing aurora and crisp white moon. **ONLY the price and two short lines — zero negative caveat wall.** | `$2.99` / `per camera, per month` / `Cancel any time. Keep your files.` | *"Two ninety-nine per camera, per month. Cancel any time. Keep your files."* |
| **0:42–0:48** | Everkeep Pine v4 Aurora icon + wordmark + static unmodified **Ring Appstore badge** (with ≥ ¼-height clear margin). | `Everkeep` | *"Everkeep. Your footage, kept. Available in the Ring Appstore."* |

---

## 5. 30-Second Ring Appstore Listing Cut — Second-by-Second Shot List

**Designed to work 100% muted** with still screens and minimal motion so 720p stays razor-sharp under **5.0 MB**. Caption file: `docs/design-boards/pine-v4-full/everkeep-video-30s-drive-only.srt`.

| Time | On-Screen Headline (Large 96px+ Pine v4) | Visual Action (Drive-Only Default) |
|---|---|---|
| **0:00–0:04** | `Own your footage.` | Real Ring doorbell press + parcel drop + static Ring Appstore badge in corner |
| **0:04–0:09** | `Pick your cameras.` | Smooth cut to Ring Appstore linking handoff → Everkeep camera list (`Front Door`, `Driveway`, `Backyard`) |
| **0:09–0:14** | `Connect Google Drive.` *(PC/NAS swap: `Pick a home for your clips.`)* | One-tap Google Drive connect turns green *(PC/NAS swap: PC and Google Drive both turn green)* |
| **0:14–0:20** | `Saves itself.` | Front Door clip appears in `/clips` under today, header `Saving new clips` |
| **0:20–0:25** | `One tap. Whole case.` | Incident timeline + golden `Download case bundle (ZIP)` button → summary PDF preview |
| **0:25–0:28** | `$2.99 per camera, per month.` | Clean Pine aurora price card (`Cancel any time. Keep your files.`) — zero caveat wall |
| **0:28–0:30** | `Everkeep` | Pine v4 Aurora icon + wordmark + static Ring Appstore badge |

---

## 6. Submission Email Template for Ring PR Review (`rbks-pr-team@amazon.com`)

> **Subject:** Ring Appstore Launch Video PR Review — Everkeep (Target Launch: March 1, 2027)
>
> Hi Ring PR Team,
>
> We are submitting our 48-second launch video and 30-second Ring Appstore listing video for **Everkeep** (a Ring Appstore Challenge Phase 2 Finalist app) for PR review, ahead of our planned **March 1, 2027** launch.
>
> - **48s Launch / PR Cut:** `[link to everkeep-pr-48s.mp4]` (captions attached: `everkeep-video-drive-only.srt`)
> - **30s Appstore Listing Cut:** `[link to everkeep-listing-30s.mp4]` (720p, < 5 MB, captions attached)
> - **Compliance checks verified:** Official unmodified Ring Appstore badge appears in opening and closing frames only with required clear margins; all compatibility copy uses `"Available in the Ring Appstore"`; real unmodified Ring doorbell filmed cleanly with no third-party devices or personal data visible.
>
> Please let us know if any edits are needed.
>
> Thanks,
> `[Founder Name]` — `[Company legal name]`
