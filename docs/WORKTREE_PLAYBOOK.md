# Git Worktree Playbook (Agentic Development)

This playbook enforces remote-first GitHub development with zero working-tree collisions across parallel agents.

## Directory Layout (Execution Host Only)
- **Bare mirror:** `C:\Users\Bharat\OpenBot\Shared\git-bare\everkeep.git`
- **Active worktrees:** `C:\Users\Bharat\OpenBot\Shared\worktrees\everkeep\<branch-slug>`

Never create the primary repo on the Founder's laptop. Everything syncs to `https://github.com/gothicscientist/everkeep.git`.

## 1. One-Time Bare Mirror Setup (PowerShell)
```powershell
New-Item -ItemType Directory -Force -Path "C:\Users\Bharat\OpenBot\Shared\git-bare" | Out-Null
New-Item -ItemType Directory -Force -Path "C:\Users\Bharat\OpenBot\Shared\worktrees\everkeep" | Out-Null
git clone --bare https://github.com/gothicscientist/everkeep.git "C:\Users\Bharat\OpenBot\Shared\git-bare\everkeep.git"
git -C "C:\Users\Bharat\OpenBot\Shared\git-bare\everkeep.git" config remote.origin.fetch "+refs/heads/*:refs/remotes/origin/*"
git -C "C:\Users\Bharat\OpenBot\Shared\git-bare\everkeep.git" fetch origin --prune
```

## 2. Start a Task in an Isolated Worktree (PowerShell)
```powershell
$bare = "C:\Users\Bharat\OpenBot\Shared\git-bare\everkeep.git"
$slug = "feat-ring-oauth"
$branch = "feat/ring-oauth"
$wt = "C:\Users\Bharat\OpenBot\Shared\worktrees\everkeep\$slug"

git -C $bare fetch origin --prune
git -C $bare worktree add -b $branch $wt origin/main
```

## 3. Work, Verify, Commit, Push & Open PR
```powershell
Set-Location $wt
# Run lint, typecheck, and tests before committing
git status
git add -A
git commit -m "feat: implement Ring OAuth token exchange`n`nCo-authored-by: OpenBot <335604065+openbotgit[bot]@users.noreply.github.com>"
git push -u origin $branch
```
Then open a Pull Request against `main` via GitHub MCP (`create_pull_request`) or `gh pr create`.

## 4. Rebase on Latest `origin/main` (If Needed)
```powershell
git -C $wt fetch origin main
git -C $wt rebase origin/main
git -C $wt push --force-with-lease
```

## 5. Clean Up Immediately After PR Merge
```powershell
$bare = "C:\Users\Bharat\OpenBot\Shared\git-bare\everkeep.git"
$wt = "C:\Users\Bharat\OpenBot\Shared\worktrees\everkeep\$slug"

git -C $bare worktree remove $wt --force
git -C $bare worktree prune
git -C $bare branch -D $branch
```
