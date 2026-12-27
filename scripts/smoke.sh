#!/usr/bin/env bash
# Smoke-Test des Images (ADR 0004). Aufruf: scripts/smoke.sh [--image <ref>] [--previous-image <ref>]
# Ohne --image wird kartei-affchen:local gebaut. Optional DOCKER_BUILD_ARGS (z. B. Proxy-Einstellungen).
# Mit --previous-image startet nach dem Lauf das vorige Image gegen dieselbe Datenbank (Szenario 14).
set -euo pipefail
cd "$(dirname "$0")/.."

image=""
previous=""
while [ $# -gt 0 ]; do
  case "$1" in
    --image) image="${2:?--image needs a value}"; shift 2 ;;
    --previous-image) previous="${2:?--previous-image needs a value}"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

version="$(node -p "require('./package.json').version")"
sha7="$(git rev-parse --short=7 HEAD 2>/dev/null || echo unknown)"
revision="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
expect_version="${version}+${sha7}"

if [ -z "$image" ]; then
  image="kartei-affchen:local"
  # shellcheck disable=SC2086
  docker build ${DOCKER_BUILD_ARGS:-} -f docker/Dockerfile \
    --build-arg "APP_VERSION=${expect_version}" --build-arg "APP_REVISION=${revision}" \
    -t "$image" .
  e2e_version="$expect_version"
else
  e2e_version="${E2E_EXPECT_VERSION:-}"
fi

# Wegwerf-Geheimnisse, nur in dieser Prozessumgebung.
owner_pw="$(openssl rand -hex 16)"
app_pw="$(openssl rand -hex 16)"
SMOKE_AUTH_SECRET="$(openssl rand -hex 32)"
export SMOKE_OWNER_PASSWORD="$owner_pw"
export SMOKE_AUTH_SECRET
export SMOKE_DATABASE_URL="postgres://kartei_app:${app_pw}@db:5432/kartei"
export SMOKE_DATABASE_MIGRATION_URL="postgres://kartei_owner:${owner_pw}@db:5432/kartei"
export APP_IMAGE="$image"

compose=(docker compose -p kartei-smoke -f docker/compose.ci.yaml)
cleanup() {
  status=$?
  if [ "$status" -ne 0 ]; then "${compose[@]}" logs --no-color --tail 100 || true; fi
  "${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
  exit "$status"
}
trap cleanup EXIT

"${compose[@]}" up -d --wait --wait-timeout 120

base="http://127.0.0.1:3000"

# Der native Argon2-Kern (@node-rs/argon2) muss im Image laufen: Hash und Verify.
docker run --rm --entrypoint node "$image" --input-type=module -e "
import { createPasswordHasher } from '@kartei/auth';
const hasher = createPasswordHasher();
const hash = await hasher.hash('smoke-test-password');
const good = await hasher.verify(hash, 'smoke-test-password');
const bad = await hasher.verify(hash, 'another-password');
if (!hash.startsWith('\\\$argon2id\\\$') || !good || bad) { console.error('argon2 check failed'); process.exit(1); }
console.log('argon2 ok');
"
# Erster Admin wie auf dem Server: Einladung per Kommandozeile, nur der Link kommt auf stdout.
invite_link="$("${compose[@]}" exec -T app node dist/cli.js invite admin@example.test)"
case "$invite_link" in
  http://localhost:3000/einladung#t=*) ;;
  *) echo "dist/cli.js invite: unexpected output (not an invitation link)" >&2; exit 1 ;;
esac

# Eigene Einladung für e2e/passkeys.spec.ts (virtueller WebAuthn-Authenticator).
passkey_invite="$("${compose[@]}" exec -T app node dist/cli.js invite passkey@example.test)"
# Eigene Einladung für e2e/konnektor.spec.ts (Verbindung mit Claude, ADR 0026).
connector_invite="$("${compose[@]}" exec -T app node dist/cli.js invite konnektor@example.test)"

# E2E_BASE_URL muss zum Origin von BASE_URL (compose.ci.yaml) passen, sonst greift der CSRF-Schutz.
E2E_BASE_URL="http://localhost:3000" E2E_ADMIN_INVITE="$invite_link" E2E_PASSKEY_INVITE="$passkey_invite" \
  E2E_CONNECTOR_INVITE="$connector_invite" E2E_EXPECT_VERSION="$e2e_version" pnpm test:e2e

# Zweiter Start: die Migrationen müssen erneut fehlerfrei laufen.
"${compose[@]}" restart app
"${compose[@]}" up -d --wait --wait-timeout 120
body="$(curl -fsS "$base/gesund")"
case "$body" in
  *'"database":"ok"'*) echo "second start ok: $body" ;;
  *) echo "second start: unexpected /gesund answer: $body" >&2; exit 1 ;;
esac

# Konten aus (wie live: AUTH_SECRET, BASE_URL, ADMIN_EMAILS gesetzt, ACCOUNTS_ENABLED nicht gesetzt).
"${compose[@]}" -f docker/compose.ci.accounts-off.yaml up -d --force-recreate --wait --wait-timeout 120
body="$(curl -fsS "$base/gesund")"
case "$body" in
  *'"accounts":false'*) echo "accounts off ok: $body" ;;
  *) echo "accounts off: /gesund should report \"accounts\":false, got: $body" >&2; exit 1 ;;
esac
for path in /api/auth/me /api/admin/users; do
  out="$(curl -sS -w ' [%{http_code}]' "$base$path")"
  case "$out" in
    *'[503]') ;;
    *) echo "accounts off: GET $path should answer 503, got: $out" >&2; exit 1 ;;
  esac
done
case "$(curl -sS "$base/api/auth/me")" in
  *auth_unconfigured*) echo "accounts off: 503 auth_unconfigured ok" ;;
  *) echo "accounts off: GET /api/auth/me should return auth_unconfigured" >&2; exit 1 ;;
esac

# Szenario 14: das vorige Release muss gegen die vom neuen Image migrierte Datenbank laufen
# (Rollback, ADR 0002 und 0004). Gleiche Datenbank, nur das App-Image wechselt.
if [ -n "$previous" ]; then
  docker image inspect "$previous" >/dev/null 2>&1 || docker pull "$previous"
  APP_IMAGE="$previous" "${compose[@]}" up -d --wait --wait-timeout 120
  body="$(curl -fsS "$base/gesund")"
  case "$body" in
    *'"database":"ok"'*) echo "previous image ok: $body" ;;
    *) echo "previous image: unexpected /gesund answer: $body" >&2; exit 1 ;;
  esac
fi
echo "Smoke-Test bestanden."
