# Shared helpers for the macOS companion scripts. Compatible with macOS /bin/bash (3.2).

die() {
  echo "$*" >&2
  exit 1
}

validate_id() {
  case "$1" in
    ''|*[!A-Za-z0-9\ ]*) die 'The name can only have letters, numbers and spaces.' ;;
  esac
  if [ "${#1}" -gt 40 ]; then
    die 'The name can only have letters, numbers and spaces.'
  fi
}

agent_label() {
  local id=$1
  if [ "$id" = 'Everkeep' ]; then
    printf '%s\n' 'com.everkeep.companion'
    return
  fi
  local slug
  slug=$(printf '%s' "$id" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9]/-/g; s/-\{2,\}/-/g; s/^-//; s/-$//')
  [ -n "$slug" ] || slug='custom'
  printf 'com.everkeep.companion.%s\n' "$slug"
}

assert_server_address() {
  case "$1" in
    https://*|http://localhost|http://localhost:*|http://localhost/*|http://127.0.0.1|http://127.0.0.1:*|http://127.0.0.1/*)
      return 0 ;;
    *)
      die 'Server address must start with https://' ;;
  esac
}

launchd_domain() {
  local uid
  uid=$(id -u)
  if launchctl print "gui/$uid" >/dev/null 2>&1; then
    printf 'gui/%s\n' "$uid"
  else
    printf 'user/%s\n' "$uid"
  fi
}

resolve_path() {
  local node=$1
  local target=$2
  "$node" -e '
    const fs = require("node:fs");
    const path = require("node:path");
    let p = path.resolve(process.argv[1]);
    const tail = [];
    while (!fs.existsSync(p)) {
      const parent = path.dirname(p);
      if (parent === p) break;
      tail.unshift(path.basename(p));
      p = parent;
    }
    if (fs.existsSync(p)) p = fs.realpathSync(p);
    console.log(tail.length ? path.join(p, ...tail) : p);
  ' "$target"
}

is_inside() {
  local node=$1
  local child=$2
  local parent=$3
  local r_child r_parent
  r_child=$(resolve_path "$node" "$child")
  r_parent=$(resolve_path "$node" "$parent")
  "$node" -e '
    const norm = (p) => p.replace(/\/+$/, "") + "/";
    const ok = norm(process.argv[1]).toLowerCase().startsWith(norm(process.argv[2]).toLowerCase());
    process.exit(ok ? 0 : 1);
  ' "$r_child" "$r_parent"
}

read_json_field() {
  local node=$1
  local file=$2
  local key=$3
  "$node" -e '
    const fs = require("node:fs");
    try {
      const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      const value = data[process.argv[2]];
      if (typeof value === "string") process.stdout.write(value);
    } catch {}
  ' "$file" "$key"
}

shell_quote() {
  printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"
}

# Lists PIDs running Everkeep's own bundled node binary (never another Node process).
find_everkeep_pids() {
  local node=$1
  local install_dir=$2
  local target="$install_dir/bin/node"
  ps -axo pid=,args= 2>/dev/null | "$node" -e '
    const fs = require("node:fs");
    const target = process.argv[1];
    const selfPid = String(process.pid);
    const parentPid = String(process.ppid);
    const lines = fs.readFileSync(0, "utf8").split("\n");
    for (const raw of lines) {
      const m = raw.trim().match(/^(\d+)\s+(.*)$/);
      if (!m) continue;
      const [, pid, cmd] = m;
      if (pid === selfPid || pid === parentPid) continue;
      if (cmd === target || cmd.startsWith(target + " ")) {
        console.log(pid);
      }
    }
  ' "$target"
}

stop_everkeep() {
  local node=$1
  local label=$2
  local plist=$3
  local install_dir=$4
  local domain
  domain=$(launchd_domain)

  launchctl bootout "$domain/$label" >/dev/null 2>&1 ||
    launchctl bootout "$domain" "$plist" >/dev/null 2>&1 || true

  # Wait briefly for launchd to finish unloading before bootstrap or file swap.
  local i
  for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
    if ! launchctl print "$domain/$label" >/dev/null 2>&1; then
      break
    fi
    sleep 0.25
  done

  if [ -n "$install_dir" ] && [ -n "$node" ] && [ -x "$node" ]; then
    local pids pid
    pids=$(find_everkeep_pids "$node" "$install_dir" || true)
    if [ -n "$pids" ]; then
      for pid in $pids; do
        kill -TERM "$pid" 2>/dev/null || true
      done
      for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
        pids=$(find_everkeep_pids "$node" "$install_dir" || true)
        [ -n "$pids" ] || break
        sleep 0.25
      done
      if [ -n "$pids" ]; then
        for pid in $pids; do
          kill -KILL "$pid" 2>/dev/null || true
        done
      fi
    fi
  fi
}
