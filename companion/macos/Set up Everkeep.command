#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
if [ ! -f "$here/app/macos/setup.sh" ]; then
  echo 'Unpack the zip file first, then open "Set up Everkeep.command" in the Everkeep folder.'
  echo
  read -r -p 'Press Return to close' _
  exit 1
fi
exec /bin/bash "$here/app/macos/setup.sh" "$@"
