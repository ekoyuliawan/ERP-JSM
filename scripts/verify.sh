#!/usr/bin/env bash
# The deterministic verification, one side after the other: run side by side, the backend's
# race-enabled tests starve Vitest's page tests. CI runs each side through this script
# (`scripts/verify.sh backend|frontend`), so the commands live here only.
# With no argument it runs both, and on a tree that was clean before it started, the
# generated-code check and the gate, which compare commits. `generated` and `gate` also run
# alone, to repeat the one stage that failed on a flake without running the rest again.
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

backend() { require_docker && (cd backend && sqlc generate && golangci-lint run && go test -race ./...); }
# The doc drift check (scripts/check-doc-identifiers.mjs) runs with the frontend, whose CI job has Node.
frontend() { node scripts/check-doc-identifiers.mjs && (cd frontend && npm run typecheck && npm run lint && npm run test -- --run); }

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

echo "== backend"
backend
echo "== frontend"
frontend

if [[ "$clean_at_start" == false ]]; then
  echo "== generated code, migrations and tests gate: skipped, the tree had uncommitted changes."
  echo "   Commit, then run scripts/verify.sh again before opening the PR."
  exit 0
fi

echo "== generated code"
scripts/check-generated.sh
echo "== migrations and tests gate"
gate
