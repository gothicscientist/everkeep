#!/usr/bin/env bash
# Builds the NAS companion container and checks its safety guards in Docker.
set -euo pipefail
[ "${CI:-}" = true ] || { echo "Only for CI" >&2; exit 1; }
cd "$(dirname "$0")/../.."

image=everkeep-companion:test
tmp=$(mktemp -d)
container=everkeep-companion-ci
cleanup() {
  docker rm -f "$container" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT

# Retry Docker Hub downloads if the registry hiccups for a moment.
build_image() {
  for attempt in 1 2 3; do
    if docker build -f companion/Dockerfile -t "$image" .; then
      return 0
    fi
    [ "$attempt" -lt 3 ] || return 1
    sleep $((attempt * 5))
  done
}

echo "--- Building NAS companion image"
build_image

echo "--- Verifying non-root user and zero node_modules"
uid=$(docker run --rm --entrypoint id "$image" -u)
[ "$uid" = "1000" ] || { echo "Expected uid 1000, got $uid" >&2; exit 1; }
if docker run --rm --entrypoint test "$image" -d /app/node_modules; then
  echo "Unexpected node_modules inside companion runtime image" >&2
  exit 1
fi

echo "--- Verifying refusal without mounted NAS folders"
out=$(docker run --rm -e EVERKEEP_SERVER=https://example.invalid "$image" 2>&1 || true)
echo "$out" | grep -q "Connect a folder of your NAS to /clips" || {
  echo "Did not refuse unmounted /clips: $out" >&2
  exit 1
}

install -d -m 700 -o 1000 -g 1000 "$tmp/clips" "$tmp/config"
out=$(docker run --rm -e EVERKEEP_SERVER=https://example.invalid -v "$tmp/clips:/clips" "$image" 2>&1 || true)
echo "$out" | grep -q "Connect a folder of your NAS to /config" || {
  echo "Did not refuse unmounted /config: $out" >&2
  exit 1
}

echo "--- Verifying hardened container run, marker creation, status check, and clean stop"
docker run -d --name "$container" \
  --read-only \
  --cap-drop=ALL \
  --security-opt=no-new-privileges:true \
  -e EVERKEEP_SERVER=https://127.0.0.1:1 \
  -e EVERKEEP_NAME="CI NAS" \
  -v "$tmp/config:/config" \
  -v "$tmp/clips:/clips" \
  "$image" >/dev/null

# Wait for the container to claim the clips folder and open its status socket.
status_json=""
for _ in $(seq 30); do
  if status_json=$(docker exec "$container" node dist/companion/main.js status --json 2>/dev/null || true); then
    if echo "$status_json" | grep -q '"phase"' && ! echo "$status_json" | grep -q '"stopped"'; then
      break
    fi
  fi
  sleep 0.5
done

echo "$status_json" | grep -q '"phase"' || {
  echo "Companion status never came up: $status_json" >&2
  docker logs "$container" >&2 || true
  exit 1
}
! echo "$status_json" | grep -q '"stopped"' || {
  echo "Companion reported stopped while running: $status_json" >&2
  docker logs "$container" >&2 || true
  exit 1
}
test -f "$tmp/clips/.everkeep" || {
  echo "Expected .everkeep marker in /clips" >&2
  docker logs "$container" >&2 || true
  exit 1
}

docker stop -t 10 "$container" >/dev/null
exit_code=$(docker inspect --format '{{.State.ExitCode}}' "$container")
[ "$exit_code" = "0" ] || {
  echo "Expected clean exit code 0 on SIGTERM, got $exit_code" >&2
  docker logs "$container" >&2 || true
  exit 1
}

echo "All companion container checks passed"
