#!/usr/bin/env bash
# Stops and removes the per-user macOS LaunchAgent. Saved clips stay untouched.
set -euo pipefail
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=common.sh
. "$SCRIPT_DIR/common.sh"

LABEL='com.everkeep.companion'
APP_ROOT=$(cd "$SCRIPT_DIR/.." && pwd)
NODE_PATH=''
CONFIG_DIR="$HOME/.everkeep"

while [ $# -gt 0 ]; do
  case "$1" in
    --label) LABEL=$2; shift 2 ;;
    --app-root) APP_ROOT=$2; shift 2 ;;
    --node) NODE_PATH=$2; shift 2 ;;
    --config) CONFIG_DIR=$2; shift 2 ;;
    *) die "Unknown option: $1" ;;
  esac
done

if [ -z "$NODE_PATH" ]; then
  if [ -x "$APP_ROOT/bin/node" ]; then
    NODE_PATH="$APP_ROOT/bin/node"
  else
    NODE_PATH=$(command -v node || true)
  fi
fi

PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
stop_everkeep "${NODE_PATH:-}" "$LABEL" "$PLIST" "$APP_ROOT"

if [ -f "$PLIST" ]; then
  rm -f "$PLIST"
  echo 'Everkeep no longer starts automatically. Your saved clips were not touched.'
fi
