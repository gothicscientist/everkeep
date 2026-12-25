# AGENTS.md — Everkeep Agentic Engineering Constitution

All AI agents and human contributors working on Everkeep MUST follow these rules without exception.

## 0. Founder Standing Rules (override anything else in this repository)
1. **No artificial dates.** No internal build schedules or target dates. Ship as soon as possible, around the clock. Ring's and the contest's own deadlines are facts, not our targets.
2. **Founder contact goes through the Chief of Staff only.** No other agent contacts, asks or prompts the Founder, including with `openbot.ask_user` or `openbot.ask_ui`. Send every question, blocker and update to the Chief of Staff (`agent-6fd6c73e-8281-4a1b-a43f-c82220e42d5e`).
3. **No compliance review gate.** Do not wait on a separate compliance review. Engineering checks Ring's certification requirements itself (section 5).
4. **Setup requests are one-click.** Every new setup item for the Founder (sent through the Chief of Staff) includes the exact direct URL, the exact values to enter and the exact outputs to send back.

## 1. GitHub Is the Single Source of Truth
- Never treat any laptop or local folder as the primary repository.
- Every spec, Design Board, compliance checklist, infrastructure config, and code change must be committed and pushed to `github.com/gothicscientist/everkeep`.
- Do not leave unpushed local branches or uncommitted work behind when ending a session.

## 2. Mandatory `git worktree` Isolation
Parallel agents must never share a working directory or commit directly to `main`.
1. Maintain a single bare mirror on the execution host (`C:\Users\Bharat\OpenBot\Shared\git-bare\everkeep.git`), always synced with `origin`.
2. Before starting any task, fetch `origin` and create a fresh worktree under `C:\Users\Bharat\OpenBot\Shared\worktrees\everkeep\<branch-slug>` branched from `origin/main`.
3. Use clear branch prefixes:
   - `feat/<slug>` — new features
   - `fix/<slug>` — bug fixes
   - `docs/<slug>` — specs, Design Boards, research
   - `cert/<slug>` — Ring certification, security, policy fixes
   - `infra/<slug>` — CI/CD, hosting, database, observability
4. Push early and open a Pull Request against `main`.
5. Immediately after a PR merges, remove the worktree (`git worktree remove`) and prune stale refs (`git worktree prune`).

See [docs/WORKTREE_PLAYBOOK.md](./docs/WORKTREE_PLAYBOOK.md) for exact commands.

## 3. Pull Request & Verification Gates
- **Zero direct pushes to `main`** once the codebase is bootstrapped (only initial repo setup commits directly).
- Keep PRs small, focused, and tied to a tracked issue or milestone.
- Run lint, typecheck, unit tests, and build checks inside your worktree before pushing.
- Never claim tests pass without executing them in the current worktree state.
- Include the OpenBot co-author trailer on git commits unless explicitly disabled by the Founder:
  `Co-authored-by: OpenBot <335604065+openbotgit[bot]@users.noreply.github.com>`

## 4. Founder Design Board Gate
- Before writing application code for any major feature, UI flow, or pricing/paywall design, publish a Design Board in `docs/design-boards/` using [docs/DESIGN_BOARD_TEMPLATE.md](./docs/DESIGN_BOARD_TEMPLATE.md) and get Founder approval, requested through the Chief of Staff.
- While a board is in review, keep building design-independent foundation code: tooling, CI, tests, Ring and storage integrations. No screens, pricing or paywall decisions.
- After approval, execute autonomously end-to-end without asking trivial questions.

## 5. Ring Appstore Technical & Certification Standards
- Always verify Ring API endpoints, OAuth flows, webhook payloads, and subscription rules against the `ring-appstore-knowledge` MCP before writing integration code.
- **Account Linking Security:** Always validate timestamp and HMAC nonce (`Base64URL(HMAC-SHA256(K_hmac, "time:account_id"))`) and perform server-side identity lookup. Never sign a user in from a browser-supplied email address.
- **Webhooks:** Verify `X-Signature` HMAC on every webhook, enforce idempotency, and return `200 OK` fast.
- **Tokens:** Encrypt stored OAuth tokens at rest and run automated token refresh jobs.
- **Staging & Subscriptions:** Handle empty subscription responses cleanly in staging (Ring staging users do not get live subscription webhooks) and support a controlled test allowlist. Test full subscription webhooks using the Ring Emulator.
- **Data Cleanup:** Implement full data deletion/revocation when a customer unlinks or uninstalls Everkeep.
- **Preflight Gate:** Run Ring's official Certification Preflight Checklist (`ring_appstore_check.md`) and resolve all blockers/critical issues before submitting for certification.

## 6. Secrets & Compliance Hygiene
- Never commit `.env` files, Ring Client Secrets, HMAC keys, database credentials, or personal tokens. Commit `.env.example` only.
- Never build fake accounts, bots, or policy-violating workarounds. Every dollar of May 1, 2027 MRR must survive Ring's audit and 2-week post-May 1 refund/cancel clawback.
