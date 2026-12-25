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
Needs Node.js 22.13 or later.

```bash
npm ci
npm run check   # lint, type check, tests, build
```

Copy `.env.example` to `.env` for local settings. Never commit real values.
