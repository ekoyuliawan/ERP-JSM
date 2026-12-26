# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues. Use `gh api` (REST) for all GitHub operations, on the laptop and in the cloud alike: a Claude Code cloud session refuses GraphQL, which `gh issue`, `gh pr checks`, `gh pr list` and `gh repo view` use. When a skill names one of those, run its `gh api` form below. `gh` fills in `{owner}/{repo}` from the clone's remote.

## Conventions

- **Create an issue**: `gh api repos/{owner}/{repo}/issues -f title="..." -F body=@- --jq '"#\(.number) id=\(.id) \(.html_url)"'`, the body on stdin from a heredoc. Add `-f "labels[]=<label>"` per label.
- **Read an issue**: `gh api repos/{owner}/{repo}/issues/<n> --jq '{number, title, body, labels: [.labels[].name], assignees: [.assignees[].login]}'`, its comments with `gh api --paginate repos/{owner}/{repo}/issues/<n>/comments --jq '.[] | "== " + .user.login + ":\n" + .body'`.
- **Read a ticket's spec**: `scripts/ticket-spec.sh <ticket>` saves it once per run (the spec is the ticket's parent, see **Spec frontier**; by hand: `gh api repos/{owner}/{repo}/issues/<spec> --jq .body > .scratch/spec.md`) and prints the ticket plus the spec's headings with line numbers; then read only the sections the ticket needs, e.g. `sed -n '/^## Implementation Decisions/,/^## Out of Scope/p' .scratch/spec.md`. Give the Spec reviewer that path. A spec runs to about 25k characters (#93); fetched whole into context, re-fetched, or overflowed into a tool-results file, it ate context in every Slice #93 run.
- **List issues**: `gh api --paginate 'repos/{owner}/{repo}/issues?state=open&per_page=100' --jq '.[] | select(.pull_request | not) | {number, title, body, labels: [.labels[].name]}'`, narrowed with `&labels=<a>,<b>` or another `state`. The list holds PRs too, hence the `select`.
- **Make an issue a sub-issue of a parent**: `gh api repos/{owner}/{repo}/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>` (the child's database `id`, printed on creation, or `gh api repos/{owner}/{repo}/issues/<n> --jq .id`, _not_ the `#number` or `node_id`). Without sub-issues, put `Part of #<parent>` at the top of the child body.
- **Blocking**: GitHub's **native issue dependencies**, the canonical, UI-visible representation. Add an edge with `gh api repos/{owner}/{repo}/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`. Where dependencies aren't available, fall back to a `Blocked by: #<n>, #<n>` line at the top of the child body. A ticket is unblocked when every blocker is closed.
- **Count open blockers**: `gh api repos/{owner}/{repo}/issues/<n> --jq .issue_dependencies_summary.blocked_by` (open blockers only; 0 means startable). Their numbers: `gh api repos/{owner}/{repo}/issues/<n>/dependencies/blocked_by --jq '.[] | select(.state == "open") | .number'`.
- **Spec frontier** (the tickets `/to-tickets` filed under a spec that are ready to start): the spec's open, unclaimed sub-issues with no open blocker, in creation order. `gh api --paginate repos/{owner}/{repo}/issues/<spec>/sub_issues --jq '.[] | select(.state == "open" and (.assignees | length) == 0 and .issue_dependencies_summary.blocked_by == 0) | "#\(.number) \(.title)"'`. The spec is the ticket's `parent` (`gh api repos/{owner}/{repo}/issues/<n>/parent --jq .number`). An empty result while open sub-issues remain means each is still blocked: list their open blockers (**Count open blockers**) to see which PR has to merge first.
- **Claim a ticket**: `gh api repos/{owner}/{repo}/issues/<n>/assignees -f "assignees[]=$(gh api user --jq .login)"`, before the first commit, so a parallel session skips it.
- **Comment on an issue**: `gh api repos/{owner}/{repo}/issues/<n>/comments -F body=@-`, the text on stdin.
- **Apply / remove labels**: `gh api repos/{owner}/{repo}/issues/<n>/labels -f "labels[]=<label>"` / `gh api -X DELETE repos/{owner}/{repo}/issues/<n>/labels/<label>`.
- **Close**: post the explanation (**Comment on an issue**), then `gh api -X PATCH repos/{owner}/{repo}/issues/<n> -f state=closed`.

File issues only into the user's own repo. Never file into `mattpocock/skills` (the repo these skills come from) unless the user owns it. In a fork, `gh` can default to the upstream parent, so before the first issue of a session, check the target with `gh api repos/{owner}/{repo} --jq .full_name` and confirm it with the user if it is not their repo.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

When set to `yes`, PRs run through the same labels and states as issues:

- **Read a PR**: `gh api repos/{owner}/{repo}/pulls/<n> --jq '{title, body, state, mergeable_state, sha: .head.sha}'`, its comments as for an issue, and `gh pr diff <n>` for the diff.
- **List external PRs for triage**: `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`.
- **Comment / label**: as for an issue. **Close**: `gh api -X PATCH repos/{owner}/{repo}/pulls/<n> -f state=closed`.

GitHub shares one number space across issues and PRs, so a bare `#42` may be either: `gh api repos/{owner}/{repo}/issues/42 --jq 'has("pull_request")'` says which.

## Open, check and merge a PR

- **Open**: push the branch, then `gh api repos/{owner}/{repo}/pulls -f title="..." -f head=<branch> -f base=main -F body=@- --jq .html_url`, the body on stdin.
- **CI status**: `scripts/ci-status.sh <n>` waits for CI and names what failed.
- **Merge**: `gh api -X PUT repos/{owner}/{repo}/pulls/<n>/merge -f merge_method=squash -f sha=<sha>`, with the commit CI ran on; it refuses when the branch has moved since.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Run `scripts/ticket-spec.sh <n>`: it is the whole fetch (the ticket with its comments, open blockers and assignees, and the spec saved with its headings), so read neither the ticket nor the spec again through `gh`.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. See **Create an issue**.
- **Child ticket**: an issue linked to the map as a GitHub sub-issue (see **Make an issue a sub-issue of a parent**). Where sub-issues aren't enabled, add the child to a task list in the map body and put `Part of #<map>` at the top of the child body. Labels: `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: see **Blocking** under Conventions.
- **Frontier query**: list the map's open sub-issues with no assignee and no open blocker, in map order; the first wins. `gh api --paginate repos/{owner}/{repo}/issues/<map>/sub_issues --jq '.[] | select(.state == "open" and (.assignees | length) == 0 and .issue_dependencies_summary.blocked_by == 0) | "#\(.number) \(.title)"'`. Without sub-issues, read the children from the map's task list instead, and drop any with an assignee or an open issue in its `Blocked by` line.
- **Claim**: see **Claim a ticket**, the session's first write.
- **Resolve**: comment the answer and close (see **Close**), then append a context pointer (gist + link) to the map's Decisions-so-far.
