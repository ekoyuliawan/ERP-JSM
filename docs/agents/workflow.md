# Engineering Workflow

Every change travels the skills' **main flow** (`/ask-matt` maps it). The skills hold the method; this file holds the route and the few things this repo adds around them.

## Route by situation

- **New feature or Slice**: `/grill-with-docs` → `/to-spec` (a GitHub issue) → `/to-tickets` (sub-issues with blocking edges), in one unbroken session.
- **A ticket**: the user runs `/implement #N` in a fresh session, one ticket per session. Asked in other words ("kerjakan #N"), read `.claude/skills/implement/SKILL.md` and follow it the same way, with the repo additions below.
- **"PR #N sudah dimerge, lanjutkan"** in a session that already built a ticket: hand over (step 4 below) instead of starting the next ticket here.
- **A bug or flaky test**: `/diagnosing-bugs` until one command goes **red** on it, then fix it as a ticket.
- **A Slice's last ticket merged**: `/retro` over the Slice's sessions (start by checking the previous retro's incidents stayed fixed), then `/improve-codebase-architecture` on the modules the Slice touched, before `/grill-with-docs` for the next Slice. A ticket that went sideways gets `/retro` in its own session first.

## Repo additions to `/implement`

- **Branch**: `git fetch origin && git switch -c <branch> origin/main`. The SessionStart hook prints how HEAD stands against `origin/main`.
- **Seams** for `/tdd`: backend, the HTTP API in `internal/platform/httpserver` and a module's public `Service`; frontend, a page through `renderApp` with MSW. Confirm them with the user before the first test.
- **Full suite**: `scripts/verify.sh`. Commit messages end with `Closes #N`. `/code-review` uses `origin/main` as the fixed point.

After `/implement` has committed its review fixes:

1. **Verify the commits.** Run `scripts/verify.sh` on the clean tree. **Done when it exits 0, generated-code check and tests gate included.**
2. **Open the PR with `/pr`**, with the review summary and a red → green run in Evidence. **Done when the PR URL is printed.**
3. **Watch CI.** `gh pr checks <N> --watch` (jobs in `.github/workflows/`). **Done when every check has passed or failed; report that result, never a pending one.**
4. **Hand over.** Name the next unblocked ticket and ask the user to run `/implement #M` in a new session. **Done when the ticket number and the new-session step are stated.**

## Why

Slice 3 (#55–#58) was built code-first in sessions that ran several tickets and compacted up to eight times, until the workflow was lost from context. A human-started `/implement` per ticket keeps each run inside a fresh context, and the checks in `scripts/verify.sh` and CI hold what prose alone did not.
