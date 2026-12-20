#!/usr/bin/env bash
# The deterministic verification. CI runs each side through this script
# (`scripts/verify.sh backend|frontend`), so the commands live here only.
# With no argument it runs both, cheapest first so a miss shows within a minute rather than
# after the tests: the static checks of both sides (a minute together), then, on a tree that
# was clean before it started, the generated-code check and the gate, which compare commits,
# then the backend tests and last the frontend tests: run side by side, the backend's
# race-enabled tests starve Vitest's page tests. Each stage prints how long it took.
# `generated` and `gate` also run alone, to repeat the one stage that failed on a flake
# without running the rest again.
set -euo pipefail
cd "$(dirname "$0")/.."

# The whole output also goes to .verify.log, so a failure can be read in full after the fact.
if [[ -z "${VERIFY_LOGGED:-}" ]]; then
  set +e
  VERIFY_LOGGED=1 "$0" "$@" 2>&1 | tee .verify.log
  status=${PIPESTATUS[0]}
  [[ $status -eq 0 ]] || echo "== verify failed (exit $status); the whole output is in .verify.log"
  exit "$status"
fi

# The backend tests start Postgres in Docker (testcontainers); without it every one of them fails
# in 0.00s with "failed to create Docker provider", which reads like a broken test.
require_docker() {
  docker info >/dev/null 2>&1 || { echo "Docker is not running: start Docker Desktop, the backend tests need it." >&2; return 1; }
}

# stage NAME COMMAND...: the command under a heading, with how long it took.
stage() {
  local name=$1 started=$SECONDS
  shift
  echo "== $name"
  "$@"
  echo "   $name: $((SECONDS - started)) s"
}

backend_static() { (cd backend && sqlc generate && golangci-lint run); }
backend_tests() { (cd backend && go test -race ./...); }
# The doc drift check (scripts/check-doc-identifiers.mjs) runs with the frontend, whose CI job has Node.
frontend_static() { node scripts/check-doc-identifiers.mjs && (cd frontend && npm run typecheck && npm run lint); }
frontend_tests() { (cd frontend && npm run test -- --run); }

backend() { require_docker && stage "backend static" backend_static && stage "backend tests" backend_tests; }
frontend() { stage "frontend static" frontend_static && stage "frontend tests" frontend_tests; }

# Both compare the branch with origin/main: the migration numbers (a clash raises no git
# conflict) and the tests gate.
gate() { node scripts/check-migrations.mjs origin/main && node scripts/check-tests.mjs origin/main; }

case "${1:-all}" in
  backend) backend; exit ;;
  frontend) frontend; exit ;;
  generated) scripts/check-generated.sh; exit ;;
  gate) gate; exit ;;
  all) ;;
  *) echo "usage: scripts/verify.sh [backend|frontend|generated|gate]" >&2; exit 2 ;;
esac

clean_at_start=true
[[ -z "$(git status --porcelain --untracked-files=all)" ]] || clean_at_start=false

require_docker
stage "backend static" backend_static
stage "frontend static" frontend_static
if [[ "$clean_at_start" == true ]]; then
  stage "generated code" scripts/check-generated.sh
  stage "migrations and tests gate" gate
fi
stage "backend tests" backend_tests
stage "frontend tests" frontend_tests

if [[ "$clean_at_start" == false ]]; then
  echo "== generated code, migrations and tests gate: skipped, the tree had uncommitted changes."
  echo "   Commit, then run scripts/verify.sh again before opening the PR."
fi
