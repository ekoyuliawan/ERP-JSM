#!/usr/bin/env bash
# The application for a screen walk (docs/agents/screen-walkthrough.md), on a new database of its
# own, in a cloud container after scripts/cloud-setup.sh.
#   scripts/walk-app.sh          start it and enter the made-up data of `npm run walk:seed`
#   scripts/walk-app.sh empty    start it with no data but the first Administrator
#   scripts/walk-app.sh stop     stop it and delete that database
set -euo pipefail
cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME=erp-walk TZ=Asia/Jakarta ERP_APP_ORIGIN=http://localhost:8080 \
  ERP_DATABASE_URL='postgres://erp:erp@localhost:5432/erp?sslmode=disable'
pid=/tmp/erp-walk.pid

stop() {
  if [[ -f $pid ]]; then
    kill "$(cat $pid)" 2>/dev/null || true
    rm -f $pid
  fi
  # The browser of `npm run walk`, whose sessions belong to that database.
  pkill -f '^node e2e/walk/drive\.ts$' || true
  # Only the database of this Compose project.
  docker compose down -v >/dev/null 2>&1
}

case "${1:-seed}" in
  stop) stop; exit ;;
  seed | empty) ;;
  *) echo "usage: scripts/walk-app.sh [seed|empty|stop]" >&2; exit 2 ;;
esac

stop
docker compose up -d --wait db
# The production image does not build in a cloud container, so build outside it.
(cd frontend && npm run build >/tmp/erp-walk-build.log)
cp -r frontend/dist/. backend/internal/platform/web/dist/
(cd backend && go build -o /tmp/erp-api ./cmd/api)
/tmp/erp-api migrate up >/dev/null
# The same made-up Administrator as frontend/e2e/walk/shared.ts.
echo uji-password-yang-panjang | /tmp/erp-api provision --legal-name "PT Uji Siklus" \
  --npwp 0123456789012345 --base-currency IDR --admin-email admin@uji.test >/dev/null
setsid nohup /tmp/erp-api serve >/tmp/erp-api.log 2>&1 </dev/null &
echo $! >$pid
until curl -sf --noproxy localhost -o /dev/null http://localhost:8080/login; do
  kill -0 "$(cat $pid)" 2>/dev/null || { echo "Server berhenti; lihat /tmp/erp-api.log" >&2; exit 1; }
  sleep 1
done
[[ "${1:-seed}" == empty ]] || (cd frontend && npm run --silent walk:seed)
echo "Aplikasi di http://localhost:8080. Lanjutkan: cd frontend && npm run walk"
