#!/usr/bin/env bash
# The deterministic verification, one side after the other: run side by side, the backend's
# race-enabled tests starve Vitest's page tests. CI runs each side through this script
# (`scripts/verify.sh backend|frontend`), so the commands live here only.
# With no argument it runs both, and on a tree that was clean before it started, the
# generated-code check and the tests gate, which compare commits.
set -euo pipefail
cd "$(dirname "$0")/.."

backend() { (cd backend && sqlc generate && golangci-lint run && go test -race ./...); }
frontend() { (cd frontend && npm run typecheck && npm run lint && npm run test -- --run); }

case "${1:-all}" in
  backend) backend; exit ;;
  frontend) frontend; exit ;;
  all) ;;
  *) echo "usage: scripts/verify.sh [backend|frontend]" >&2; exit 2 ;;
esac

clean_at_start=true
[[ -z "$(git status --porcelain --untracked-files=all)" ]] || clean_at_start=false

echo "== backend"
backend
echo "== frontend"
frontend

if [[ "$clean_at_start" == false ]]; then
  echo "== generated code and tests gate: skipped, the tree had uncommitted changes."
  echo "   Commit, then run scripts/verify.sh again before opening the PR."
  exit 0
fi

echo "== generated code"
scripts/check-generated.sh
echo "== tests gate"
node scripts/check-tests.mjs origin/main
