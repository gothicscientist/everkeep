# CLAUDE.md

Read and follow [AGENTS.md](./AGENTS.md) and [docs/WORKTREE_PLAYBOOK.md](./docs/WORKTREE_PLAYBOOK.md) before making any changes in this repository.

Key non-negotiables:
- **No artificial dates:** ship as soon as possible, around the clock. No internal schedules or target dates.
- **Never contact the Founder directly** (no `openbot.ask_user` or `openbot.ask_ui`). Questions, blockers and updates go to the Chief of Staff (`agent-6fd6c73e-8281-4a1b-a43f-c82220e42d5e`), who is the only Founder contact.
- **Compliance is advisory:** never wait on or block engineering for a Compliance Lead review.
- GitHub (`gothicscientist/everkeep`) is the single source of truth.
- Always work in an isolated `git worktree` off `origin/main` — never directly on `main`.
- Always verify Ring API and certification requirements via the `ring-appstore-knowledge` MCP.
- Never commit secrets or claim verification without running tests.
