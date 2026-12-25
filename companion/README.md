# Everkeep PC & NAS Companion Saver

Saves your Ring clips as plain playable MP4 files directly into a folder on your Windows PC, Mac, Linux machine, or home NAS.

> **Certification gate:** On the Everkeep server, companion pairing is **off by default** unless `COMPANION_ENABLED=true`. It stays off in any certified build until Ring confirms in writing that a separately installed companion program is allowed.

## How it protects your folder and sign-in
- **Folder marker (`.everkeep`):** Everkeep writes a small marker file inside your chosen folder. If a USB drive is unplugged or a NAS share unmounts, Everkeep pauses instead of filling your system disk with copies in an empty mount folder.
- **Disk safety reserve:** Everkeep stops saving when less than 500 MB remains free and resumes automatically once you free space.
- **Complete files only:** Downloads write to a hidden `.part` file, flush to disk (`fsync`), and rename only when finished. Files you edit yourself are never overwritten.
- **Windows token protection:** On Windows, the pairing token is sealed with Windows DPAPI (`CurrentUser`), so it cannot be reused on another user account or computer.
- **One instance per config folder:** Running a second copy against the same config folder exits immediately, and `status` queries the live running copy over a local pipe/socket.

---

## Option 1: Windows PC (no admin rights, nothing else to install)

Needs 64-bit Windows 10 or 11 on an Intel or AMD processor. Node.js is inside the package.

1. Unpack `Everkeep-<version>-windows-x64.zip` and open **Set up Everkeep**.
2. Choose where to save your clips.
3. Your Everkeep page opens. Type the code from the window there.

Everkeep then runs without a window, starts by itself at sign-in, and starts again within 15 minutes if it ever ends. The Start menu has **Everkeep status**, **Set up Everkeep** (another folder, or connect again) and **Remove Everkeep** (your saved clips stay). To update, open **Set up Everkeep** from a newer package; the connection is kept.

| What | Where |
| --- | --- |
| Program | `%LOCALAPPDATA%\Programs\Everkeep` |
| Connection and log (`companion.log`, at most 2 MB) | `%USERPROFILE%\.everkeep` |
| Background task | Task Scheduler, `Everkeep Companion` |

> **Not signed yet:** Windows SmartScreen may warn about the download. Do not offer it to customers before it carries a code-signing certificate.

### Making the package
On Windows, with the live address built in so that customers never type it:
```powershell
npm ci
npm run build
powershell -ExecutionPolicy Bypass -File .\companion\windows\build-package.ps1 -Server "https://<everkeep-host>"
```
The zip and its SHA-256 file go to `out/`. Node.js comes from nodejs.org at a fixed version, and must match a fixed checksum and carry its publisher's signature.

`companion/test/windows.test.ps1` builds the package, then installs, updates and removes it against a stand-in server. It uses its own names, so it does not touch an installed Everkeep.

### From source
With Node.js 22.16 or newer, after `npm ci` and `npm run build`:
```powershell
npm run companion -- pair --server https://<everkeep-host> --folder "D:\Ring Clips" --name "Home PC"
powershell -ExecutionPolicy Bypass -File .\companion\windows\install-task.ps1 `
  -Server "https://<everkeep-host>" -Folder "D:\Ring Clips" -Name "Home PC" -StartNow
npm run companion -- status
powershell -ExecutionPolicy Bypass -File .\companion\windows\uninstall-task.ps1
```

---

## Option 2: NAS / Linux / Docker (Synology, QNAP, Unraid, TrueNAS, Linux)

The container image contains only the compiled companion JavaScript (zero third-party runtime packages), runs as non-root (`uid 1000`), runs with a read-only root filesystem, and **refuses to start** if `/clips` or `/config` is not mounted from your NAS.

1. Create two folders on your NAS (owned by `uid 1000` or writable by it), for example `./config` and `/volume1/ring-clips`.
2. Start with Docker Compose from the `companion/` folder:
   ```bash
   cd companion
   EVERKEEP_SERVER="https://<everkeep-host>" \
   EVERKEEP_NAME="Home NAS" \
   EVERKEEP_CONFIG_DIR="./config" \
   EVERKEEP_CLIPS_DIR="/volume1/ring-clips" \
   docker compose up -d --build
   ```
3. View the pairing code in the container logs:
   ```bash
   docker compose logs -f
   ```
   Enter the code on your Everkeep **Cameras** page (`/ring/linked`).
4. Check status anytime:
   ```bash
   docker compose exec everkeep-companion node dist/companion/main.js status
   ```

---

## Moving to a new folder on purpose
If you intentionally move to a brand-new empty folder (or replace a drive) while keeping the same pairing, pass `--new-folder` once (or set `EVERKEEP_NEW_FOLDER=1` once in Docker) so Everkeep creates a new `.everkeep` marker there.
