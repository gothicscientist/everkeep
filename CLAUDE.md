# CLAUDE.md

Read and follow [AGENTS.md](./AGENTS.md) and [docs/WORKTREE_PLAYBOOK.md](./docs/WORKTREE_PLAYBOOK.md) before making any changes in this repository.

Key non-negotiables:
- GitHub (`gothicscientist/everkeep`) is the single source of truth.
- Always work in an isolated `git worktree` off `origin/main` — never directly on `main`.
- Always verify Ring API and certification requirements via the `ring-appstore-knowledge` MCP.
- Never commit secrets or claim verification without running tests.
