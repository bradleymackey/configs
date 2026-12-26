# Shared by pre-commit and pre-push. This repo is public, so both fail closed.

hooks_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

block() {
  printf '\nBLOCKED: %s\n' "$1" >&2
  exit 1
}

# Reads NUL-separated paths on stdin. Separate from gitleaks, which skips binary
# files (nvim undo data, SQLite, .p12) and cannot recognise shell history by name.
check_paths() {
  local matches status=0
  matches="$(tr '\0' '\n' | LC_ALL=C grep -iE -f "$hooks_dir/private-paths")" || status=$?
  [ "$status" -le 1 ] || block "could not check file names against .githooks/private-paths"
  [ -z "$matches" ] && return
  printf '%s\n' "$matches" | sort -u >&2
  block "these files look private (patterns: .githooks/private-paths)."
}

# Scans content for known token formats and high-entropy strings.
check_content() {
  command -v gitleaks >/dev/null || block "gitleaks is not installed, so secrets can't be checked. Run: brew install gitleaks"
  gitleaks git --config "$hooks_dir/../.gitleaks.toml" --redact --no-banner --log-level warn --verbose "$@" . </dev/null >&2 ||
    block "possible secret found, or the scan failed. For a false positive, add a gitleaks:allow comment to that line."
}
