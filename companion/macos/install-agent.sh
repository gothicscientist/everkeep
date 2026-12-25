#!/usr/bin/env bash
# Registers a per-user macOS LaunchAgent so Everkeep runs quietly in the background
# and starts automatically when you sign in (no sudo required).
set -euo pipefail
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=common.sh
. "$SCRIPT_DIR/common.sh"

SERVER=''
FOLDER=''
NAME=''
APP_ROOT=$(cd "$SCRIPT_DIR/.." && pwd)
NODE_PATH=''
LABEL='com.everkeep.companion'
CONFIG_DIR="$HOME/.everkeep"
START_NOW=1

while [ $# -gt 0 ]; do
  case "$1" in
    --server) SERVER=$2; shift 2 ;;
    --folder) FOLDER=$2; shift 2 ;;
    --name) NAME=$2; shift 2 ;;
    --app-root) APP_ROOT=$2; shift 2 ;;
    --node) NODE_PATH=$2; shift 2 ;;
    --label) LABEL=$2; shift 2 ;;
    --config) CONFIG_DIR=$2; shift 2 ;;
    --start-now) START_NOW=1; shift ;;
    --no-start) START_NOW=0; shift ;;
    *) die "Unknown option: $1" ;;
  esac
done

[ -n "$SERVER" ] || die 'install-agent.sh needs --server'
[ -n "$FOLDER" ] || die 'install-agent.sh needs --folder'
assert_server_address "$SERVER"

if [ -z "$NAME" ]; then
  NAME=$(scutil --get ComputerName 2>/dev/null || hostname -s)
fi

ENTRY="$APP_ROOT/dist/companion/main.js"
[ -f "$ENTRY" ] || die "Could not find $ENTRY. Run 'npm run build' first."

if [ -z "$NODE_PATH" ]; then
  if [ -x "$APP_ROOT/bin/node" ]; then
    NODE_PATH="$APP_ROOT/bin/node"
  else
    NODE_PATH=$(command -v node || true)
  fi
fi
[ -x "$NODE_PATH" ] || die "Could not find node at $NODE_PATH."

APP_ROOT=$(resolve_path "$NODE_PATH" "$APP_ROOT")
NODE_PATH=$(resolve_path "$NODE_PATH" "$NODE_PATH")
FOLDER=$(resolve_path "$NODE_PATH" "$FOLDER")
CONFIG_DIR=$(resolve_path "$NODE_PATH" "$CONFIG_DIR")
ENTRY="$APP_ROOT/dist/companion/main.js"

AGENTS_DIR="$HOME/Library/LaunchAgents"
mkdir -p "$AGENTS_DIR"
mkdir -p "$CONFIG_DIR"
chmod 700 "$CONFIG_DIR"

PLIST="$AGENTS_DIR/$LABEL.plist"
PLIST_TMP="$PLIST.tmp.$$"

# Generate valid XML-escaped plist using bundled Node (safe with &, ', spaces).
"$NODE_PATH" -e '
  const fs = require("node:fs");
  const [out, label, nodePath, entry, server, folder, name, configDir] = process.argv.slice(1);
  const esc = (s) =>
    s.replace(/&/g, "&amp;")
     .replace(/</g, "&lt;")
     .replace(/>/g, "&gt;")
     .replace(/"/g, "&quot;")
     .replace(/'\''/g, "&apos;");
  const args = [
    nodePath,
    entry,
    "start",
    "--background",
    "--server",
    server,
    "--folder",
    folder,
    "--name",
    name,
    "--config",
    configDir,
  ];
  const xml = [
    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
    "<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">",
    "<plist version=\"1.0\">",
    "<dict>",
    "  <key>Label</key>",
    `  <string>${esc(label)}</string>`,
    "  <key>ProgramArguments</key>",
    "  <array>",
    ...args.map((a) => `    <string>${esc(a)}</string>`),
    "  </array>",
    "  <key>RunAtLoad</key>",
    "  <true/>",
    "  <key>KeepAlive</key>",
    "  <dict>",
    "    <key>SuccessfulExit</key>",
    "    <false/>",
    "  </dict>",
    "  <key>ThrottleInterval</key>",
    "  <integer>5</integer>",
    "  <key>ProcessType</key>",
    "  <string>Background</string>",
    "  <key>StandardErrorPath</key>",
    `  <string>${esc(configDir + "/launchd.err.log")}</string>`,
    "</dict>",
    "</plist>",
    "",
  ].join("\n");
  fs.writeFileSync(out, xml, { mode: 0o644 });
' "$PLIST_TMP" "$LABEL" "$NODE_PATH" "$ENTRY" "$SERVER" "$FOLDER" "$NAME" "$CONFIG_DIR"

stop_everkeep "$NODE_PATH" "$LABEL" "$PLIST" "$APP_ROOT"
mv -f "$PLIST_TMP" "$PLIST"
chmod 644 "$PLIST"

if [ "$START_NOW" = 1 ]; then
  DOMAIN=$(launchd_domain)
  launchctl enable "$DOMAIN/$LABEL" >/dev/null 2>&1 || true
  attempt=1
  while true; do
    if launchctl bootstrap "$DOMAIN" "$PLIST"; then
      break
    fi
    if [ "$attempt" -ge 5 ]; then
      die "Could not start LaunchAgent $LABEL."
    fi
    attempt=$((attempt + 1))
    sleep 1
  done
  launchctl kickstart -k "$DOMAIN/$LABEL" >/dev/null 2>&1 || true
fi

echo 'Everkeep starts automatically when you sign in.'
