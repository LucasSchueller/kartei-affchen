#!/usr/bin/env bash
# Komplette lokale Prüfung (ADR 0004). Aufruf: scripts/verify.sh [--no-docker]
# Mit --no-docker entfällt der Smoke-Test, am Ende steht dann deutlich, dass er nicht lief.
set -euo pipefail
cd "$(dirname "$0")/.."

docker_check=1
for arg in "$@"; do
  case "$arg" in
    --no-docker) docker_check=0 ;;
    *) echo "unknown argument: $arg" >&2; exit 2 ;;
  esac
done

if [ "$docker_check" -eq 1 ] && ! docker info >/dev/null 2>&1; then
  echo "Docker ist nicht erreichbar. Starte Docker oder nutze: pnpm verify --no-docker" >&2
  exit 1
fi

step() { printf '\n==> %s\n' "$*"; }

step "install"
pnpm install --frozen-lockfile
step "format:check, lint, typecheck, test"
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test

if [ -z "${TEST_DATABASE_URL:-}" ]; then
  if ! docker info >/dev/null 2>&1; then
    echo "TEST_DATABASE_URL ist nicht gesetzt und Docker fehlt für compose.dev.yaml." >&2
    exit 1
  fi
  step "Postgres (compose.dev.yaml)"
  docker compose -f docker/compose.dev.yaml up -d --wait db
  export TEST_DATABASE_URL="postgres://postgres:postgres@127.0.0.1:54329/postgres"
fi

step "integration tests (including migration tests)"
pnpm test:integration
step "build"
pnpm build
# Der Smoke-Test führt alle E2E-Tests gegen das Image aus, hier läuft nur die Vorschau.
if [ "$docker_check" -eq 1 ]; then
  step "smoke test (Docker image, includes e2e)"
  scripts/smoke.sh
  step "restore drill (backup, loss, restore, sync)"
  scripts/restore-drill.sh
  echo
  echo "verify: alles grün, Smoke-Test und Wiederherstellungs-Übung gelaufen."
else
  step "e2e (vite preview)"
  pnpm test:e2e
  echo
  echo "verify: Smoke-Test NICHT gelaufen (--no-docker). Vor einem Release 'pnpm verify' ohne Schalter ausführen."
fi
