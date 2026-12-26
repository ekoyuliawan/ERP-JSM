#!/usr/bin/env bash
# Prepares a Claude Code cloud container for this repository: the Go tools and Node at the versions
# CI pins (read from .github/workflows/ci.yml), a running Docker daemon for the backend tests, and
# the dependencies of both sides. Run it once at the start of a cloud thread, and again when Docker
# has stopped (a container that was resumed keeps the files but not the daemon); a second run
# installs nothing. The page checks then need the built SPA served on their default port:
#   (cd frontend && npm run build && npx vite preview --port 8080)
set -euo pipefail
[[ "${CLAUDE_CODE_REMOTE:-}" == true ]] || {
  echo "cloud-setup.sh is for Claude Code cloud containers only." >&2
  exit 2
}
cd "$(dirname "$0")/.."

# pinned PATTERN: the first value in ci.yml that the sed pattern captures.
pinned() {
  local value
  value=$(sed -n "s/$1/\\1/p" .github/workflows/ci.yml | head -1)
  [[ -n "$value" ]] || {
    echo "cloud-setup.sh: no version matches '$1' in ci.yml" >&2
    return 1
  }
  echo "$value"
}
sqlc_version=$(pinned '^ *sqlc-version: *"\([0-9.]*\)"')
lint_version=$(pinned '^ *version: *v\([0-9.]*\)')
node_version=$(pinned '^ *node-version: *\([0-9]*\)')

[[ "$(sqlc version 2>/dev/null)" == "v$sqlc_version" ]] ||
  GOBIN=/usr/local/bin go install "github.com/sqlc-dev/sqlc/cmd/sqlc@v$sqlc_version"
[[ "$(golangci-lint version 2>/dev/null)" == *"version $lint_version "* ]] ||
  GOBIN=/usr/local/bin go install "github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v$lint_version"

# The links go in ~/.local/bin, ahead of the image's own Node on PATH, so later commands get this
# version without sourcing nvm.
if [[ "$(node --version 2>/dev/null)" != "v$node_version."* ]]; then
  export NVM_DIR=/opt/nvm
  set +u
  # shellcheck disable=SC1091
  source "$NVM_DIR/nvm.sh"
  nvm install "$node_version" >/dev/null
  node_bin=$(dirname "$(nvm which "$node_version")")
  set -u
  mkdir -p "$HOME/.local/bin"
  ln -sf "$node_bin/node" "$node_bin/npm" "$node_bin/npx" "$HOME/.local/bin/"
  hash -r
fi

if ! docker info >/dev/null 2>&1; then
  setsid nohup dockerd >/tmp/dockerd.log 2>&1 </dev/null &
  for _ in $(seq 30); do
    docker info >/dev/null 2>&1 && break
    sleep 1
  done
  docker info >/dev/null 2>&1 || {
    echo "cloud-setup.sh: dockerd did not start, see /tmp/dockerd.log" >&2
    exit 1
  }
fi

(cd backend && go mod download)
(cd frontend && npm ci --no-audit --no-fund --loglevel=error >/dev/null)

# The SessionStart hook of .claude/settings.json, which a project thread does not run: it fetches
# main, says where HEAD stands and turns on the formatting pre-commit hook.
node scripts/agent-session-start.mjs

echo "Cloud siap: Go $(go env GOVERSION), Node $(node --version), sqlc $(sqlc version), golangci-lint $lint_version."
