# Configs

Configuration files for my preferred setup.

## Prerequisites

This installation system requires [Bun](https://bun.sh) to be installed.
Bun is used as the runner for installing and testing to verify the current environment.

```bash
# Install Bun (macOS, Linux, WSL)
curl -fsSL https://bun.sh/install | bash

# Verify installation
bun --version
```

## Install

Clone the repo, symlink folders/files in the relevant places.
This will ensure they stay in sync with this repo.

### New Mac

On a fresh Mac, run this in Terminal:

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/bradleymackey/configs/main/bootstrap.sh)"
```

It installs the Command Line Tools and Bun if missing, clones this repo to `~/configs`, previews
the setup, then asks before running it. It is safe to re-run. To do the same by hand:

```bash
# 1. Command Line Tools (git and compilers; `git` is only a stub until this is done)
xcode-select --install

# 2. Bun
curl -fsSL https://bun.sh/install | bash   # then open a new terminal

# 3. Clone over HTTPS (no SSH key yet; submodules use HTTPS too)
git clone https://github.com/bradleymackey/configs ~/configs
cd ~/configs

# 4. Preview, then install. Expect password prompts for Homebrew, `chsh`
#    (login shell -> /bin/bash) and casks that ship .pkg installers
bun run dry-run
bun run setup
```

Then:

- Log out and back in: key repeat, Dock position and the login shell apply on the next login
- Run `gh auth login`: `.gitconfig` uses it for GitHub over HTTPS, so private repos fail until then
- Create an SSH key, add it to GitHub, then
  `git -C ~/configs remote set-url origin git@github.com:bradleymackey/configs.git`
- Copy untracked secrets across by hand: `~/.bash_secrets` (sourced by `.bashrc`) and `~/.profile`,
  then `chmod 600 ~/.bash_secrets ~/.profile`
- Put settings for this machine only in `~/.bashrc.local` and `~/.gitconfig.local` (both optional).
  Installers often append to `~/.bashrc`, which is a link into this repo: `bun run verify` warns about it
- For iOS and macOS development, install Xcode from the App Store, then
  `sudo xcode-select -s /Applications/Xcode.app`. Setup only installs the Command Line Tools
- Install [Claude Code](https://claude.com/claude-code). Setup links its skills but not the app
- Turn on FileVault and the firewall if `bun run verify` says they are off. Setup leaves both to you,
  because a firewall can block servers on a Mac you only reach remotely
- If macFUSE asks on first use, allow it in System Settings → Privacy & Security
- Optional: `rm -rf ~/.bun` (Homebrew's `bun` replaces the bootstrap copy) and `fnm install --lts`
  (until then, Homebrew's `node` is used)
- `bun run verify`

Good to know: it needs Apple Silicon and an admin account. The first run is slow (`mactex-no-gui` is
several GB, and `luajit` builds from source). It also starts PostgreSQL at login. Touch ID approves
`sudo` afterwards, but not inside tmux, where it asks for the password.

### Commit Guard

This repo is public, so git hooks in `.githooks/` check every commit and push:

- **Private files**, by name: shell history, nvim undo data, databases, logs, SSH keys, `.env` and so on.
  The patterns are in `.githooks/private-paths`.
- **Secrets**, by content: [gitleaks](https://github.com/gitleaks/gitleaks) looks for known token
  formats, random-looking strings and pasted shell history. The rules are in `.gitleaks.toml`.

Setup turns the hooks on, and `bun run verify` fails if they are off. If gitleaks is missing, commits
are blocked. For a false positive, add a `gitleaks:allow` comment to the line.

`git commit --no-verify` skips the commit check, but the push check still covers that commit. The
guard can't recognise everything (a short password, for example), so still read the diff. If a
secret does get pushed, revoke it: deleting the commit is not enough.

Behind the hooks, CI (`.github/workflows/ci.yml`) scans every commit and runs the tests on each push,
and GitHub push protection rejects known token formats.

### Quick Start

```bash
# Clone the repository
git clone <repo-url> ~/configs
cd ~/configs

# Check status of symlinks (verification mode)
bun run verify

# Preview everything that would change (nothing is modified)
bun run dry-run

# Install everything that is missing (asks first; pass --yes to skip the question)
bun run setup

# Same, and update what is already installed. Preview with: bun run upgrade --dry-run
bun run upgrade

# Install only dotfiles (skip package installations)
bun run setup:dotfiles

# Install with verbose output
bun run setup:verbose
```

> The installer is deliberately **not** named `install`: `bun install` runs a
> package's `install` script, which would silently run the whole installer.

### Available Commands

All commands are available as `bun run` scripts:

```bash
# Verification & Installation
bun run verify          # Check symlinks + environment (no changes made)
bun run dry-run         # Preview every step, including brew/pnpm/rust/macOS settings
bun run setup           # Install what is missing (dotfiles + packages); asks first
bun run upgrade         # Same, and update installed packages; asks first
bun run setup:dotfiles  # Install only dotfiles (skip brew, rust, node, etc.)
bun run setup:verbose   # Install with detailed output
bun run usage           # Show detailed help and all options

# Development
bun run test            # Hermetic test suite + coverage gate (>= 95%)
bun run test:watch      # Run tests in watch mode
bun run test:env        # Opt-in read-only checks against this machine
bun run typecheck       # TypeScript type checking
bun run scan:history    # Scan every commit for secrets
```

### CLI Options

You can also call the installer directly with flags:

- `--verify`: Check status of all symlinks without making changes (non-destructive)
- `--dry-run` or `-d`: Preview changes without making any modifications
- `--skip-packages` or `-s`: Only create symlinks, skip package installations
- `--upgrade`: Also update packages that are already installed, and remove deprecated ones
- `--yes` or `-y`: Don't ask before installing (needed without a terminal)
- `--verbose` or `-v`: Show detailed output for all operations
- `--help` or `-h`: Display usage information

Each package step can also run on its own, and accepts the same flags:

```bash
bun install/install.ts --verify
bun install/install.ts --dry-run --verbose
bun install/macos/brew.ts --dry-run
bun install/rust.ts --dry-run
```

### Features

- **Dry-run everything**: Every command is declared read-only or mutating; in dry-run
  mode mutating commands are never executed, only reported, while read-only probes
  still run so the preview reflects the machine's real state
- **Verification Mode**: Check symlinks, stale links and required tools without making changes
- **Idempotent**: Safe to run multiple times without breaking existing setup
- **Backup Protection**: Automatically backs up existing files before replacing them, and puts them back if linking fails
- **No surprise upgrades**: `setup` only adds what is missing; `upgrade` updates the rest
- **Smart Symlinks**: Detects correct links, replaces dangling ones, never writes into linked directories
- **Type-safe**: Written in TypeScript with full type checking

### Testing

```bash
bun run test       # unit + integration + repo hygiene, with coverage gate
bun run test:env   # read-only checks against this machine (Brewfile health, --verify)
```

- `test/unit/`: every install module in-process, with a fake command runner and temp dirs
- `test/integration/`: the real CLI against a throwaway HOME and a fixture configs root;
  `dry-run-safety.test.ts` puts stub `brew`/`pnpm`/`rustup`/`defaults`/... on PATH and fails
  if a dry run executes anything but a read-only probe; `commit-guard.test.ts` tries to commit and
  push fake secrets and private files; `bootstrap.test.ts` runs `bootstrap.sh` with stubs
- `test/repo/`: the manifest covers everything tracked in `home/`, the Brewfile provides every
  required tool, no self-referential symlinks, vimdid stays gitignored

No test touches the real HOME, the real repo tree, or a real package manager.

I'm a fan of configs working, and working fast.
There may be better alternatives to some of these tools below, but they work well for me in my workflow.

## Setup

- OS: macOS arm64 (configs should be almost Linux compatible)
- Version Control: `git`
- Terminal:
  - Shell: `bash`, [`nushell`](https://www.nushell.sh)
  - Emulator: [`Ghostty`](https://ghostty.org)
  - Multiplexer: [`tmux`](https://github.com/tmux/tmux/wiki)
  - Colors: [`base16`](https://github.com/chriskempson/base16)
- Editors:
  - [`neovim`](https://neovim.io)
    - Package Manager: [`lazy.nvim`](https://github.com/folke/lazy.nvim)
    - File Explorer: [`neo-tree`](https://github.com/nvim-neo-tree/neo-tree.nvim)
    - Colors: [`base16-vim`](https://github.com/chriskempson/base16-vim)
    - LSP: Native with [`nvim-lspconfig`](https://github.com/neovim/nvim-lspconfig)
    - Linting: [`nvim-lint`](https://github.com/mfussenegger/nvim-lint)
    - Formatting: [`none-ls.nvim`](https://github.com/nvimtools/none-ls.nvim) (null-ls successor)
    - Completion: [`nvim-cmp`](https://github.com/hrsh7th/nvim-cmp)
    - Treesitter: [`nvim-treesitter`](https://github.com/nvim-treesitter/nvim-treesitter)
    - Auto-reload: Files automatically reload on external changes
    - (_see config files for complete plugin list_)
  - [`helix`](https://helix-editor.com)
- Shell Tools:
  - Package Manager: [`brew`](https://brew.sh)
  - Prompt: [`starship`](https://starship.rs)
  - Grep: [`ripgrep`](https://github.com/BurntSushi/ripgrep)
  - Git UI: [`lazygit`](https://github.com/jesseduffield/lazygit)
  - Node.js Version Manager: [`fnm`](https://github.com/Schniz/fnm)
  - Node.js Package Manager: [`pnpm`](https://pnpm.io)
  - Python Versioner: [`pyenv`](https://github.com/pyenv/pyenv)
  - Rust Versioner: [`rustup`](https://rustup.rs)

- Agent Skills: global skills for coding agents in [`skills/`](skills/README.md)

## Notes

- MacOS + tmux was slow on Intel but is fast on Apple Silicon. No clue why.
