#!/usr/bin/env bash
# Shows whether Everkeep is saving clips on this Mac.
set -euo pipefail
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)

ID='Everkeep'
INSTALL_DIR=$(cd "$SCRIPT_DIR/.." && pwd)
CONFIG_DIR="$HOME/.everkeep"
QUIET=0

while [ $# -gt 0 ]; do
  case "$1" in
    --id) ID=$2; shift 2 ;;
    --install-dir) INSTALL_DIR=$2; shift 2 ;;
    --config-dir) CONFIG_DIR=$2; shift 2 ;;
    --quiet) QUIET=1; shift ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
done

CODE=0
"$INSTALL_DIR/bin/node" "$INSTALL_DIR/dist/companion/main.js" status --config "$CONFIG_DIR" || CODE=$?
echo
if [ "$QUIET" = 0 ]; then
  read -r -p 'Press Return to close' _ || true
fi
exit "$CODE"
