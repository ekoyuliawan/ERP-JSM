# Engineering Workflow

Every change travels the skills' **main flow** (`/ask-matt` maps it). The skills hold the method; this file holds the route and the few things this repo adds around them.

The skills are installed once, globally, in `~/.agents/skills` (linked into `~/.claude/skills`), so every harness and every repo shares them; this repo holds only their configuration (`docs/agents/` and the `## Agent skills` block in `CLAUDE.md`). Update them with `npx skills update -g -y`. Don't install a project copy of the same skills: Claude Code would still load the global one for `/implement`, other harnesses would list both, and the two drift apart.

## Route by situation

- **New feature or Slice**: `/grill-with-docs` → `/to-spec` (a GitHub issue) → `/to-tickets` (sub-issues with blocking edges), in one unbroken session.
  - A question only runnable code can settle (a state model, a UI to look at): `/handoff` out, `/prototype` in a fresh session, `/handoff` back, then carry on.
  - Facts to gather from docs or standards (a tax rule, an API): `/research` in the background, then bring its file into the grilling.
- **A module too big and foggy for one grilling** (e.g. `procurement` or `inventory` from nothing): `/wayfinder`, then join the main flow at `/to-spec` once the map clears.
- **A ticket**: the user runs `/implement #N` in a fresh session. Tickets of one spec that don't block each other may share one run (`/implement #N #M`): one commit per ticket, seams confirmed once for all, one PR. Asked in other words ("kerjakan #N"), read `~/.agents/skills/implement/SKILL.md` and follow it the same way, with the repo additions below.
- **"PR #N sudah dimerge, lanjutkan"** in a session that already built a ticket: hand over (step 4 below) instead of starting the next ticket here.
- **A bug or flaky test**: `/diagnosing-bugs` until one command goes **red** on it, then fix it as a ticket.
- **An issue that arrived raw** (a bug report or request nobody grilled): `/triage`. Never triage tickets `/to-tickets` filed; they are agent-ready already.
- **A Slice's last ticket merged**: `/retro` over the Slice's sessions (start by checking the previous retro's incidents stayed fixed), then `/improve-codebase-architecture` on the modules the Slice touched, before `/grill-with-docs` for the next Slice. A ticket that went sideways gets `/retro` in its own session first.

`/implement-spec` is not used here: its parallel implementers can't stop to confirm seams with the user, which is the check Slice 3 lacked.

## Repo additions to `/implement`

- **Branch**: `git fetch origin && git switch -c <branch> origin/main`, then claim the ticket (`docs/agents/issue-tracker.md`, **Claim a ticket**). The SessionStart hook prints how HEAD stands against `origin/main`.
- **Seams** for `/tdd`: backend, the HTTP API in `internal/platform/httpserver` and a module's public `Service`; frontend, a page through `renderApp` with MSW. Confirm them with the user before the first test.
- **Red first**: a test that comes in with its behaviour is seen **red** before the code that turns it green. A test that passes on its first run proves nothing until the behaviour it covers is switched off and the test goes red; the PR's Evidence shows that red. Switch it off with `scripts/red.sh` (usage in its header), which always restores the file. A guarantee the user agreed, when confirming seams, to hold by shape rather than by a test (e.g. a function that only receives a snapshot's queries, #106) has no red: Evidence names it as held by shape, agreed at the seams.
- **Replaced tests**: a test deleted, trimmed or rewritten is done when every assertion it made is accounted for: the test that now holds it, or why it is dropped or changed. A scenario covered elsewhere does not cover the assertions beside it (#84 lost seven that way). Write that table to `.scratch/replaced-tests.md` before `/code-review` and hand it to both reviewers, who check it against the diff; `/pr` copies it into the PR body.
- **Full suite**: `scripts/verify.sh`; on failure, read `.verify.log` (its whole output) rather than a filtered copy. Commit messages end with `Closes #N` (one per ticket). `/code-review` uses `origin/main` as the fixed point.

After `/implement` has committed its review fixes:

1. **Verify the commits.** Run `scripts/verify.sh` on the clean tree; for a ticket that calls for the `tests-reviewed` label, `TESTS_REVIEWED=1 scripts/verify.sh`, as CI runs it once the label is on. **Done when it exits 0, generated-code check and tests gate included.**
2. **Open the PR with `/pr`**, with the review summary and a red → green run in Evidence. **Done when the PR URL is printed.**
3. **Hand CI to a watcher.** Where the harness offers PR auto-fix (the Claude desktop app), turn it on for the PR and report the checks as they stand. Elsewhere, `gh pr checks <N> --watch` (jobs in `.github/workflows/`) and report the result, never a pending one. **Done when auto-fix is on or every check has passed or failed.**
4. **Hand over the next step.** Run the **Spec frontier** query (`docs/agents/issue-tracker.md`) on the ticket's spec, and recommend the first case that applies:
   - this ticket went sideways (rework, a reverted approach, a red that took long to explain): `/retro` now, in this session, before `/clear`;
   - the frontier has a ticket: `/implement #M` in a new session, once this PR is merged if `#M` builds on it;
   - every open ticket is blocked: name the open PR each waits on, to merge first;
   - no open ticket remains: close the spec with a comment, then the **Slice's last ticket merged** route above.

   **Done when one next step is stated with the command that starts it.**

## Why

Slice 3 (#55–#58) was built code-first in sessions that ran unrelated tickets one after another and compacted up to eight times, until the workflow was lost from context. A human-started `/implement` keeps each run inside a fresh context, and the checks in `scripts/verify.sh` and CI hold what prose alone did not. Related tickets of one spec, run together (#81–#83 in PR #86), stayed in one context without compaction, so the user may pass them to one run.
