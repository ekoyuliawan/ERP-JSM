#!/usr/bin/env bash
# The deterministic verification. CI runs every part of it through this script, so the commands
# live here only.
# `static` is what a ticket runs before its PR, in a cloud thread or on the laptop: the static
# checks of both sides (a minute together), then, on a tree that was clean before it started, the generated-code check and the
# gate, which compare commits. The full test suites run in CI on the PR: on this 6 GB machine
# they took 5 to 11 minutes a ticket, and of 21 runs three crashed and none found broken code.
# `backend` and `frontend` run one side, `backend-static`, `backend-tests [http|rest]`,
# `frontend-static` and `frontend-tests [i/n]` a part of it, as CI's jobs do; `generated` and
# `gate` run alone too. With no argument everything runs here, for a day without CI (in a
# cloud thread with FULL_SUITE=1, or Vitest refuses): the
# backend tests before the frontend tests, because side by side the race-enabled ones starve
# Vitest's page tests. Each stage prints how long it took.
set -euo pipefail
cd "$(dirname "$0")/.."

# The whole output goes to .verify.log. Outside CI the screen gets only the stage lines, the
# tail of a failure and a verdict, so the script runs as a bare command with the exit code its
# own: in the Slice #134–#154 retro, 74 of 105 runs were wrapped in redirects and `echo exit`,
# which reported 0 for failed runs and, detached with `&`, started a second run beside the first.
if [[ -z "${VERIFY_LOGGED:-}" ]]; then
  # One run at a time on this machine, across worktrees: two runs side by side ran Go out of
  # memory (#161) and pushed page tests past their timeout (#153). A lock whose owner is gone
  # is taken over.
  lock="$(git rev-parse --path-format=absolute --git-common-dir)/verify.lock"
  waited=false
  until mkdir "$lock" 2>/dev/null; do
    owner=$(cat "$lock/owner" 2>/dev/null || true)
    if [[ -n "$owner" ]] && ! kill -0 "${owner%% *}" 2>/dev/null; then
      rm -rf "$lock"
      continue
    fi
    [[ "$waited" == true ]] || echo "== waiting for the verify run of ${owner#* } (pid ${owner%% *})"
    waited=true
    sleep 10
  done
  echo "$$ $PWD" >"$lock/owner"
  trap 'rm -rf "$lock"' EXIT

  set +e
  if [[ -n "${CI:-}" ]]; then
    VERIFY_LOGGED=1 "$0" "$@" 2>&1 | tee .verify.log
  else
    VERIFY_LOGGED=1 "$0" "$@" 2>&1 | tee .verify.log | grep --line-buffered -E '^(== |   [a-z][a-z ]*: [0-9]+ s$|   Commit, then)'
  fi
  status=${PIPESTATUS[0]}
  tree=clean
  [[ -z "$(git status --porcelain --untracked-files=all)" ]] || tree=dirty
  if [[ $status -eq 0 ]]; then
    echo "== verify ${1:-all} passed (exit 0) at $(git rev-parse --short HEAD), $tree tree"
  else
    [[ -n "${CI:-}" ]] || { echo "== last 40 lines of .verify.log:"; tail -40 .verify.log; }
    echo "== verify ${1:-all} FAILED (exit $status) at $(git rev-parse --short HEAD), $tree tree; the whole output is in .verify.log"
  fi
  exit "$status"
fi

# The backend tests start Postgres in Docker (testcontainers); without it every one of them fails
# in 0.00s with "failed to create Docker provider", which reads like a broken test.
require_docker() {
  docker info >/dev/null 2>&1 || { echo "Docker is not running and the backend tests need it: start Docker Desktop, or in a cloud container run scripts/cloud-setup.sh." >&2; return 1; }
}

# stage NAME COMMAND...: the command under a heading, with how long it took. It returns the
# command's failure itself: `set -e` is off inside `stage A && stage B`, so without the `|| return`
# a type or lint error passed in the runs of one side, which are CI's.
stage() {
  local name=$1 started=$SECONDS
  shift
  echo "== $name"
  "$@" || return
  echo "   $name: $((SECONDS - started)) s"
}

backend_static() { (cd backend && sqlc generate && golangci-lint run); }
# backend_tests [http|rest]: every package, or the HTTP API's, which take as long as the others
# together, or those others. `rest` is all but `http`, so a new package is never left out.
http_tests=./internal/platform/httpserver
backend_tests() (
  cd backend || return
  case "${1:-}" in
    http) go test -race "$http_tests" ;;
    rest) go list ./... | grep -v "${http_tests#.}\$" | xargs go test -race ;;
    "") go test -race ./... ;;
    *) echo "backend tests: http or rest, not $1" >&2; return 2 ;;
  esac
)
# The doc drift check (scripts/check-doc-identifiers.mjs) runs with the frontend, whose CI job has Node.
frontend_static() { node scripts/check-doc-identifiers.mjs && (cd frontend && npm run typecheck && npm run lint); }
# frontend_tests [i/n]: every test file, or shard i of n.
frontend_tests() { (cd frontend && npm run test -- --run ${1:+--shard="$1"}); }

backend() { require_docker && stage "backend static" backend_static && stage "backend tests" backend_tests; }
frontend() { stage "frontend static" frontend_static && stage "frontend tests" frontend_tests; }

# Both compare the branch with origin/main: the migration numbers (a clash raises no git
# conflict) and the tests gate.
gate() { node scripts/check-migrations.mjs origin/main && node scripts/check-tests.mjs origin/main; }

clean_at_start=true
[[ -z "$(git status --porcelain --untracked-files=all)" ]] || clean_at_start=false

static() {
  stage "backend static" backend_static && stage "frontend static" frontend_static || return
  if [[ "$clean_at_start" == false ]]; then
    echo "== generated code, migrations and tests gate: skipped, the tree had uncommitted changes."
    echo "   Commit, then run scripts/verify.sh static before opening the PR."
    return
  fi
  stage "generated code" scripts/check-generated.sh && stage "migrations and tests gate" gate
}

case "${1:-all}" in
  backend) backend; exit ;;
  backend-static) stage "backend static" backend_static; exit ;;
  backend-tests) require_docker && stage "backend tests" backend_tests "${2:-}"; exit ;;
  frontend) frontend; exit ;;
  frontend-static) stage "frontend static" frontend_static; exit ;;
  frontend-tests) stage "frontend tests" frontend_tests "${2:-}"; exit ;;
  generated) scripts/check-generated.sh; exit ;;
  gate) gate; exit ;;
  static) static; exit ;;
  all) ;;
  *) echo "usage: scripts/verify.sh [static|backend|backend-static|backend-tests [http|rest]|frontend|frontend-static|frontend-tests [i/n]|generated|gate]" >&2; exit 2 ;;
esac

require_docker
static
stage "backend tests" backend_tests
stage "frontend tests" frontend_tests
