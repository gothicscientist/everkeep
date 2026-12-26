#!/usr/bin/env bash
# Puts the checked-out commit live, and goes back to the one before it if that fails.
# Do not run it directly: `sudo everkeep-release [commit]` checks out the commit first.
set -euo pipefail

say() { echo "==> $*"; }
fail() {
  echo "FAILED: $*" >&2
  exit 1
}

write_env() {
  printf 'IMAGE=everkeep:%s\nPUBLIC_BASE_URL=%s\nAWS_REGION=%s\n' \
    "$1" "$PUBLIC_BASE_URL" "$AWS_REGION" >.env
}

# Keep the mount in .env for subsequent compose commands, including manual restores.
configure_companion_packages() {
  [ -n "${COMPANION_PACKAGES_DIR:-}" ] || return 0
  export COMPOSE_FILE="${COMPOSE_FILE:-compose.yaml}:compose.companion.yaml"
  printf 'COMPOSE_FILE=%s\nSAVER_FOLDER=%s\n' "$COMPOSE_FILE" "$COMPANION_PACKAGES_DIR" >>.env
}

# Docker Hub sometimes answers "502 Bad Gateway" for a moment.
retry() {
  local wait
  for wait in 5 15 30; do
    "$@" && return
    say "Trying again in $wait seconds"
    sleep "$wait"
  done
  "$@"
}

start() {
  retry docker compose pull --quiet --policy missing caddy &&
    docker compose up -d --remove-orphans --wait --wait-timeout 300 &&
    docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile
}

main() {
  cd "$(dirname "$0")"
  umask 077
  local etc=/etc/everkeep commit previous base_compose=${COMPOSE_FILE:-}
  # AWS_REGION, PUBLIC_BASE_URL and SETTINGS_PARAMETER. Staging has a small disk: KEEP_IMAGES
  . "$etc/server.env"
  if [ -n "${COMPANION_PACKAGES_DIR:-}" ]; then
    [[ "$COMPANION_PACKAGES_DIR" =~ ^/[a-zA-Z0-9_./-]+$ ]] &&
      [ "$(realpath -e "$COMPANION_PACKAGES_DIR")" = "$COMPANION_PACKAGES_DIR" ] &&
      [ -f "$COMPANION_PACKAGES_DIR/manifest.json" ] ||
      fail "Use an absolute COMPANION_PACKAGES_DIR with a manifest.json"
  fi
  commit=$(git rev-parse HEAD)
  previous=$(sed -n 's/^IMAGE=everkeep://p' .env 2>/dev/null || true)

  say "Reading the settings"
  aws ssm get-parameter --region "$AWS_REGION" --name "$SETTINGS_PARAMETER" --with-decryption \
    --query Parameter.Value --output text | tr -d '\r' >"$etc/settings.env.new"

  say "Building $commit"
  retry docker build --pull --tag "everkeep:$commit" ..

  if [ -n "$previous" ] && [ -f /srv/everkeep/everkeep.db ] && [ -z "${SKIP_BACKUP:-}" ]; then
    say "Backing up the database"
    docker compose run --rm --no-deps -T app node dist/ops/db.js backup ||
      fail "No backup, so nothing was changed. SKIP_BACKUP=1 releases without one."
  fi

  if [ -f "$etc/settings.env" ]; then mv "$etc/settings.env" "$etc/settings.env.previous"; fi
  mv "$etc/settings.env.new" "$etc/settings.env"
  if [ -f .env ]; then cp .env .env.previous; fi
  write_env "$commit"
  configure_companion_packages

  say "Starting (a clip on its way is finished first, up to 2 minutes)"
  if start; then
    docker image prune --all --force --filter "until=${KEEP_IMAGES:-336h}" >/dev/null
    say "Live: $commit"
    return
  fi

  # Only a test machine keeps logs here. See the logging in compose.yaml.
  docker compose logs --no-log-prefix --tail 20 app 2>/dev/null || true
  local reason="The reason is above, or in the CloudWatch log group everkeep."
  [ -n "$previous" ] || fail "The first release did not start. $reason"
  say "Going back to $previous"
  git checkout --quiet --detach "$previous"
  mv "$etc/settings.env.previous" "$etc/settings.env"
  mv .env.previous .env
  unset COMPOSE_FILE
  # Respect CI's original override if the previous release had no package overlay.
  if ! grep -q '^COMPOSE_FILE=' .env && [ -n "$base_compose" ]; then
    export COMPOSE_FILE="$base_compose"
  fi
  start || fail "The release before does not start either. See 'Restore' in deploy/README.md."
  fail "$commit did not start. $previous is live again. $reason"
}

main "$@"
exit
