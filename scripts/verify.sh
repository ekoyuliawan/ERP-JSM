#!/usr/bin/env bash
# The deterministic verification CI runs (.github/workflows/ci.yml), one side after the
# other: run side by side, the backend's race-enabled tests starve Vitest's page tests.
# On a clean tree it also checks generated code and the tests gate, which compare commits.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== backend"
(cd backend && sqlc generate && golangci-lint run && go test -race ./...)

echo "== frontend"
(cd frontend && npm run typecheck && npm run lint && npm run test -- --run)

if [[ -n "$(git status --porcelain --untracked-files=all)" ]]; then
  echo "== generated code and tests gate: skipped, the tree has uncommitted changes."
  echo "   Commit, then run scripts/verify.sh again before opening the PR."
  exit 0
fi

echo "== generated code"
scripts/check-generated.sh

echo "== tests gate"
node scripts/check-tests.mjs origin/main
