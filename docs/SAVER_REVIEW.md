# Local saver: delivery, policy 2.4 and proof

The app we submit to Ring includes saving to the owner's PC, Mac or NAS (DEC-005). This page states openly what the saver is, how it reaches the owner, how that compares with Ring's content policy, and what was seen working.

## What it is

A small separate program that the owner chooses to install. It signs in with a code typed on the Everkeep page, asks Everkeep for new clips and writes them as MP4 files in one folder. It holds a revocable Everkeep token, never a Ring or Google token. Google Drive works without it.

## Delivery and updates

| | Windows | Mac | NAS |
| --- | --- | --- | --- |
| **Download** | ZIP from `/ring/linked`, signed-in owners only | ZIP from `/ring/linked`, Apple Silicon or Intel | ZIP from `/ring/linked` |
| **Runtime** | Node.js inside the ZIP | Node.js inside the ZIP | Official Node.js image, fixed by SHA-256. The owner installs it first with `docker pull`. Compose has `pull_policy: never`. |
| **Code fetched by the saver** | None | None | None |
| **Updates** | Owner installs a newer ZIP | Owner installs a newer ZIP | Owner replaces the `app` folder and Compose file |
| **Starts by itself** | Task Scheduler, current user | `launchd`, current user | Docker restart policy |
| **Admin rights** | Not needed | Not needed | Whatever the NAS needs to run Docker |
| **Signed** | No | No, and not notarized | Not applicable |

On Windows, `Set up Everkeep.cmd` starts its own PowerShell script with `-ExecutionPolicy Bypass`. This applies to that one process. It does not change the computer's PowerShell policy.

## Ring content policy 2.4

The rule, "2.4 Software Requirements":

> Apps must:
> - Use only public APIs and run on currently shipping operating systems
> - Be self-contained in their bundles without downloading executable code
> - Not transmit viruses, malware, or code that disrupts normal operation

| Requirement | Result |
| --- | --- |
| Public APIs only | **Met.** Only Everkeep's server talks to Ring, through the documented partner API. The saver talks only to Everkeep. |
| Currently shipping systems | **Met by design.** Windows 11 was tried by hand. Windows, macOS and Linux containers run in CI. |
| Self-contained, no download of executable code | **Our reading: met, Ring decides.** Each saver runs only what is in its package, plus the image the NAS owner installs. We removed the automatic image download from the NAS package. |
| No harmful or disruptive code | **Met by design.** One folder, a disk reserve, no open network ports, and a remove command that keeps the clips. |

Policy 2.2 also says "No hidden features - all functionality must be disclosed and accessible for review". The listing and reviewer steps in the [submission pack](CERTIFICATION_SUBMISSION_PACK.md) therefore describe the saver and where to download it.

**Remaining risk:** Ring may see a separately installed program, or the Node.js image a NAS owner installs, as executable code downloaded outside the app's bundle.

**If Ring objects:** set `COMPANION_ENABLED=false`, restart the server and submit the Google Drive listing. Pairing, downloads and the PC or NAS choice disappear. Google Drive keeps working.

## What was seen working

Staging, 26 December 2026, commit `fb4c552`. The Ring camera and its clips were synthetic on every platform.

| Step | Windows 11 PC | NAS package | Mac |
| --- | --- | --- | --- |
| Download from the page | **Seen** | Package taken from the staging build | Not seen |
| Install and pair | **Seen**, with a copy that had no internet mark | **Seen** in Docker on the staging server | CI only, stand-in server |
| New clip arrives, identical file | **Seen**, about 20 seconds after the event | **Seen**, matching checksums | CI only, stand-in server |
| Catch-up after being off | **Seen** by stopping and starting the saver | Not tried | Not seen |
| Folder missing, then back | **Seen**. It paused, made no replacement folder and resumed. | Not tried | Not seen |
| Removed on the page, no more clips | **Seen** | Unpaired. No later clip was sent to check. | Not seen |
| Uninstall | **Seen**, nothing left behind | Project and folder deleted | CI only |

The NAS run used the package before `pull_policy: never` was added. CI covers the changed package on Intel and ARM.

**Not proven anywhere:** a real Ring camera, a computer that really sleeps, a real Synology or QNAP, a real owner's Mac, and an install that continues past a security warning.

## What an owner sees today

**Windows 11.** Opening the setup file from a download marked as coming from the internet shows a window titled "Open File - Security Warning":

> The publisher could not be verified. Are you sure you want to run this software?
>
> Publisher: **Unknown Publisher**
>
> This file does not have a valid digital signature that verifies its publisher. You should only run software from publishers you trust.

The buttons are Run and Cancel, with Cancel selected. We pressed Cancel and never continued past it. Other computers may show a different or stronger warning.

**Mac.** The package is neither signed nor notarized, so macOS may refuse to open it. We have not seen this on a real Mac.

Our instructions tell owners and reviewers to stop and contact us. They never explain how to get past a warning.

## Before customers install it

- [ ] Sign the Windows package, then repeat the marked download on a clean PC.
- [ ] Sign and notarize the Mac packages, then install on a real Mac.
- [ ] Install the NAS package on a real Synology or QNAP.
- [ ] Save a clip from a real Ring camera on each platform.
- [ ] Let a real computer sleep and wake, and check the catch-up.
