#!/usr/bin/env bash
# The ticket and its spec for one /implement run (docs/agents/issue-tracker.md, Read a ticket's spec).
# Saves the spec, the ticket's parent issue, to .scratch/spec.md of this checkout, then prints the
# ticket and the spec's headings with line numbers; read a section with
#   sed -n '/^## Implementation Decisions/,/^## Out of Scope/p' .scratch/spec.md
#
#   scripts/ticket-spec.sh 150
set -euo pipefail

[[ $# -eq 1 && "$1" =~ ^[0-9]+$ ]] || {
  sed -n '2,7p' "$0" >&2
  exit 2
}
ticket="$1"
root="$(git rev-parse --show-toplevel)"
cd "$root"
mkdir -p .scratch

echo "== Ticket #$ticket"
gh issue view "$ticket" --json title,body --jq '"# " + .title + "\n\n" + .body'

if ! spec="$(gh api "repos/{owner}/{repo}/issues/$ticket/parent" --jq .number 2>/dev/null)" || [[ -z "$spec" ]]; then
  echo
  echo "== No parent issue: #$ticket has no spec to save."
  exit 0
fi

gh issue view "$spec" --json body -q .body >.scratch/spec.md
echo
echo "== Spec #$spec saved to .scratch/spec.md ($(wc -c <.scratch/spec.md) characters, $(wc -l <.scratch/spec.md) lines); headings:"
grep -n '^#' .scratch/spec.md
