#!/usr/bin/env bash
# Plays releases on a throwaway machine, with a stand-in for AWS. Run as root, in CI only:
# it writes to /etc/everkeep and /srv/everkeep.
set -euo pipefail
[ "${CI:-}" = true ] || { echo "Only for CI" >&2; exit 1; }
cd "$(dirname "$0")/.."

fake=$(mktemp -d)
settings=$fake/settings
cat >"$fake/aws" <<AWS
#!/bin/sh
cat "$settings"
AWS
# Docker Hub refuses the first download of each kind, as it did here once.
cat >"$fake/docker" <<DOCKER
#!/bin/sh
case "\$1 \$2" in
  "build --pull" | "compose pull")
    if mkdir "$fake/refused \$1" 2>/dev/null; then
      echo "received unexpected HTTP status: 502 Bad Gateway" >&2
      exit 1
    fi ;;
esac
exec $(command -v docker) "\$@"
DOCKER
chmod +x "$fake/aws" "$fake/docker"
export PATH="$fake:$PATH" COMPOSE_FILE=compose.yaml:test/compose.yaml

mkdir -p /etc/everkeep
install -d -m 700 -o 1000 -g 1000 /srv/everkeep
cat >/etc/everkeep/server.env <<'ENV'
AWS_REGION=us-east-2
PUBLIC_BASE_URL=https://localhost
SETTINGS_PARAMETER=/everkeep/settings
ENV

check() { echo "--- $*"; }
page() { curl --silent --insecure --max-time 40 --output /dev/null --write-out '%{http_code}' "https://localhost$1"; }
expect() { [ "$1" = "$2" ] || { echo "Expected $2, got $1" >&2; docker compose logs; exit 1; }; }

check "Starts before the Ring keys exist"
company="COMPANY_LEGAL_NAME='Example LLC'
COMPANY_POSTAL_ADDRESS='1 Main St, Dover, DE 19901'
COMPANY_STATE=Delaware
COMPANY_SINCE_YEAR=2026
CONTACT_EMAIL_DOMAIN=example.com
PAGES_EFFECTIVE_DATE=2026-12-25"
cat >"$settings" <<ENV
APP_STAGE=staging
$company
ENV
./release.sh
expect "$(ls -d "$fake"/refused* | wc -l)" 2 # both were tried again
for _ in $(seq 20); do page /healthz >/dev/null && break || sleep 1; done # the first certificate
expect "$(page /healthz)" 200
expect "$(page /readyz)" 503
expect "$(page /privacy)" 200
expect "$(page /assets/public.css)" 200

check "Starts with all settings"
session=$(openssl rand -hex 32)
cat >"$settings" <<ENV
APP_STAGE=staging
RING_CLIENT_ID=client
RING_CLIENT_SECRET='with \$dollar and # sign'
RING_HMAC_KEY=$(openssl rand -hex 32)
SESSION_SECRET=$session
TOKEN_ENCRYPTION_KEY=$(openssl rand -base64 32)
ENV
./release.sh
expect "$(page /readyz)" 200
expect "$(docker compose exec -T app printenv RING_CLIENT_SECRET)" 'with $dollar and # sign'
expect "$(docker compose exec -T app id -u)" 1000

check "Optional package folder is read-only and smoke probes work inside the image"
install -d -m 755 /srv/saver-release
echo '{}' >/srv/saver-release/manifest.json
echo 'COMPANION_PACKAGES_DIR=/srv/saver-release' >>/etc/everkeep/server.env
echo 'COMPANION_ENABLED=true' >>"$settings"

check "Backs up before a release, and the backup restores"
./release.sh
expect "$(page /api/companion/packages)" 401
expect "$(docker compose exec -T app printenv COMPANION_PACKAGES_DIR)" /companion-packages
expect "$(docker compose exec -T app cat /companion-packages/manifest.json)" '{}'
expect "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/companion-packages"}}{{.RW}}{{end}}{{end}}' everkeep-app-1)" false
docker compose exec -T app node deploy/smoke-test.mjs --base-url http://127.0.0.1:3000 --expect-signed --db-path /data/everkeep.db
export COMPOSE_FILE=compose.yaml:test/compose.yaml:compose.companion.yaml
backup=$(cd /srv/everkeep/backups && ls everkeep-*.db.enc | tail -1)
db() { docker compose run --rm --no-deps -T app node dist/ops/db.js "$@"; }
db verify "/data/backups/$backup"
if db restore "/data/backups/$backup" --replace; then echo "Restored under a running server" >&2; exit 1; fi

check "Stops cleanly"
docker compose stop app
expect "$(docker inspect --format '{{.State.ExitCode}}' everkeep-app-1)" 0
docker compose logs --no-log-prefix app | grep '"message":"stopped","finished":true'
db restore "/data/backups/$backup" --replace | grep 'Accounts erased again: 0'
docker compose up -d --wait
expect "$(page /readyz)" 200

check "Goes back when a release does not start"
export COMPOSE_FILE=compose.yaml:test/compose.yaml
sed -i '/COMPANION_PACKAGES_DIR/d' /etc/everkeep/server.env
cp "$settings" "$fake/good"
sed -i '/SESSION_SECRET/d' "$settings"
if ./release.sh; then echo "A broken release passed" >&2; exit 1; fi
expect "$(page /readyz)" 200
expect "$(docker compose exec -T app cat /companion-packages/manifest.json)" '{}'
expect "$(docker compose exec -T app printenv SESSION_SECRET)" "$session"

check "Keeps secrets and addresses out of the logs and sends security headers"
headers=$(curl --silent --insecure --max-time 40 --dump-header - --output /dev/null "https://localhost/healthz")
echo "$headers" | grep -qi '^strict-transport-security:' || { echo "Missing HSTS header" >&2; exit 1; }
echo "$headers" | grep -qi '^x-content-type-options: nosniff' || { echo "Missing nosniff header" >&2; exit 1; }
if echo "$headers" | grep -qi '^server:'; then echo "Unexpected Server header" >&2; exit 1; fi
page "/nowhere?code=private-code" >/dev/null
docker compose stop app
err_headers=$(curl --silent --insecure --max-time 40 --dump-header - --output /dev/null "https://localhost/nowhere?code=private-code" || true)
echo "$err_headers" | grep -qi '^strict-transport-security:' || { echo "Missing HSTS on Caddy error" >&2; exit 1; }
echo "$err_headers" | grep -qi '^x-content-type-options: nosniff' || { echo "Missing nosniff on Caddy error" >&2; exit 1; }
if echo "$err_headers" | grep -qi '^server:'; then echo "Unexpected Server header on Caddy error" >&2; exit 1; fi
if docker compose logs | grep -e private-code -e "$session"; then exit 1; fi
echo "All release checks passed"
