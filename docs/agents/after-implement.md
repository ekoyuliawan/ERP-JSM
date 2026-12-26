# After `/implement` has committed its review fixes

Four steps, in order; `docs/agents/implement.md` points here.

1. **Verify the commits.** Run `scripts/verify.sh static` on the clean tree, and the test files that cover what the review fixes changed; for a ticket that calls for the `tests-reviewed` label, `TESTS_REVIEWED=1 scripts/verify.sh static`, as CI runs it once the label is on. **Done when both are green, generated-code check, migration numbers and tests gate included.**
2. **Open the PR with `/pr`**, with the review summary and a red → green run in Evidence. The `tests-reviewed` label is the user's to set, never the agent's: open the PR without it, and end the report by saying `tests-gate` stays red until the user sets it with `gh pr edit <N> --add-label tests-reviewed`. **Done when the PR URL is printed.**
3. **See CI green, then merge.** Where the harness offers PR auto-fix (the Claude desktop app), turn it on for the PR; where auto mode blocks that, leave it off. Run `scripts/ci-status.sh <N>` (jobs in `.github/workflows/`) in the background. The full suite runs here for the first time, so until it ends a report says it is still running rather than green, and a red check is this ticket's own work: run the failing test file by name, fix it, push. A check that failed on a flake repeats with `gh api -X POST repos/{owner}/{repo}/actions/runs/<run-id>/rerun-failed-jobs`. Once every check is green, merge without asking (the user's standing approval): **Merge** in `docs/agents/issue-tracker.md`, with the commit CI ran on. Ask first only when a review finding is still unresolved or the PR holds a decision that is the user's; a red `tests-gate` waits for their `tests-reviewed` label. **Done when the PR is merged, or the user has been told what it waits for.**
4. **Hand over the next step.** Run the **Spec frontier** query (`docs/agents/issue-tracker.md`) on the ticket's spec, and recommend the first case that applies:
   - this ticket went sideways (rework, a reverted approach, a red that took long to explain): `/retro` now, in this session, before `/clear`;
   - an open `needs-triage` issue that names the spec decides how the next ticket must look or behave: `/triage #X` first (#297 waited while #271 built the very statuses it was about);
   - the frontier has a ticket: `/implement #M` in a new thread or session, never in this one, once this PR is merged. In a Project the coordinator starts that thread without waiting for the user, so report `#M` to it; elsewhere the user types the command;
   - every open ticket is blocked: name the open PR each waits on, to merge first;
   - no open ticket remains: close the spec with a comment, then the route for a Slice's last ticket merged in `docs/agents/workflow.md`.

   **Done when one next step is stated with the command that starts it.**
