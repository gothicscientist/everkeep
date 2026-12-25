#!/usr/bin/env bash
# Builds the macOS downloads (arm64 and x64), then installs, updates, crashes, changes folder,
# and removes the host-arch package as a customer would against a stand-in server.
# Uses unique names so any installed Everkeep is never touched.
# Run on macOS after `npm ci` and `npm run build`.
set -euo pipefail
cd "$(dirname "$0")/../.."

suffix=$(uuidgen | tr -d '-' | cut -c1-6)
id="Everkeep Test $suffix"
tmp=$(mktemp -d /tmp/ek.XXXXXX)
# Resolve /tmp -> /private/tmp so paths match ps and realpath.
tmp=$(cd "$tmp" && pwd -P)
clips="$tmp/Ring Clips & more"
config="$tmp/settings"
install="$tmp/installed app"
menu="$tmp/Applications/$id"
label="com.everkeep.companion.everkeep-test-$(printf '%s' "$suffix" | tr '[:upper:]' '[:lower:]')"
plist="$HOME/Library/LaunchAgents/$label.plist"
server_pid=''

host_arch=$(uname -m)
if [ "$host_arch" = 'x86_64' ]; then
  arch='x64'
  other_arch='arm64'
else
  arch='arm64'
  other_arch='x64'
fi

# shellcheck source=../macos/common.sh
. companion/macos/common.sh

fail() {
  echo "FAILED: $1" >&2
  [ ! -f "$config/companion.log" ] || tail -n 30 "$config/companion.log" >&2 || true
  [ ! -f "$config/launchd.err.log" ] || tail -n 30 "$config/launchd.err.log" >&2 || true
  [ ! -f "$tmp/requests.txt" ] || tail -n 20 "$tmp/requests.txt" >&2 || true
  exit 1
}

ok() {
  echo "ok  $1"
}

wait_for() {
  local what=$1
  local tries=$2
  shift 2
  local i
  for i in $(seq 1 "$tries"); do
    if "$@" >/dev/null 2>&1; then
      return 0
    fi
    sleep 0.5
  done
  fail "$what"
}

saver_pids() {
  if [ -x "$install/bin/node" ]; then
    find_everkeep_pids "$install/bin/node" "$install" || true
  else
    find_everkeep_pids "$(command -v node)" "$install" || true
  fi
}

saver_count() {
  local pids
  pids=$(saver_pids)
  if [ -z "$pids" ]; then
    echo 0
  else
    printf '%s\n' "$pids" | wc -l | tr -d ' '
  fi
}

asked() {
  if [ ! -f "$tmp/requests.txt" ]; then
    echo 0
  else
    grep -c "$1" "$tmp/requests.txt" || true
  fi
}

cleanup() {
  local domain
  domain=$(launchd_domain 2>/dev/null || true)
  if [ -n "$domain" ]; then
    launchctl bootout "$domain/$label" >/dev/null 2>&1 ||
      launchctl bootout "$domain" "$plist" >/dev/null 2>&1 || true
  fi
  rm -f "$plist" 2>/dev/null || true
  local pids pid
  pids=$(saver_pids 2>/dev/null || true)
  for pid in $pids; do
    kill -KILL "$pid" 2>/dev/null || true
  done
  [ -z "$server_pid" ] || kill "$server_pid" 2>/dev/null || true
  rm -rf "$tmp" 2>/dev/null || true
}
trap cleanup EXIT

node companion/test/fake-server.mjs "$tmp" &
server_pid=$!
wait_for "stand-in server did not start" 60 test -s "$tmp/port.txt"
address="http://127.0.0.1:$(cat "$tmp/port.txt")"
ok "stand-in server runs"

echo '--- Package (arm64 and x64)'
node companion/macos/build-package.mjs --server "$address" --arch all --out "$tmp/out" >/dev/null
(cd "$tmp/out" && shasum -a 256 -c ./*.sha256)
ok "checksum files match both macOS packages"

zip=$(echo "$tmp/out"/Everkeep-*-macos-"$arch".zip)
other_zip=$(echo "$tmp/out"/Everkeep-*-macos-"$other_arch".zip)
[ -f "$zip" ] && [ -f "$other_zip" ] || fail "missing expected per-arch zip"

# ditto matches what macOS Finder / Archive Utility does when double-clicking a zip.
ditto -x -k "$zip" "$tmp/Downloads (1)"
package="$tmp/Downloads (1)/Everkeep"
[ -x "$package/Set up Everkeep.command" ] || fail "Set up Everkeep.command is not executable"
[ -f "$package/Read me first.txt" ] || fail "Read me first.txt missing"
[ -x "$package/app/bin/node" ] || fail "bundled node is not executable"
[ -x "$package/app/macos/setup.sh" ] || fail "setup.sh is not executable"
[ ! -d "$package/app/node_modules" ] || fail "package includes node_modules"
ok "host-arch package unpacks with executable permissions and no node_modules"

unzip -q "$other_zip" -d "$tmp/other-arch"
[ -x "$tmp/other-arch/Everkeep/Set up Everkeep.command" ] || fail "other-arch launcher not executable"
[ -x "$tmp/other-arch/Everkeep/app/bin/node" ] || fail "other-arch node not executable"
ok "other-arch ($other_arch) package unpacks cleanly with executable permissions"

setup="$package/app/macos/setup.sh"

echo '--- Refused folders'
if /bin/bash "$setup" --id "$id" --install-dir "$install" --config-dir "$config" --menu-dir "$menu" --folder "$install/clips" --quiet >/dev/null 2>&1; then
  fail "accepted a folder inside install dir"
fi
[ ! -f "$plist" ] || fail "LaunchAgent created after refusal"
ok "refuses a folder inside the app directory"

mkdir -p "$install"
printf 'mine' > "$install/holiday.txt"
if /bin/bash "$setup" --id "$id" --install-dir "$install" --config-dir "$config" --menu-dir "$menu" --folder "$clips" --quiet >/dev/null 2>&1; then
  fail "overwrote non-Everkeep files in install dir"
fi
[ -f "$install/holiday.txt" ] || fail "deleted unrelated file"
rm -rf "$install"
ok "refuses an app folder with unrelated files"

echo '--- Install, pair and sync'
/bin/bash "$setup" \
  --id "$id" \
  --install-dir "$install" \
  --config-dir "$config" \
  --menu-dir "$menu" \
  --folder "$clips" \
  --name "Test's Mac" \
  --quiet
ok "setup succeeds"

clip="$clips/Front Door/2026-12-25/13-59-35 Motion.mp4"
wait_for "clip was not saved" 60 test -f "$clip"
wait_for "server was not told /done" 60 grep -q '/done$' "$tmp/requests.txt"
ok "clip saved in chosen folder"

[ "$(saver_count)" = 1 ] || fail "expected 1 running saver, found $(saver_count)"
[ -f "$plist" ] || fail "LaunchAgent plist missing"
plutil -lint "$plist" >/dev/null || fail "LaunchAgent plist is not valid XML"
grep -q '<key>RunAtLoad</key>' "$plist" || fail "plist missing RunAtLoad"
grep -q '<key>KeepAlive</key>' "$plist" || fail "plist missing KeepAlive"
ok "LaunchAgent plist is valid and one saver runs"

[ "$(stat -f %Lp "$config")" = 700 ] || fail "config dir permissions are $(stat -f %Lp "$config"), expected 700"
[ "$(stat -f %Lp "$config/companion.json")" = 600 ] || fail "companion.json permissions are $(stat -f %Lp "$config/companion.json"), expected 600"
grep -q 'Saved Front Door' "$config/companion.log" || fail "companion.log missing saved entry"
ok "strict 0700/0600 secret storage and log verified"

for item in 'Everkeep status.command' 'Set up Everkeep.command' 'Remove Everkeep.command'; do
  [ -x "$menu/$item" ] || fail "missing launcher $item"
done
ok "per-user Applications launchers created"

echo '--- Status'
status_out=$("$menu/Everkeep status.command" --quiet)
printf '%s\n' "$status_out" | grep -q 'Saving new clips' || fail "status output unexpected: $status_out"
ok "status launcher reports saving"

echo '--- Crash recovery (SIGKILL + stale socket + launchd KeepAlive)'
before_crash=$(saver_pids | head -n 1)
kill -9 "$before_crash"
wait_for "launchd did not restart saver after SIGKILL" 60 bash -c "
  pids=\$(\"$install/bin/node\" -e '
    const { execFileSync } = require(\"node:child_process\");
    const out = execFileSync(\"ps\", [\"-axo\", \"pid=,args=\"], { encoding: \"utf8\" });
    const target = process.argv[1];
    const hits = out.split(\"\\n\").map((l) => l.trim().match(/^(\\d+)\\s+(.*)$/)).filter((m) => m && (m[2] === target || m[2].startsWith(target + \" \"))).map((m) => m[1]);
    if (hits.length === 1 && hits[0] !== process.argv[2]) process.exit(0);
    process.exit(1);
  ' \"$install/bin/node\" \"$before_crash\")
"
wait_for "restarted saver did not resume saving" 60 "$menu/Everkeep status.command" --quiet
ok "launchd restarted saver and stale Unix socket recovered cleanly"

echo '--- Update while running'
before_update=$(saver_pids | head -n 1)
/bin/bash "$setup" \
  --id "$id" \
  --install-dir "$install" \
  --config-dir "$config" \
  --menu-dir "$menu" \
  --folder "$clips" \
  --name "Test's Mac" \
  --quiet
after_update=$(saver_pids | head -n 1)
[ "$(saver_count)" = 1 ] && [ "$after_update" != "$before_update" ] || fail "new version did not replace old process"
[ "$(asked '/pair/start$')" = 1 ] || fail "update asked for a new code"
[ ! -e "$install.old" ] && [ ! -e "$install.new" ] || fail "leftover .old/.new folder after update"
ok "update replaced running saver without re-pairing"

echo '--- Change folder from installed launcher'
second="$tmp/Second & Clips"
"$menu/Set up Everkeep.command" --folder "$second" --name "Test's Mac" --quiet
saved_folder=$(read_json_field "$install/bin/node" "$config/companion.json" 'folder')
[ "$saved_folder" = "$second" ] || fail "folder did not update: got $saved_folder"
[ "$(asked '/pair/start$')" = 1 ] || fail "folder change asked for a new code"
"$menu/Everkeep status.command" --quiet >/dev/null || fail "not saving after folder change"
ok "folder change succeeded without re-pairing"

echo '--- Uninstall'
"$menu/Remove Everkeep.command" --quiet
[ "$(saver_count)" = 0 ] || fail "saver still running after uninstall"
[ ! -e "$plist" ] || fail "LaunchAgent plist still exists"
domain=$(launchd_domain)
if launchctl print "$domain/$label" >/dev/null 2>&1; then
  fail "LaunchAgent still loaded after uninstall"
fi
[ ! -e "$install" ] && [ ! -e "$config" ] && [ ! -e "$menu" ] || fail "Everkeep files left behind"
[ -f "$clip" ] || fail "saved clip was deleted"
[ "$(asked '/unpair$')" = 1 ] || fail "server was not told /unpair"
ok "uninstall removed Everkeep completely and preserved saved clips"

echo 'All macOS package checks passed'
