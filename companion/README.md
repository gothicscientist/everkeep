# Everkeep PC & NAS Companion Saver

Saves your Ring clips as plain playable MP4 files directly into a folder on your Windows PC, Mac, Linux machine, or home NAS.

> Companion pairing is off by default. Set `COMPANION_ENABLED=true` to enable it.

## How it protects your folder and sign-in
- **Folder marker (`.everkeep`):** Everkeep writes a small marker file inside your chosen folder. If a USB drive is unplugged or a NAS share unmounts, Everkeep pauses instead of filling your system disk with copies in an empty mount folder.
- **Tells you when it stops:** Everkeep shows whether this computer works, is off, misses its folder, has a full disk or can't save to the folder or drive. The program sends one fixed word for that, never a path or file name. You get one email if nothing could be saved for three days and clips are waiting.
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

> **Not signed yet:** A download marked as coming from the internet showed **Open File - Security Warning** on Windows 11. Cancel if Windows warns. Do not offer it to customers before it carries a code-signing certificate.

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

## Option 2: Mac (no admin rights, nothing else to install)

Needs a Mac with Apple Silicon (`arm64`) or Intel (`x64`). Node.js is inside the package.

1. Double-click `Everkeep-<version>-macos-<arch>.zip` to unpack it, then open **Set up Everkeep.command**.
2. Choose where to save your clips.
3. Your Everkeep page opens. Type the code shown in Terminal.

Everkeep runs quietly in the background via a per-user `launchd` LaunchAgent, starts when you sign in, and restarts automatically if it stops unexpectedly. In your home `Applications/Everkeep` folder you have **Everkeep status.command**, **Set up Everkeep.command** (change folder or reconnect) and **Remove Everkeep.command** (your saved clips stay). To update, open **Set up Everkeep.command** from a newer package; the connection is kept.

| What | Where |
| --- | --- |
| Program | `~/Library/Application Support/Everkeep` |
| Connection (`0600`) and log (`companion.log`, at most 2 MB) | `~/.everkeep` (`0700`) |
| Background agent | `~/Library/LaunchAgents/com.everkeep.companion.plist` |
| Launchers | `~/Applications/Everkeep` |

> **Not signed or notarized yet:** macOS Gatekeeper may block an unsigned `.command` download. Stop if macOS warns or blocks it. Do not offer it to customers before signing and notarizing with an Apple Developer ID.

### Making the package
With the live address built in so customers never type it (`--arch arm64`, `x64`, or `all`):
```bash
npm ci
npm run build
node companion/macos/build-package.mjs --server "https://<everkeep-host>" --arch all
```
The zip and `.sha256` files go to `out/`. Node.js comes from nodejs.org at a fixed version and checksum (and is verified with `codesign --verify` when built on macOS).

`companion/test/macos.test.sh` builds both architectures and installs, crashes, updates, changes folders and removes the host-arch package on macOS against a stand-in server.

---

## Option 3: NAS (Synology, QNAP, Unraid, TrueNAS or any Linux with Docker)

Needs Docker and a 64-bit Intel, AMD or ARM processor. Nothing is built on the NAS.

1. Unpack `Everkeep-<version>-nas.zip` in a shared folder, with the NAS's own file manager.
2. Run the `docker pull` command in the packaged `Read me first.txt` on the NAS. It installs the exact official Node.js image needed for this release.
3. Start `docker-compose.yml` as a project with Docker Compose supporting `pull_policy: never`.
4. The container's log shows a page and a code. Type the code there.

Clips go to the `clips` folder. `Read me first.txt` in the package has the steps for each NAS, and how to update and remove it.

- **Runs as the customer.** User numbers differ per NAS, so the container starts as root with only the right to change user, and at once becomes the owner of the clips folder (of the config folder when the clips folder belongs to root). It then holds no rights beyond that user's, and the clips belong to the customer. It stays root only when both folders are root's. With `user:` in the Compose file it uses that user.
- **Closed otherwise:** read-only system, no new privileges, no open ports, no third-party packages.
- **Refuses to start** without `/clips` or `/config` from the NAS, where files would vanish with the container.

> **Not tried on a real Synology or QNAP yet.** CI runs the package in Docker on Intel and ARM.

### Making the package
```bash
npm ci
npm run build
node companion/nas/build-package.mjs --server "https://<everkeep-host>"
```
The zip and its SHA-256 file go to `out/`. The Node.js image is the official one, at a fixed version and checksum in `companion/nas/docker-compose.yml`. Install it from Docker Hub before starting the project. Compose refuses to fetch it automatically. On update, follow the new package instructions and keep both data folders.

`companion/test/container.test.sh` unpacks and runs the package against a stand-in server.

---

## Building all packages at once (with `manifest.json`)
After `npm ci` and `npm run build`, use a fresh output folder. Use the same Node version and inputs for repeatable hashes. Supply the public origin through `EVERKEEP_URL` or `--server`. The builder checks pinned runtime hashes on every host, Windows publisher signatures on Windows and Apple code signatures on macOS.
```bash
node companion/build-all.mjs --server "https://<everkeep-host>" --out out
node companion/build-all.mjs --verify-only --out out
```
The manifest lists `windows`, `macos-arm64`, `macos-x64` and `nas` in that order. For a partial build use `--targets nas,windows`. Verify the archive contents and checksum sidecars before publishing. Keep the folder read-only and deploy it with the matching public origin. A checksum detects damage. It does not replace code signing.

Point the server at that folder with `COMPANION_PACKAGES_DIR` (when `COMPANION_ENABLED=true`) to enable authenticated `GET /api/companion/packages` and `GET /api/companion/download/:platform`.

---

## Moving to a new folder on purpose
If you intentionally move to a brand-new empty folder (or replace a drive) while keeping the same pairing, pass `--new-folder` once (or set `EVERKEEP_NEW_FOLDER` to `"1"` for one start on a NAS) so Everkeep creates a new `.everkeep` marker there.

That is also how **Keep clips** tells a choice from a move. Everkeep writes down where the folder really is only when it is chosen: in setup, with another `--folder`, or with `--new-folder`. A folder that is somewhere else later (moved or renamed with a link at the old place, or moved on the NAS while the container runs) was moved by the owner. New clips are still saved there, but no old clip is removed until the folder is chosen again. Moved without a link, the folder is missing and Everkeep does nothing until it is back.
