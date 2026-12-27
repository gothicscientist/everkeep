#!/usr/bin/env bash
# Unpacks the NAS package and runs it in Docker as a customer would, against a stand-in
# server. Run after `npm ci` and `npm run build`, as root: it changes who owns folders.
set -euo pipefail
[ "${CI:-}" = true ] || { echo "Only for CI" >&2; exit 1; }
cd "$(dirname "$0")/../.."

tmp=$(mktemp -d)
server=
fail() {
  echo "FAILED: $1" >&2
  docker logs --tail 30 everkeep >&2 || true
  [ ! -f "$tmp/server/requests.txt" ] || tail -n 20 "$tmp/server/requests.txt" >&2
  exit 1
}
cleanup() {
  docker rm -f everkeep >/dev/null 2>&1 || true
  [ -z "$server" ] || kill "$server" 2>/dev/null || true
  rm -rf "$tmp"
}
trap cleanup EXIT

wait_for() { # what, then the command that has to succeed
  local what=$1
  shift
  for _ in $(seq "${tries:-60}"); do
    if "$@" >/dev/null 2>&1; then return 0; fi
    sleep 0.5
  done
  fail "$what"
}
# Not grep -q: it stops reading early, and "pipefail" then counts that as a failure.
logged() { docker logs everkeep 2>&1 | grep -F "$1" >/dev/null; }
everkeep() { docker exec everkeep node dist/companion/main.js "$@"; }
asked() { grep -c "$1" "$tmp/server/requests.txt" || true; }

echo "--- Package"
mkdir "$tmp/server"
node companion/test/fake-server.mjs "$tmp/server" &
server=$!
wait_for "The stand-in server did not start" test -s "$tmp/server/port.txt"
zip=$(node companion/nas/build-package.mjs --server "http://127.0.0.1:$(cat "$tmp/server/port.txt")" --out "$tmp/out")
(cd "$tmp/out" && sha256sum --check ./*.sha256)

# The stand-in server is on this machine. Customers have a real https address instead.
cat > "$tmp/test.yml" <<'YML'
services:
  everkeep:
    network_mode: host
YML
start() { # folder with the package
  docker compose --project-directory "$1" -f "$1/docker-compose.yml" -f "$tmp/test.yml" \
    up --detach --force-recreate --quiet-pull
}
unpack() { # new folder, owner
  mkdir "$1"
  unzip -q "$zip" -d "$1"
  chown -R "$2" "$1"
}

# Docker Hub sometimes has a bad moment.
image=$(sed -n 's/^ *image: //p' companion/nas/docker-compose.yml)
for attempt in 1 2 3; do
  if docker pull --quiet "$image"; then break; fi
  [ "$attempt" -lt 3 ] || fail "Could not download $image"
  sleep $((attempt * 5))
done

echo "--- A customer's own folder, with the user number a Synology gives"
unpack "$tmp/own" 1026:100
home="$tmp/own/Everkeep"
grep -Fq "docker pull $image" "$home/Read me first.txt" || fail "Missing exact runtime install command"
grep -Eq '^    pull_policy: never$' "$home/docker-compose.yml" || fail "Project may fetch code at startup"
start "$home"
clip="$home/clips/Front Door/2026-12-25/13-59-35 Motion.mp4"
wait_for "The clip was not saved" test -f "$clip"
wait_for "Everkeep was not told" grep -q '/done$' "$tmp/server/requests.txt"
for made in "$clip" "$home/clips/Front Door" "$home/clips/.everkeep" "$home/config/companion.json"; do
  [ "$(stat -c %u:%g "$made")" = 1026:100 ] || fail "$made belongs to $(stat -c %u:%g "$made")"
done
[ "$(stat -c %a "$home/config/companion.json")" = 600 ] || fail "Others can read the sign-in"
[ -z "$(find "$home/clips" -name '*.part')" ] || fail "A part file is left"

echo "--- It holds no rights beyond that user's"
main=$(docker inspect --format '{{.State.Pid}}' everkeep)
grep -qP '^Uid:\t1026\t1026\t1026\t1026$' "/proc/$main/status" || fail "Not running as the owner"
grep -qP '^Groups:\t100 ?$' "/proc/$main/status" || fail "It kept root's groups"
for set in CapPrm CapEff; do
  grep -qP "^$set:\t0+$" "/proc/$main/status" || fail "It kept $set"
done

echo "--- Status, restart and a new container keep the connection"
everkeep status | grep -F "Saving new clips in /clips" >/dev/null || fail "No status"
docker restart --time 10 everkeep >/dev/null
wait_for "Not saving after a restart" everkeep status
start "$home"
wait_for "Not saving in a new container" everkeep status
[ "$(asked '/pair/start$')" = 1 ] || fail "It asked for another code"

echo "--- A clean stop"
docker stop --time 10 everkeep >/dev/null
[ "$(docker inspect --format '{{.State.ExitCode}}' everkeep)" = 0 ] || fail "It did not stop by itself"

echo "--- Forgets the connection when asked"
docker start everkeep >/dev/null
wait_for "Not running again" everkeep status
everkeep unpair | grep -F "off your Everkeep page" >/dev/null || fail "Not taken off the page"
[ ! -e "$home/config/companion.json" ] || fail "The sign-in is still there"
[ -f "$clip" ] || fail "The clip is gone"

echo "--- Clips on a shared folder that itself belongs to root"
unpack "$tmp/shared" 1026:100
home="$tmp/shared/Everkeep"
chown 0:0 "$home/clips"
chmod 777 "$home/clips"
start "$home"
wait_for "Not saving in a shared folder" everkeep status
[ "$(stat -c %u "$home/clips/.everkeep")" = 1026 ] || fail "Files there belong to root"

echo "--- A NAS whose administrator is root"
unpack "$tmp/root" 0:0
start "$tmp/root/Everkeep"
wait_for "Not saving as root" everkeep status

echo "--- Keep clips leaves a clips folder alone that was moved on the NAS"
unpack "$tmp/moved" 1026:100
home="$tmp/moved/Everkeep"
touch "$tmp/server/offer-old"
start "$home"
old() { find "$1" -name old.mp4 | grep . ; }
wait_for "The old clip was not saved" old "$home/clips"
wait_for "Everkeep was not told of the old clip" grep -q 'clip-old/done$' "$tmp/server/requests.txt"
# The container still has the folder, and its path inside does not change.
mv "$home/clips" "$tmp/moved/attic"
touch "$tmp/server/remove-old"
tries=120 wait_for "Nobody asked about the old clip" grep -q 'clip-old/removed$' "$tmp/server/requests.txt"
old "$tmp/moved/attic" >/dev/null || fail "A clip went from a folder that was moved"
[ "$(asked 'clip-old/remove$')" = 0 ] || fail "It wanted to remove a clip from a moved folder"
logged "Old clips stay" || fail "No word about the moved folder"
# Back where the customer connected it, the old clip goes.
docker stop --time 10 everkeep >/dev/null
mv "$tmp/moved/attic" "$home/clips"
start "$home"
wait_for "The old clip was not asked about again" grep -q 'clip-old/remove$' "$tmp/server/requests.txt"
gone() { ! old "$home/clips"; }
wait_for "The old clip is still there" gone
rm "$tmp/server/offer-old" "$tmp/server/remove-old"

echo "--- Says what is wrong before anyone types a code"
unpack "$tmp/mixed" 1026:100
home="$tmp/mixed/Everkeep"
chown 1030:100 "$home/config"
before=$(asked '/pair/start$')
start "$home"
wait_for "No word about the config folder" logged "Everkeep cannot write in /config. Give it the same owner as /clips."
[ "$(asked '/pair/start$')" = "$before" ] || fail "It asked for a code it cannot keep"

chown 1026:100 "$home/config"
sed -i '/cap_add/d' "$home/docker-compose.yml"
start "$home"
wait_for "No word about the missing rights" logged "The container needs"

echo "--- Refuses folders that would vanish with the container"
for folder in clips config; do
  sed "/:\/$folder\$/d" "$tmp/own/Everkeep/docker-compose.yml" > "$tmp/own/Everkeep/without.yml"
  docker compose --project-directory "$tmp/own/Everkeep" -f "$tmp/own/Everkeep/without.yml" \
    up --detach --force-recreate
  wait_for "It accepts a missing /$folder" logged "Connect a folder of your NAS to /$folder"
done

echo "All NAS package checks passed"
