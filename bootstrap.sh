#!/bin/bash
#
# Prepares a brand-new Mac for the installer: Command Line Tools, Bun, this
# repo. Then previews the setup and asks before running it. Safe to re-run.
#
#   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/bradleymackey/configs/main/bootstrap.sh)"
#
# Keep this small and bash 3.2 compatible. Real setup logic lives in install/.

set -euo pipefail

# Only used when Bun is missing. Bump after testing the installer with a newer release.
BUN_VERSION="1.5.0"
REPO_URL="https://github.com/bradleymackey/configs" # HTTPS: a new Mac has no SSH key yet
CONFIGS_DIR="$HOME/configs"

info() { printf '==> %s\n' "$*"; }
fail() { printf 'error: %s\n' "$*" >&2; exit 1; }

# Looks for the real git, because running the /usr/bin/git stub opens a dialog.
has_command_line_tools() {
  local developer_dir
  developer_dir="$(xcode-select -p 2>/dev/null)" && [ -x "$developer_dir/usr/bin/git" ]
}

ensure_command_line_tools() {
  has_command_line_tools && return
  info "Installing Command Line Tools: accept the dialog that opens"
  xcode-select --install 2>/dev/null || true # fails if the install is already in progress
  info "Waiting for them to finish (Ctrl-C to stop; re-running is safe)"
  until has_command_line_tools; do sleep 5; done
}

ensure_bun() {
  export PATH="$PATH:$HOME/.bun/bin" # so no new terminal is needed
  command -v bun >/dev/null && return
  info "Installing Bun $BUN_VERSION"
  local installer
  installer="$(curl -fsSL https://bun.sh/install)" || fail "could not download the Bun installer"
  # SHELL=/bin/sh stops it from editing rc files, which may be symlinks into this repo
  SHELL=/bin/sh BUN_INSTALL="$HOME/.bun" /bin/bash -c "$installer" bun-install "bun-v$BUN_VERSION"
  command -v bun >/dev/null || fail "Bun was installed but is not in $HOME/.bun/bin"
}

ensure_repo() {
  if [ -f "$CONFIGS_DIR/install/install.ts" ]; then
    info "Using the existing $CONFIGS_DIR (not updated)"
  elif [ -e "$CONFIGS_DIR" ]; then
    fail "$CONFIGS_DIR exists but is not the configs repo. Move it away and re-run."
  else
    info "Cloning $REPO_URL"
    git clone "$REPO_URL" "$CONFIGS_DIR"
  fi
}

main() {
  [ "$(uname -s)" = "Darwin" ] || fail "this script only supports macOS"

  ensure_command_line_tools
  ensure_bun
  ensure_repo
  cd "$CONFIGS_DIR"

  info "Previewing: nothing is changed yet"
  bun run dry-run || fail "the preview reported problems, so setup was not started"

  # Homebrew and chsh ask for a password, so setup needs a terminal
  if [ ! -t 0 ]; then
    info "No terminal to ask on. To install: cd $CONFIGS_DIR && bun run setup"
    return
  fi

  local answer=""
  read -r -p "Run the full setup now? [y/N] " answer || true
  case "$answer" in
    [yY] | [yY][eE][sS]) bun run setup --yes ;; # already asked
    *) info "Stopped. To install later: cd $CONFIGS_DIR && bun run setup" ;;
  esac
}

main "$@"
