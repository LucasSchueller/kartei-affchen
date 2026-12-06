#!/usr/bin/env bash
# Smoke-Test des Images (ADR 0004). Aufruf: scripts/smoke.sh [--image <ref>]
# Ohne --image wird kartei-affchen:local gebaut. Optional DOCKER_BUILD_ARGS (z. B. Proxy-Einstellungen).
set -euo pipefail
cd "$(dirname "$0")/.."

image=""
while [ $# -gt 0 ]; do
  case "$1" in
    --image) image="${2:?--image needs a value}"; shift 2 ;;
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

# Konten sind ohne ACCOUNTS_ENABLED aus: 503 statt 404 (ADR 0012, docs/konten.md).
auth_status="$(curl -s -o /dev/null -w '%{http_code}' "$base/api/auth/me")"
[ "$auth_status" = "503" ] || { echo "/api/auth/me: expected 503 while accounts are off, got $auth_status" >&2; exit 1; }
case "$(curl -fsS "$base/gesund")" in
  *'"accounts":false'*) ;;
  *) echo "/gesund: expected accounts:false" >&2; exit 1 ;;
esac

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
# Die Kommandozeile liegt im Image und legt auch ohne ACCOUNTS_ENABLED eine Einladung an (nur der Link auf stdout).
invite_link="$("${compose[@]}" exec -T app node dist/cli.js invite admin@example.org)"
case "$invite_link" in
  http://localhost:3000/einladung#t=*) ;;
  *) echo "dist/cli.js invite: unexpected output" >&2; exit 1 ;;
esac
E2E_BASE_URL="$base" E2E_EXPECT_VERSION="$e2e_version" pnpm test:e2e

# Zweiter Start: die Migrationen müssen erneut fehlerfrei laufen.
"${compose[@]}" restart app
"${compose[@]}" up -d --wait --wait-timeout 120
body="$(curl -fsS "$base/gesund")"
case "$body" in
  *'"database":"ok"'*) echo "second start ok: $body" ;;
  *) echo "second start: unexpected /gesund answer: $body" >&2; exit 1 ;;
esac
echo "Smoke-Test bestanden."
