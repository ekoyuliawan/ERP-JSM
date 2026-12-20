# Engineering Workflow

Every change travels the skills' **main flow** (`/ask-matt` maps it). The skills hold the method; this file holds the route and the few things this repo adds around them.

The skills are installed once, globally, in `~/.agents/skills` (linked into `~/.claude/skills`), so every harness and every repo shares them; this repo holds only their configuration (`docs/agents/` and the `## Agent skills` block in `CLAUDE.md`). Update them with `npx skills update -g -y`. Don't install a project copy of the same skills: Claude Code would still load the global one for `/implement`, other harnesses would list both, and the two drift apart.

## Route by situation

- **New feature or Slice**: `/grill-with-docs` → `/to-spec` (a GitHub issue) → `/to-tickets` (sub-issues with blocking edges), in one unbroken session. `/to-tickets` adds a blocking edge between two tickets that would edit the same hand-written file, even with no logical dependency (see **Parallel tickets**), so the Spec frontier never offers both at once. The user types `/to-spec` and `/to-tickets` (the agent cannot invoke them): end the grill by asking for `/to-spec`, and the published spec by asking for `/to-tickets #N`.
  - A question only runnable code can settle (a state model, a UI to look at): `/handoff` out, `/prototype` in a fresh session, `/handoff` back, then carry on.
  - Facts to gather from docs or standards (a tax rule, an API): `/research` in the background, then bring its file into the grilling.
- **A module too big and foggy for one grilling** (e.g. `procurement` or `inventory` from nothing): `/wayfinder`, then join the main flow at `/to-spec` once the map clears.
- **A ticket**: the user runs `/implement #N` in a fresh session, one ticket per run. A single ticket already peaks at 230–340k tokens of context, so a second one tips the run into compaction. If the user passes several (`/implement #N #M`), name that risk once and do as they choose: one commit per ticket, seams confirmed once for all, one PR. Asked in other words ("kerjakan #N"), read `~/.agents/skills/implement/SKILL.md` and follow it the same way, with the repo additions below.
- **"PR #N sudah dimerge, lanjutkan"** in a session that already built a ticket: hand over (step 4 below) instead of starting the next ticket here.
- **A bug or flaky test**: `/diagnosing-bugs` until one command goes **red** on it, then fix it as a ticket.
- **An issue that arrived raw** (a bug report or request nobody grilled): `/triage`. Never triage tickets `/to-tickets` filed; they are agent-ready already.
- **A Slice's last ticket merged**: `/retro` over the Slice's sessions (start by checking the previous retro's incidents stayed fixed), then `/improve-codebase-architecture` on the modules the Slice touched, before `/grill-with-docs` for the next Slice. A ticket that went sideways gets `/retro` in its own session first.

`/implement-spec` is not used here: its parallel implementers can't stop to confirm seams with the user, which is the check Slice 3 lacked.

## Repo additions to `/implement`

- **Branch**: a worktree of its own, because parallel sessions share the main checkout and a `git switch` there moves their HEAD (#135, #136): `git fetch origin && git worktree add ../ERP-JSM-<N> -b <branch> origin/main`, then work from that folder and start `npm ci` in its `frontend/` in the background (`node_modules` and `.scratch` are git-ignored, so they do not travel). Claim the ticket (`docs/agents/issue-tracker.md`, **Claim a ticket**) and run `scripts/ticket-spec.sh <N>` there: it saves the spec to `.scratch/spec.md` and prints the ticket and the spec's section headings. The main checkout stays on `main` and takes no commit; the SessionStart hook fast-forwards it (`git merge --ff-only origin/main`, only when clean) so its docs and scripts are current, and prints how HEAD stands against `origin/main`.
- **A new Source Document** (a ticket that adds one, e.g. Customer Payment): `docs/agents/new-source-document.md` lists every file to touch; read it before exploring.
- **A new Account Mapping** (a ticket that adds a code, e.g. `SALES_DISCOUNT`): `docs/agents/new-account-mapping.md` lists every file to touch; read it before exploring.
- **Seams** for `/tdd`: backend, the HTTP API in `internal/platform/httpserver` and a module's public `Service`; frontend, a page through `renderApp` with MSW. Confirm them with the user before the first test.
- **Red first**: a test that comes in with its behaviour is seen **red** before the code that turns it green. A test that passes on its first run proves nothing until the behaviour it covers is switched off and the test goes red; the PR's Evidence shows that red. Switch it off with `scripts/red.sh` (usage in its header), which always restores the file. A guarantee the user agreed, when confirming seams, to hold by shape rather than by a test (e.g. a function that only receives a snapshot's queries, #106) has no red: Evidence names it as held by shape, agreed at the seams.
- **Replaced tests**: a test deleted, trimmed or rewritten is done when every assertion it made is accounted for: the test that now holds it, or why it is dropped or changed. A scenario covered elsewhere does not cover the assertions beside it (#84 lost seven that way). Write that table to `.scratch/replaced-tests.md` before `/code-review` and hand it to both reviewers, who check it against the diff; `/pr` copies it into the PR body.
- **UI/UX**: a ticket that adds or changes a frontend page uses the `ui-ux-pro-max` skill (installed globally) for layout, form flow, states, and accessibility, inside three limits: components and tokens stay Ant Design v6; on-screen text uses the GLOSSARY's Label UI; the shared frontend modules (document lifecycle, lined document form, document list, master record) are reused, never restyled per page. Where its advice clashes with these limits, the limits win.
- **Full suite**: `scripts/verify.sh`, started in the background (the harness reports when it ends; a `sleep` loop only re-reads the whole context each turn). On failure, read `.verify.log` (its whole output) rather than a filtered copy. A stage that failed on a flake (`scripts/verify.sh generated`, `gate`, `backend`, `frontend`) repeats alone; the run that ends the ticket is the whole `scripts/verify.sh`. Commit messages end with `Closes #N` (one per ticket). `/code-review` uses `origin/main` as the fixed point, and hands the reviewers the diff without generated files (`git diff --merge-base origin/main -- . ':(exclude)*.gen.go' ':(exclude)*.sql.go' ':(exclude)frontend/src/lib/api/schema.d.ts'`): `scripts/check-generated.sh` already holds them.
- **Merging `origin/main`** (a PR conflicts when a parallel ticket merged first; tickets of one Slice share `api/openapi.yaml`, `messages.ts`, `queryKeys.ts`, `router.tsx`, `AppShell.tsx`, `GLOSSARY.md` and the migration folder):
  - Registry files (`messages.ts`, `queryKeys.ts`, `router.tsx`, `AppShell.tsx`, `test/auth.ts`, `GLOSSARY.md`): keep both sides' entries. Sources (`api/openapi.yaml`, `*.sql`): resolve by hand.
  - Generated files (`*.gen.go`, `*.sql.go`, `schema.d.ts`, `backend/internal/httpapi/gen/openapi.yaml`): `git checkout --theirs` them, then regenerate from the merged sources with `sqlc generate` and `go generate ./...` in `backend`, and `npm run gen:api` in `frontend`.
  - Migrations: `node scripts/check-migrations.mjs origin/main` after every merge; it names a version two branches took, and `verify.sh` and CI run it too.
  - Checks: a merge whose conflicts were only registry or generated files is **done when** `go build ./...`, `npm run typecheck` and `npm run lint` pass; push it and CI runs the suite. A conflict in logic, or a rule that changed under the ticket, gets the whole `scripts/verify.sh`.

After `/implement` has committed its review fixes:

1. **Verify the commits.** Run `scripts/verify.sh` on the clean tree; for a ticket that calls for the `tests-reviewed` label, `TESTS_REVIEWED=1 scripts/verify.sh`, as CI runs it once the label is on. **Done when it exits 0, generated-code check, migration numbers and tests gate included.**
2. **Open the PR with `/pr`**, with the review summary and a red → green run in Evidence. The `tests-reviewed` label is the user's to set, never the agent's: open the PR without it, and end the report by saying `tests-gate` stays red until the user sets it with `gh pr edit <N> --add-label tests-reviewed`. **Done when the PR URL is printed.**
3. **Hand CI to a watcher.** Where the harness offers PR auto-fix (the Claude desktop app), turn it on for the PR and report the checks as they stand. Elsewhere, `gh pr checks <N> --watch` (jobs in `.github/workflows/`) and report the result, never a pending one. **Done when auto-fix is on or every check has passed or failed.**
4. **Hand over the next step.** Run the **Spec frontier** query (`docs/agents/issue-tracker.md`) on the ticket's spec, and recommend the first case that applies:
   - this ticket went sideways (rework, a reverted approach, a red that took long to explain): `/retro` now, in this session, before `/clear`;
   - the frontier has a ticket: `/implement #M` in a new session, once this PR is merged if `#M` builds on it or collides with it (**Parallel tickets**);
   - every open ticket is blocked: name the open PR each waits on, to merge first;
   - no open ticket remains: close the spec with a comment, then the **Slice's last ticket merged** route above.

   **Done when one next step is stated with the command that starts it.**

## Parallel tickets

Two tickets run side by side only when they edit no common hand-written file; generated files merge cleanly once their sources do. Before recommending a ticket while another is open (claimed or in a PR), list both tickets' touch points (`docs/agents/new-source-document.md` for a Source Document) and compare. They **collide**, and run one after the other, when both:

- add a Source Document, a master or a page: they share the registries (`sourceDocuments.ts`, `queryKeys.ts`, `router.tsx`, `AppShell.tsx`, `messages.ts`, `test/auth.ts`, the generic test suites);
- change the same module's lifecycle, Posting or the same `Service` file;
- change the same GLOSSARY entry or ADR decision.

A collision is named in the recommendation with the shared files, and the second ticket waits for the first PR to merge. Two PRs that still conflict are merged one at a time: squash-merge the first, let the second's Auto-fix merge `origin/main`, then merge it once its checks are green again.

## Why

Slice 3 (#55–#58) was built code-first in sessions that ran unrelated tickets one after another and compacted up to eight times, until the workflow was lost from context. A human-started `/implement` keeps each run inside a fresh context, and the checks in `scripts/verify.sh` and CI hold what prose alone did not. Related tickets run together held once (#81–#83 in PR #86), but in Slice #93 two of three shared runs compacted (#100+#101 and #109+#111, both near 366k tokens), so one ticket per run is the default again.
