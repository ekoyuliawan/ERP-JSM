#!/usr/bin/env bash
# Waits for the CI of a pull request's head commit, then prints each workflow's result and the jobs
# that failed. It asks the REST API only: `gh pr checks` needs GraphQL, which a Claude Code cloud
# session refuses. It waits on workflow runs rather than check runs, because the `backend`,
# `frontend` and `e2e` jobs get a check run only once the jobs they need have ended.
# A PR that changes the reference image of a page type must also name both checks of step 3 in
# docs/agents/ui-ticket.md, break-ui and Tinjauan Tampilan, each with its result or why it was
# skipped: PR 542 was merged without either, and nobody could see it.
# Exit 0 when every workflow passed (the merge takes the commit printed), 1 when one did not or
# the PR leaves out one of those checks, 3 when CI has not ended after 30 minutes.
#
#   scripts/ci-status.sh 357
set -euo pipefail

[[ $# -eq 1 && "$1" =~ ^[0-9]+$ ]] || {
  sed -n '2,12p' "$0" >&2
  exit 2
}
pr="$1"
cd "$(git rev-parse --show-toplevel)"
sha=$(gh api "repos/{owner}/{repo}/pulls/$pr" --jq .head.sha)

# The latest run of each workflow: adding the tests-reviewed label runs Tests gate again on the
# same commit.
runs() {
  gh api "repos/{owner}/{repo}/actions/runs?head_sha=$sha&per_page=100" \
    --jq '.workflow_runs | group_by(.name) | map(max_by(.run_number)) | .[]
      | [.name, .status, .conclusion // "-", (.id | tostring)] | @tsv'
}

deadline=$((SECONDS + 1800))
while :; do
  result=$(runs)
  # CI has started, and no workflow of the commit is still queued or running.
  if grep -q $'^CI\t' <<<"$result" && ! grep -qv $'\tcompleted\t' <<<"$result"; then break; fi
  if ((SECONDS >= deadline)); then
    echo "== CI of #$pr has not ended after 30 minutes; a PR in conflict with main runs no workflow."
    printf '%s\n' "$result"
    exit 3
  fi
  sleep 20
done

failed=0
while IFS=$'\t' read -r name _ conclusion id; do
  echo "== $name: $conclusion"
  [[ "$conclusion" == success || "$conclusion" == skipped ]] && continue
  failed=1
  gh api "repos/{owner}/{repo}/actions/runs/$id/jobs?per_page=100" \
    --jq '.jobs[] | select(.conclusion != "success" and .conclusion != "skipped")
      | "   " + .name + ": " + (.conclusion // "-") + " (log: gh api repos/{owner}/{repo}/actions/jobs/" + (.id | tostring) + "/logs)"'
done <<<"$result"

# The images of page types the PR changes; menu-*.png also changes when a ticket only adds an entry.
page_images() {
  local page names
  for ((page = 1; page <= 30; page++)); do
    names=$(gh api "repos/{owner}/{repo}/pulls/$pr/files?per_page=100&page=$page" --jq '.[].filename')
    [[ -n "$names" ]] || break
    printf '%s\n' "$names"
  done | grep '^frontend/e2e/reference-images/' | grep -v '/menu-' || true
}

if [[ -n "$(page_images)" ]]; then
  body=$(gh api "repos/{owner}/{repo}/pulls/$pr" --jq '.body // ""')
  for check in "break-ui" "Tinjauan Tampilan"; do
    grep -qi -- "$check" <<<"$body" && continue
    failed=1
    echo "== The PR changes a page's reference image and does not name \"$check\": run it" \
      "(docs/agents/ui-ticket.md, step 3), then write its result, or why it was skipped, in the PR."
  done
fi
echo "== #$pr at $sha: $([[ $failed -eq 0 ]] && echo passed || echo FAILED)"
exit "$failed"
