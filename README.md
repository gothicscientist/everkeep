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
Saves clips to a folder on the customer's own computer. It is off on the server unless
`COMPANION_ENABLED=true`, and must stay off in the certified app until Ring confirms it is allowed.

```bash
npm run build
npm run companion -- pair --server https://<everkeep address> --folder <where to save>
npm run companion -- run
```

`pair` shows a code that the signed-in customer types on their cameras page. The sign-in token is
kept in `~/.everkeep` (set `EVERKEEP_COMPANION_DIR` to move it). There is no installer or Docker
image yet.
