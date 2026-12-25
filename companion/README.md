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

## Option 1: Windows PC (auto-start at sign-in, no admin needed)

Requires Node.js 22.16 or newer.

1. Build once:
   ```powershell
   npm ci
   npm run build
   ```
2. Pair once in your terminal so you can see the pairing code:
   ```powershell
   npm run companion -- start --server https://<everkeep-host> --folder "D:\Ring Clips" --name "Home PC"
   ```
   Open your Everkeep **Cameras** page (`/ring/linked`), enter the code shown in the terminal, and wait for `Saving new clips in ...`. Then press `Ctrl+C`.
3. Install the per-user background task (starts automatically when you sign in to Windows):
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\companion\windows\install-task.ps1 `
     -Server "https://<everkeep-host>" `
     -Folder "D:\Ring Clips" `
     -Name "Home PC" `
     -StartNow
   ```
4. Check status anytime:
   ```powershell
   npm run companion -- status
   ```
5. Remove the background task (saved clips stay untouched):
   ```powershell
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
