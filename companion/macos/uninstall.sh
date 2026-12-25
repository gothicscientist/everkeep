#!/usr/bin/env bash
# Removes Everkeep from this Mac. Saved clips stay where they are.
set -euo pipefail
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=common.sh
. "$SCRIPT_DIR/common.sh"

ID='Everkeep'
INSTALL_DIR=$(cd "$SCRIPT_DIR/.." && pwd)
CONFIG_DIR="$HOME/.everkeep"
MENU_DIR=''
QUIET=0

while [ $# -gt 0 ]; do
  case "$1" in
    --id) ID=$2; shift 2 ;;
    --install-dir) INSTALL_DIR=$2; shift 2 ;;
    --config-dir) CONFIG_DIR=$2; shift 2 ;;
    --menu-dir) MENU_DIR=$2; shift 2 ;;
    --quiet) QUIET=1; shift ;;
    *) die "Unknown option: $1" ;;
  esac
done

validate_id "$ID"
[ -n "$MENU_DIR" ] || MENU_DIR="$HOME/Applications/$ID"
LABEL=$(agent_label "$ID")
cd /tmp

remove_everkeep() {
  # Guard against removing an arbitrary folder.
  [ -f "$INSTALL_DIR/everkeep.json" ] || die "Everkeep is not installed in $INSTALL_DIR."

  local node="$INSTALL_DIR/bin/node"
  local entry="$INSTALL_DIR/dist/companion/main.js"

  /bin/bash "$INSTALL_DIR/macos/uninstall-agent.sh" \
    --label "$LABEL" \
    --app-root "$INSTALL_DIR" \
    --node "$node" \
    --config "$CONFIG_DIR" >/dev/null

  if [ -x "$node" ] && [ -f "$entry" ]; then
    "$node" "$entry" unpair --config "$CONFIG_DIR" >/dev/null 2>&1 || true
  fi

  local f
  for f in companion.json companion-state.json companion.log companion.log.1 launchd.err.log everkeep.sock; do
    rm -f "$CONFIG_DIR/$f"
  done
  if [ -d "$CONFIG_DIR" ] && [ -z "$(ls -A "$CONFIG_DIR" 2>/dev/null)" ]; then
    rmdir "$CONFIG_DIR" || true
  fi

  local title
  for title in 'Everkeep status.command' 'Set up Everkeep.command' 'Remove Everkeep.command'; do
    rm -f "$MENU_DIR/$title"
  done
  if [ -d "$MENU_DIR" ] && [ -z "$(ls -A "$MENU_DIR" 2>/dev/null)" ]; then
    rmdir "$MENU_DIR" || true
  fi

  rm -rf "$INSTALL_DIR"
  echo 'Everkeep is removed. Your saved clips are still in their folder.'
}

FAILED=0
set +e
(
  set -euo pipefail
  remove_everkeep
)
FAILED=$?
set -e
if [ "$QUIET" = 0 ]; then
  echo
  read -r -p 'Press Return to close' _ || true
fi
exit "$FAILED"
