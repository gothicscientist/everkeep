# Everkeep

Privacy-first Ring video documentation, automated backup, and incident management platform built for the Ring Appstore Challenge ($250,000 Grand Prize).

## Operating Model
- **Source of Truth:** This private GitHub repository (`gothicscientist/everkeep`). Nothing lives solely on a local machine.
- **Agentic Workflow:** Strict `git worktree` isolation, PR-only merges to `main`, automated CI, and Founder Design Boards before building features.
- **Target:** ASAP MVP -> Early Ring Certification -> Beta Rollout -> March 1 Launch -> Maximum Audit-Proof May 1, 2027 MRR.

## Key Documents
- [AGENTS.md](./AGENTS.md) — Engineering standards, worktree rules, PR gates, and Ring security rules for all AI agents
- [docs/WORKTREE_PLAYBOOK.md](./docs/WORKTREE_PLAYBOOK.md) — Exact commands for bare-mirror + `git worktree` development
- [docs/CHARTER.md](./docs/CHARTER.md) — Contest rules, positioning, hard-paywall strategy, budget, and milestones
- [docs/DESIGN_BOARD_TEMPLATE.md](./docs/DESIGN_BOARD_TEMPLATE.md) — Founder approval template required before major builds

## Development
Needs Node.js 22.16 or later.

```bash
npm ci
npm run check   # lint, type check, tests, build
```

Copy `.env.example` to `.env` for local settings. Never commit real values.

## Running it
- [deploy/README.md](./deploy/README.md): the AWS server, releases, backups and restoring
- [docs/RING_EMULATOR.md](./docs/RING_EMULATOR.md): `npm run smoke:ring` and the Ring Emulator

`/healthz` says that the process answers. `/readyz` says that it can take customers, or why not.

## PC and NAS program
The submission includes Google Drive and the [local saver](docs/SAVER_REVIEW.md) for Windows, Mac and NAS.
Set `COMPANION_ENABLED=true` and [publish the packages](deploy/README.md#saver-downloads-and-smoke-checks). Set it to `false` for Drive only if Ring objects.

```bash
npm run build
npm run companion -- start --server https://<everkeep address> --folder <where to save>
npm run companion -- status
```

`start` pairs automatically when needed and prints a code that the signed-in customer types on
their cameras page. Settings live in `~/.everkeep` (set `EVERKEEP_COMPANION_DIR` to move them),
with Windows DPAPI protection on Windows and strict `0700`/`0600` permissions on macOS/Linux. See
[companion/README.md](./companion/README.md) for the Windows package (`companion/windows/`),
macOS package (`companion/macos/`), and NAS package (`companion/nas/`).
