# After `/implement` has committed its review fixes

Four steps, in order; `docs/agents/implement.md` points here.

1. **Verify the commits.** Run `scripts/verify.sh static` on the clean tree, and the test files that cover what the review fixes changed; for a ticket that calls for the `tests-reviewed` label, `TESTS_REVIEWED=1 scripts/verify.sh static`, as CI runs it once the label is on. **Done when both are green, generated-code check, migration numbers and tests gate included.**
2. **Open the PR with `/pr`**, with the review summary and a red → green run in Evidence. The `tests-reviewed` label is the user's to set, never the agent's: open the PR without it, and end the report by saying `tests-gate` stays red until the user sets it with `gh pr edit <N> --add-label tests-reviewed`. **Done when the PR URL is printed.**
3. **Hand CI to a watcher.** Where the harness offers PR auto-fix (the Claude desktop app), turn it on for the PR and report the checks as they stand. Elsewhere, `gh pr checks <N> --watch` (jobs in `.github/workflows/`) and report the result, never a pending one. The full suite runs here for the first time, so the report says it is still running rather than green, and a red check is this ticket's own work: run the failing test file by name, fix it, push. A check that failed on a flake repeats with `gh run rerun <run-id> --failed`. **Done when auto-fix is on or every check has passed or failed.**
4. **Hand over the next step.** Run the **Spec frontier** query (`docs/agents/issue-tracker.md`) on the ticket's spec, and recommend the first case that applies:
   - this ticket went sideways (rework, a reverted approach, a red that took long to explain): `/retro` now, in this session, before `/clear`;
   - an open `needs-triage` issue that names the spec decides how the next ticket must look or behave: `/triage #X` first (#297 waited while #271 built the very statuses it was about);
   - the frontier has a ticket: `/implement #M`, typed by the user in a new session rather than started from a session card (the card's reports keep waking this session, whose work is over), once this PR is merged if `#M` builds on it or collides with it (`docs/agents/parallel-tickets.md`);
   - every open ticket is blocked: name the open PR each waits on, to merge first;
   - no open ticket remains: close the spec with a comment, then the route for a Slice's last ticket merged in `docs/agents/workflow.md`.

   **Done when one next step is stated with the command that starts it.**
