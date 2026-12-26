# Installation System Documentation

This document describes the Bun-based installation system for managing dotfiles and development environment configuration.

## Overview

- **Dry-run everything**: every step (symlinks, macOS settings, Homebrew, pnpm, Rust) previews its changes
- **Verification mode**: check symlinks, stale links and required tools without making changes
- **Idempotency**: safe to run multiple times
- **Backup protection**: existing files are backed up before being replaced
- **Tested**: unit tests for every module, CLI integration tests, and a coverage gate

## Architecture

```
bootstrap.sh        New Mac: Command Line Tools, Bun, clone, preview, then ask to run setup
.githooks/          Commit guard: blocks secrets and private files (rules in .gitleaks.toml)
install/
  install.ts        CLI entry point: install / --dry-run / --verify
  steps.ts          Every step setup runs, in order
  symlinks.ts       The symlink manifest (single source of truth)
  skills.ts         Finds the skills in skills/ and links them for each agent
  checks.ts         Every check verify runs, stale-link detection, required tools
  verify.ts         Runs the checks, prints totals, sets the exit code
  submodules.ts     Checks out the git submodules
  git-hooks.ts      Turns on the commit guard (core.hooksPath)
  node.ts           Global pnpm packages (+ deprecation audit)
  rust.ts           rustup, components, cargo tools
  macos/macos.ts    macOS `defaults` settings, login shell (`chsh` to /bin/bash)
  macos/touch-id.ts Touch ID for `sudo` (installs macos/sudo_local as /etc/pam.d/sudo_local)
  macos/brew.ts     Homebrew, Brewfile bundle, fzf bindings, Brewfile audit
  lib/context.ts    Context passed to every step (dry-run flag, HOME, runner, log, summary)
  lib/runner.ts     Command runner; the dry-run runner never executes mutating commands
  lib/fs-ops.ts     Symlink/directory operations (lstat + symlinkSync, backups)
  lib/installer-script.ts  Download an installer script, then run it only if that worked
  lib/step.ts       Runs a step and folds its result into the summary
  lib/summary.ts    End-of-run summary table
  lib/versions.ts   Before/after version reporting for upgrades
  lib/standalone.ts Lets each step run on its own with the same flags
```

### How dry-run works

Every command is run through `ctx.runner.run(cmd, { mutates })`. In dry-run mode the runner is
wrapped by `createDryRunRunner`: commands with `mutates: false` (e.g. `brew bundle check`,
`defaults read`, `pnpm list`) still run so the preview reflects the real machine, while
commands with `mutates: true` are only printed as `Would run: …`. Filesystem changes in
`lib/fs-ops.ts` check `ctx.dryRun` the same way. The summary marks previewed changes as
**Would change**.

### Setup and upgrade

`setup` only adds what is missing. `upgrade` (`ctx.upgrade`) also updates Homebrew packages, pnpm
globals, Rust and cargo tools, and removes deprecated ones. Homebrew may still upgrade a dependency
when a newly installed package needs it. Both ask first, unless `--yes` is passed.

A run is not atomic: a failed step is reported, the rest still run, and the exit code is 1. Fix the
cause and run it again; finished steps are left alone. Within that:

- If a link can't be created, the file it was replacing is put back
- Installer scripts run only after a complete download (`lib/installer-script.ts`)

## New Mac

`bootstrap.sh` does the bootstrap order in "New Mac" in `README.md` (Command Line Tools, Bun, HTTPS
clone, setup); the manual follow-ups are listed there too. Things setup handles for a fresh machine:

- The Homebrew installer and `chsh` run with the terminal's stdin (`interactive: true`), so they
  can prompt for a password; without a TTY the Homebrew installer aborts on `sudo`
- rustup is installed with `--no-modify-path`, so it never appends to `~/.bashrc` /
  `~/.bash_profile` (symlinks into this repo)
- `PNPM_HOME` is set, and its `bin/` put on `PATH`, for the run if missing (setup is usually launched from zsh on a new Mac)
- fzf's install script runs when `~/.fzf.bash` (what `.bashrc` sources) is missing

## Usage

```bash
bun run verify          # Check status (recommended first step)
bun run dry-run         # Preview every change
bun run setup           # Install what is missing (asks first)
bun run upgrade         # Same, and update what is installed (asks first)
bun run setup:dotfiles  # Install only dotfiles (skip packages)
bun run setup:verbose   # Verbose output
bun run usage           # Show detailed help
```

Individual steps can run standalone and accept the same flags:

```bash
bun install/macos/brew.ts --dry-run
bun install/macos/macos.ts --dry-run
bun install/node.ts --dry-run
bun install/rust.ts --dry-run
```

`CONFIGS_ROOT` overrides the repo location (used by the tests to point at a fixture).

## Key Features

### Verification Mode

```bash
bun run verify
```

Output shows:
- ✓ **OK** (green): Symlink correctly points to source
- ✗ **Missing** (red): Symlink doesn't exist yet
- ✗ **Wrong target** (red): Symlink points to the wrong location (or nowhere)
- ✗ **Not a symlink** (red): Regular file/directory exists instead
- ✗ **Source missing** (red): Source file doesn't exist in configs
- ✗ **Stale link** (red): A symlink in `~`, `~/.config`, `~/.claude/skills` or `~/.agents/skills`
  that is dangling, or points into this repo but isn't in the manifest (e.g. left behind by a
  removed config or skill)
- ✗ **Submodule not checked out** (red): The submodule's directory has no files
- ✗ **Commit guard off** (red): The hooks in `.githooks/` are not enabled for this clone

It also checks the environment (tmux, bash as login shell, SSH git remote, required tools,
fzf bindings, permissions of `~/.bash_secrets` and `~/.profile`, FileVault, firewall, Touch ID for `sudo`,
uncommitted changes in `home/`). Environment issues are reported but don't fail verification.

Exit codes:
- `0`: Symlinks, submodules and the commit guard are all fine
- `1`: Any problem listed above (run `bun run setup` to fix; remove stale links by hand)

### Idempotency and Backups

- Correct symlinks are detected and left untouched
- Anything else at a target (file, directory, wrong or dangling link) is renamed to
  `<target>.backup.<timestamp>` before the link is created. Skills are moved to
  `~/.claude/skills.backup/` or `~/.agents/skills.backup/` instead, so agents don't load the backup
- A failed submodule update is reported in the summary and makes setup exit with 1
- Links are created with `symlinkSync`, so an existing directory link is never followed
  (the old `ln -s` implementation could write links *inside* the repo)

## Symlinks Created

The manifest lives in `install/symlinks.ts`.

### Home Directory
- `.bash_profile`, `.bashrc` → Bash login and interactive configuration
- `.tmux.conf` → tmux configuration
- `.vimrc` → Vim configuration
- `.lldbinit` → LLDB debugger configuration
- `.gitconfig`, `.gitignore` → Git configuration and global ignore patterns
- `.my_scripts/` → Custom shell scripts
- `.vimdid` → Neovim undo history (`home/.config/nvim/vimdid`, gitignored)

### ~/.config Directory
- `nvim/` → Neovim configuration
- `base16-shell/` → Base16 color scheme (submodule)
- `helix/` → Helix editor configuration
- `swift_po/` → Swift debugging tools (submodule)
- `starship.toml` → Starship prompt
- `stylua.toml` → StyLua (Lua formatter used by Neovim) global config

### Agent Skills
- Each folder in `skills/` → `~/.claude/skills/<name>` and `~/.agents/skills/<name>`
  (found automatically by `install/skills.ts`; see `skills/README.md`)

### macOS Specific
- `~/Library/Application Support/nushell/config.nu` and `env.nu`
- `~/Library/Application Support/com.mitchellh.ghostty/config` → Ghostty terminal

### Tracked but not linked
Listed in `UNLINKED_ENTRIES` in `install/symlinks.ts`: `home/Brewfile` (used by `brew.ts`),
`home/README.md`, and `home/.config/vscode` (kept for reference).

## Testing

```bash
bun run test        # unit + integration + repo hygiene, with coverage gate
bun run test:env    # opt-in, read-only checks against this machine
bun run typecheck   # tsc --noEmit
```

- **`test/unit/`**: imports every module in-process with a `FakeRunner` (scripted command
  responses + call log) and temp-dir HOME/configs roots. Each step is tested in normal and
  dry-run mode, including "no mutating command ran" assertions.
- **`test/integration/install.test.ts`**: the real CLI against a throwaway HOME and a fixture
  configs root: backups, idempotency (by inode), dangling links, concurrency, verify states.
- **`test/integration/dry-run-safety.test.ts`**: full `--dry-run` (and each standalone script)
  with stub `brew`/`pnpm`/`npm`/`rustup`/`cargo`/`defaults`/`curl`/`git` on PATH; fails if
  anything other than a read-only probe ran, or if HOME or the fixture changed.
- **`test/integration/commit-guard.test.ts`**: real commits and pushes of fake secrets and private
  files in throwaway repos, plus a scan of this repo's files. Secret tests are skipped without gitleaks.
- **`test/integration/bootstrap.test.ts`**: `bootstrap.sh` under `/bin/bash` with stubs and a
  throwaway HOME, including the prompt in a pseudo-terminal.
- **`test/repo/hygiene.test.ts`**: every tracked entry in `home/` is linked or explicitly
  excluded, no self-referential symlinks, vimdid stays gitignored, the Brewfile provides every
  required tool and taps every third-party formula, no npm lifecycle scripts.
- **`test/env/`**: skipped unless `CONFIGS_ENV_TESTS=1` (set by `bun run test:env`). Runs
  everything in dry-run mode against the real machine: Brewfile audit, Brewfile installed,
  and `--verify` if this checkout is the one linked into HOME.

`bunfig.toml` sets the coverage threshold (95% lines and functions per file), enforced by
`bun run test`.

## Shell Configuration (Bash Only)

This configuration uses **bash** exclusively; there is no zsh configuration.

## Contributing

When adding new features:

1. Put it in the one place that lists its kind:

   | To add | Change |
   |---|---|
   | A skill | Add the folder to `skills/` |
   | An agent that reads skills | `AGENT_SKILL_DIRS` in `install/skills.ts` |
   | A dotfile | `install/symlinks.ts` (or `UNLINKED_ENTRIES` if intentionally not linked) |
   | A setup step | A new module, listed in `install/steps.ts` |
   | A `verify` check | `SETUP_CHECKS` or `ENVIRONMENT_CHECKS` in `install/checks.ts` |
   | A Homebrew, pnpm or cargo package | `home/Brewfile`, `NODE_PACKAGES` or `CARGO_TOOLS` |

2. Declare every command's `mutates` flag correctly so dry-run stays safe
3. Add unit tests in `test/unit/` (both normal and dry-run paths)
4. Run `bun run test`, `bun run typecheck`, `bun run dry-run`, and `bun run verify`

## Troubleshooting

### "Bun is not installed"
Install Bun: `curl -fsSL https://bun.sh/install | bash`

### "Source does not exist"
A manifest source is missing from `home/`. For submodules, run
`git submodule update --init --recursive`.

### "Stale link"
Remove the listed symlink by hand once you've confirmed it's not needed.

### Tests failing
Run a single file for detail: `bun test test/unit/fs-ops.test.ts`.
