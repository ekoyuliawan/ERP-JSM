#!/usr/bin/env bash
# Red proof for a test that passed on its first run (docs/agents/workflow.md, Red first): run the
# test command once as is, which must pass, then switch the behaviour off by replacing OLD with
# NEW in FILE and run it again, then put FILE back, whatever happens.
#
#   scripts/red.sh FILE OLD NEW -- COMMAND...
#   scripts/red.sh backend/internal/modules/finance/lifecycle.go \
#     '|| locked.Status != from' '' -- \
#     bash -c 'cd backend && go test ./internal/app/ -run TestEachAction'
#
# OLD must occur exactly once in FILE. Exit 0 when the mutated run fails (red: the test catches
# the mutation), 1 when it passes (the mutation survived), 2 on bad usage, 3 when the mutation
# does not build, 4 when the command fails before any mutation (e.g. Docker is down): neither a
# build failure nor a broken environment proves anything about the test.
set -uo pipefail

if [[ $# -lt 5 || "$4" != "--" ]]; then
  sed -n '2,14p' "$0" >&2
  exit 2
fi
file=$1 old=$2 new=$3
shift 4

if ! baseline=$("$@" 2>&1); then
  printf '%s\n' "$baseline"
  echo "== BASELINE FAILED: the command fails without the mutation; fix that first"
  exit 4
fi

backup=$(mktemp)
cp "$file" "$backup"
trap 'cp "$backup" "$file"; rm -f "$backup"' EXIT

if ! node -e '
  const fs = require("fs");
  const [file, old, replacement] = process.argv.slice(1);
  const text = fs.readFileSync(file, "utf8");
  const count = text.split(old).length - 1;
  if (count !== 1) {
    console.error(`OLD occurs ${count} times in ${file}, want exactly 1`);
    process.exit(1);
  }
  fs.writeFileSync(file, text.replace(old, () => replacement));
' "$file" "$old" "$new"; then
  exit 2
fi

output=$("$@" 2>&1)
status=$?
printf '%s\n' "$output"
if grep -qE '\[build failed\]|\[setup failed\]' <<<"$output"; then
  echo "== NOT BUILT: the mutation does not compile, so it proves nothing"
  exit 3
fi
if [[ $status -ne 0 ]]; then
  echo "== RED: the test catches the mutation"
  exit 0
fi
echo "== SURVIVED: the test still passes with the behaviour switched off"
exit 1
