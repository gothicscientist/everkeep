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
  local etc=/etc/everkeep commit previous
  # AWS_REGION, PUBLIC_BASE_URL and SETTINGS_PARAMETER
  . "$etc/server.env"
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
  write_env "$commit"

  say "Starting (a clip on its way is finished first, up to 2 minutes)"
  if start; then
    docker image prune --all --force --filter until=336h >/dev/null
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
  write_env "$previous"
  start || fail "The release before does not start either. See 'Restore' in deploy/README.md."
  fail "$commit did not start. $previous is live again. $reason"
}

main "$@"
exit
