#!/usr/bin/env bash
# The whole fetch of a ticket for one /implement run (docs/agents/issue-tracker.md, Read a ticket's
# spec): prints the ticket with its comments, open blockers and assignees, saves the spec, the
# ticket's parent issue, to .scratch/spec.md of this checkout, and prints the spec's headings with
# line numbers. In Slice #134-#154 runs read the ticket two or three times and the whole spec
# through `gh` beside this file; read a section with
#   sed -n '/^## Implementation Decisions/,/^## Out of Scope/p' .scratch/spec.md
# It asks the REST API only: `gh issue view` needs GraphQL, which a Claude Code cloud session refuses.
#
#   scripts/ticket-spec.sh 150
set -euo pipefail

[[ $# -eq 1 && "$1" =~ ^[0-9]+$ ]] || {
  sed -n '2,9p' "$0" >&2
  exit 2
}
ticket="$1"
root="$(git rev-parse --show-toplevel)"
cd "$root"
mkdir -p .scratch

echo "== Ticket #$ticket"
gh api "repos/{owner}/{repo}/issues/$ticket" --jq '"# " + .title + "\n\n" + (.body // "")
  + "\n\n== Assignees: " + ([.assignees[].login] | join(", ") | if . == "" then "none" else . end)'
gh api --paginate "repos/{owner}/{repo}/issues/$ticket/comments?per_page=100" \
  --jq '.[] | "\n== Comment by " + .user.login + ":\n" + (.body // "")'
echo "== Open blockers: $(gh api "repos/{owner}/{repo}/issues/$ticket" --jq .issue_dependencies_summary.blocked_by)"

if ! spec="$(gh api "repos/{owner}/{repo}/issues/$ticket/parent" --jq .number 2>/dev/null)" || [[ -z "$spec" ]]; then
  echo
  echo "== No parent issue: #$ticket has no spec to save."
  exit 0
fi

gh api "repos/{owner}/{repo}/issues/$spec" --jq '.body // ""' >.scratch/spec.md
echo
echo "== Spec #$spec saved to .scratch/spec.md ($(wc -c <.scratch/spec.md) characters, $(wc -l <.scratch/spec.md) lines); headings:"
grep -n '^#' .scratch/spec.md
