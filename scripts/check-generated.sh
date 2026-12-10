#!/usr/bin/env bash
# Fails when generated code (sqlc, oapi-codegen, openapi-typescript) differs from what is
# committed, i.e. someone changed api/openapi.yaml or SQL without regenerating, or edited
# a generated file by hand (ADR 0001, coding-standards.md §2a). Run on a clean checkout.
set -euo pipefail
cd "$(dirname "$0")/.."

(cd backend && sqlc generate && go generate ./...)
(cd frontend && npm run --silent gen:api >/dev/null)

drift="$(git status --porcelain --untracked-files=all)"
if [[ -n "$drift" ]]; then
  echo "Generated code is out of date with its sources. Regenerate and commit:" >&2
  echo "$drift" >&2
  git --no-pager diff --stat >&2
  exit 1
fi
echo "Generated code is up to date."
