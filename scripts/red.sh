#!/usr/bin/env bash
# Red proof for a test that passed on its first run (docs/agents/implement.md, Red first): run the
# test command once as is, which must pass, then switch the behaviour off by replacing OLD with
# NEW in FILE and run it again, then put FILE back, whatever happens.
#
#   scripts/red.sh FILE OLD NEW [FILE OLD NEW]... -- COMMAND...
#   scripts/red.sh backend/internal/modules/finance/lifecycle.go \
#     '|| locked.Status != from' '' -- \
#     bash -c 'cd backend && go test ./internal/app/ -run TestEachAction'
#
# Several FILE OLD NEW triplets switch off together a behaviour that more than one guard holds,
# applied in order; a FILE may repeat. Each OLD must occur exactly once in its FILE as the
# triplets before it left it. Exit 0 when the mutated run fails (red: the test catches the
# mutation), 1 when it passes (the mutation survived), 2 on bad usage, 3 when the mutation does
# not build, 4 when the command fails before any mutation (e.g. Docker is down): neither a build
# failure nor a broken environment proves anything about the test.
#
# FILE holds the mutation until the command returns, so run this in the foreground, one call at a
# time, with no test run or edit beside it (several mutations: one script, called once): whatever
# runs meanwhile sees the mutation, and #151 spent six minutes on a "flaky" test that was this.
set -uo pipefail

usage() {
  sed -n '2,20p' "$0" >&2
  exit 2
}

mutations=()
while [[ $# -gt 0 && "$1" != "--" ]]; do
  [[ $# -ge 3 ]] || usage
  mutations+=("$1" "$2" "$3")
  shift 3
done
[[ ${#mutations[@]} -gt 0 && $# -ge 2 && "$1" == "--" ]] || usage
shift

if ! baseline=$("$@" 2>&1); then
  printf '%s\n' "$baseline"
  echo "== BASELINE FAILED: the command fails without the mutation; fix that first"
  exit 4
fi

backups=$(mktemp -d) || exit 2
files=()
# Last first, so a file named twice in two spellings ends as its first backup left it.
restore() {
  local i
  for ((i = ${#files[@]} - 1; i >= 0; i--)); do
    cp "$backups/$i" "${files[i]}"
  done
  rm -rf "$backups"
}
trap restore EXIT

for ((m = 0; m < ${#mutations[@]}; m += 3)); do
  file=${mutations[m]}
  seen=false
  for f in ${files[@]+"${files[@]}"}; do
    [[ "$f" == "$file" ]] && seen=true
  done
  if ! $seen; then
    cp "$file" "$backups/${#files[@]}" || exit 2
    files+=("$file")
  fi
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
  ' "$file" "${mutations[m + 1]}" "${mutations[m + 2]}"; then
    exit 2
  fi
done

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
