#!/usr/bin/env bash
# Installs Everkeep for this Mac user, connects this Mac, and starts saving clips.
# Needs no administrator rights and no other programs. Run again to update Everkeep,
# choose another folder, or reconnect.
set -euo pipefail
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=common.sh
. "$SCRIPT_DIR/common.sh"

SERVER=''
FOLDER=''
NAME=''
ID='Everkeep'
INSTALL_DIR=''
CONFIG_DIR="$HOME/.everkeep"
MENU_DIR=''
QUIET=0

while [ $# -gt 0 ]; do
  case "$1" in
    --server) SERVER=$2; shift 2 ;;
    --folder) FOLDER=$2; shift 2 ;;
    --name) NAME=$2; shift 2 ;;
    --id) ID=$2; shift 2 ;;
    --install-dir) INSTALL_DIR=$2; shift 2 ;;
    --config-dir) CONFIG_DIR=$2; shift 2 ;;
    --menu-dir) MENU_DIR=$2; shift 2 ;;
    --quiet) QUIET=1; shift ;;
    *) die "Unknown option: $1" ;;
  esac
done

validate_id "$ID"
PACKAGE=$(cd "$SCRIPT_DIR/.." && pwd)
PKG_NODE="$PACKAGE/bin/node"
ABOUT="$PACKAGE/everkeep.json"

[ -f "$ABOUT" ] || die "Missing everkeep.json in $PACKAGE."

# Check CPU architecture before executing bundled Node.
PKG_ARCH=$(sed -n 's/.*"arch":"\([^"]*\)".*/\1/p' "$ABOUT" | head -n 1)
HOST_ARCH=$(uname -m)
if [ "$PKG_ARCH" = 'arm64' ] && [ "$HOST_ARCH" = 'x86_64' ]; then
  die 'This download is for Apple Silicon Macs. Download the Intel Mac package instead.'
fi
[ -x "$PKG_NODE" ] || die "Bundled Node.js is missing or not executable at $PKG_NODE."

[ -n "$INSTALL_DIR" ] || INSTALL_DIR="$HOME/Library/Application Support/$ID"
[ -n "$MENU_DIR" ] || MENU_DIR="$HOME/Applications/$ID"
if [ -z "$NAME" ]; then
  NAME=$(scutil --get ComputerName 2>/dev/null || hostname -s)
fi

PACKAGE=$(resolve_path "$PKG_NODE" "$PACKAGE")
INSTALL_DIR=$(resolve_path "$PKG_NODE" "$INSTALL_DIR")
CONFIG_DIR=$(resolve_path "$PKG_NODE" "$CONFIG_DIR")
MENU_DIR=$(resolve_path "$PKG_NODE" "$MENU_DIR")
LABEL=$(agent_label "$ID")
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
NODE="$INSTALL_DIR/bin/node"
ENTRY="$INSTALL_DIR/dist/companion/main.js"

folder_problem() {
  local path=$1
  if is_inside "$PKG_NODE" "$path" "$INSTALL_DIR" ||
     is_inside "$PKG_NODE" "$path" "$CONFIG_DIR" ||
     is_inside "$PKG_NODE" "$path" "$MENU_DIR"; then
    echo 'Everkeep keeps its own files there. Choose another folder.'
    return 0
  fi
  if ! mkdir -p "$path" 2>/dev/null; then
    echo 'Everkeep cannot save there. Check that the drive is connected and writable.'
    return 0
  fi
  local probe="$path/.everkeep-test-$$"
  if ! printf 'test' > "$probe" 2>/dev/null; then
    echo 'Everkeep cannot save there. Check that the drive is connected and writable.'
    return 0
  fi
  rm -f "$probe" 2>/dev/null || true
}

choose_folder() {
  local suggested=$1
  local start_dir=$suggested
  [ -d "$start_dir" ] || start_dir=$(dirname "$suggested")
  [ -d "$start_dir" ] || start_dir="$HOME"

  if command -v osascript >/dev/null 2>&1; then
    local out='' err_file
    err_file=$(mktemp "${TMPDIR:-/tmp}/everkeep-pick.XXXXXX")
    if out=$(osascript - "$start_dir" 2>"$err_file" <<'APPLESCRIPT'
on run argv
  set defaultPath to item 1 of argv
  try
    set defaultAlias to POSIX file defaultPath as alias
    set chosen to choose folder with prompt "Choose where Everkeep saves your clips:" default location defaultAlias
  on error errMsg number errNum
    if errNum is -128 then error errMsg number -128
    set chosen to choose folder with prompt "Choose where Everkeep saves your clips:"
  end try
  return POSIX path of chosen
end run
APPLESCRIPT
    ); then
      rm -f "$err_file"
      printf '%s\n' "${out%/}"
      return 0
    fi
    local err_text
    err_text=$(cat "$err_file" 2>/dev/null || true)
    rm -f "$err_file"
    case "$err_text" in
      *-128*|*'User canceled'*)
        die 'No folder chosen. Nothing was changed.' ;;
    esac
  fi

  # Headless / SSH fallback when macOS GUI picker is unavailable.
  local typed=''
  printf 'Folder for clips [%s]: ' "$suggested" >&2
  read -r typed || die 'No folder chosen. Nothing was changed.'
  [ -n "$typed" ] || typed=$suggested
  case "$typed" in
    '~') typed=$HOME ;;
    '~/'*) typed="$HOME/${typed#~/}" ;;
  esac
  printf '%s\n' "$typed"
}

dir_has_files() {
  local dir=$1
  [ -d "$dir" ] && [ -n "$(ls -A "$dir" 2>/dev/null)" ]
}

copy_app() {
  local new_dir="$INSTALL_DIR.new"
  local old_dir="$INSTALL_DIR.old"
  local p
  for p in "$INSTALL_DIR" "$new_dir" "$old_dir"; do
    if dir_has_files "$p" && [ ! -f "$p/everkeep.json" ]; then
      die "$p holds files that are not Everkeep's. Move them first."
    fi
  done

  # Recover an interrupted update before swapping.
  if [ -d "$old_dir" ] && [ ! -d "$INSTALL_DIR" ]; then
    mv "$old_dir" "$INSTALL_DIR"
  fi
  rm -rf "$new_dir" "$old_dir"
  mkdir -p "$new_dir"
  # Copy marker first so an interrupted copy is recognized as ours.
  cp "$PACKAGE/everkeep.json" "$new_dir/everkeep.json"
  cp -R "$PACKAGE/." "$new_dir/"

  stop_everkeep "$PKG_NODE" "$LABEL" "$PLIST" "$INSTALL_DIR"

  mkdir -p "$(dirname "$INSTALL_DIR")"
  if [ -d "$INSTALL_DIR" ]; then
    mv "$INSTALL_DIR" "$old_dir"
  fi
  if ! mv "$new_dir" "$INSTALL_DIR"; then
    if [ -d "$old_dir" ] && [ ! -d "$INSTALL_DIR" ]; then
      mv "$old_dir" "$INSTALL_DIR" || true
    fi
    die "Could not install Everkeep in $INSTALL_DIR."
  fi
  rm -rf "$old_dir" || true
}

write_launcher() {
  local title=$1
  local script_name=$2
  local extra=$3
  local target="$MENU_DIR/$title.command"
  local q_script q_id q_install q_config q_menu
  q_script=$(shell_quote "$INSTALL_DIR/macos/$script_name")
  q_id=$(shell_quote "$ID")
  q_install=$(shell_quote "$INSTALL_DIR")
  q_config=$(shell_quote "$CONFIG_DIR")
  q_menu=$(shell_quote "$MENU_DIR")

  {
    echo '#!/usr/bin/env bash'
    echo 'set -euo pipefail'
    if [ "$extra" = 'with-menu' ]; then
      printf 'exec /bin/bash %s --id %s --install-dir %s --config-dir %s --menu-dir %s "$@"\n' \
        "$q_script" "$q_id" "$q_install" "$q_config" "$q_menu"
    else
      printf 'exec /bin/bash %s --id %s --install-dir %s --config-dir %s "$@"\n' \
        "$q_script" "$q_id" "$q_install" "$q_config"
    fi
  } > "$target"
  chmod 755 "$target"
}

install_everkeep() {
  local address=$SERVER
  [ -n "$address" ] || address=$(read_json_field "$PKG_NODE" "$ABOUT" 'server')
  [ -n "$address" ] || address=$(read_json_field "$PKG_NODE" "$CONFIG_DIR/companion.json" 'server')
  [ -n "$address" ] || die 'This package has no Everkeep address. Download it again from your Everkeep page.'
  assert_server_address "$address"

  local chosen=$FOLDER
  local suggested
  suggested=$(read_json_field "$PKG_NODE" "$CONFIG_DIR/companion.json" 'folder')
  [ -n "$suggested" ] || suggested="$HOME/Movies/Ring Clips"

  while true; do
    if [ -z "$chosen" ]; then
      if [ "$QUIET" = 1 ]; then
        die 'Specify where to save clips with --folder.'
      fi
      echo 'Choose where to save your clips.'
      chosen=$(choose_folder "$suggested")
    fi
    local problem
    problem=$(folder_problem "$chosen")
    if [ -z "$problem" ]; then
      break
    fi
    if [ "$QUIET" = 1 ]; then
      die "$problem"
    fi
    echo "$problem" >&2
    chosen=''
  done
  chosen=$(resolve_path "$PKG_NODE" "$chosen")

  echo 'Installing Everkeep...'
  if [ "$PACKAGE" != "$INSTALL_DIR" ]; then
    copy_app
  else
    stop_everkeep "$PKG_NODE" "$LABEL" "$PLIST" "$INSTALL_DIR"
  fi

  mkdir -p "$MENU_DIR"
  write_launcher 'Everkeep status' 'status.sh' ''
  write_launcher 'Set up Everkeep' 'setup.sh' 'with-menu'
  write_launcher 'Remove Everkeep' 'uninstall.sh' 'with-menu'

  local pair_args=(pair --server "$address" --folder "$chosen" --name "$NAME" --config "$CONFIG_DIR" --new-folder)
  if [ "$QUIET" = 0 ]; then
    pair_args+=(--open)
  fi
  if ! "$NODE" "$ENTRY" "${pair_args[@]}"; then
    die 'This Mac is not connected yet. Open "Set up Everkeep.command" to try again.'
  fi

  /bin/bash "$INSTALL_DIR/macos/install-agent.sh" \
    --server "$address" \
    --folder "$chosen" \
    --name "$NAME" \
    --app-root "$INSTALL_DIR" \
    --node "$NODE" \
    --label "$LABEL" \
    --config "$CONFIG_DIR" \
    --start-now >/dev/null

  local status_json='' phase='stopped' message='' i
  for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30; do
    sleep 1
    status_json=$("$NODE" "$ENTRY" status --json --config "$CONFIG_DIR" || true)
    phase=$("$NODE" -e 'try { process.stdout.write(JSON.parse(process.argv[1]).phase || ""); } catch {}' "$status_json")
    message=$("$NODE" -e 'try { process.stdout.write(JSON.parse(process.argv[1]).message || ""); } catch {}' "$status_json")
    if [ -n "$phase" ] && [ "$phase" != 'stopped' ] && [ "$phase" != 'starting' ]; then
      break
    fi
  done

  echo
  [ -n "$message" ] && echo "$message"
  if [ "$phase" = 'saving' ]; then
    echo 'You can close this window. Everkeep keeps running after restart.'
  else
    die 'Everkeep is installed but not saving yet. Open "Everkeep status.command" to check.'
  fi
}

FAILED=0
set +e
(
  set -euo pipefail
  install_everkeep
)
FAILED=$?
set -e
if [ "$QUIET" = 0 ]; then
  echo
  read -r -p 'Press Return to close' _ || true
fi
exit "$FAILED"
