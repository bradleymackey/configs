/**
 * What `verify` checks. To add a check, write a function that returns its
 * results and put it in SETUP_CHECKS or ENVIRONMENT_CHECKS; counting, printing
 * and the exit code follow from the results.
 */

import { existsSync, readdirSync, statSync } from "fs";
import { dirname, join, resolve } from "path";
import type { Context } from "./lib/context.ts";
import { lexists, readLink, verifySymlink, type VerifyStatus } from "./lib/fs-ops.ts";
import { currentHooksPath, HOOKS_PATH } from "./git-hooks.ts";
import { touchIdState } from "./macos/touch-id.ts";
import { AGENT_SKILL_DIRS } from "./skills.ts";
import { findEmptySubmodules } from "./submodules.ts";
import { getSymlinks } from "./symlinks.ts";

export type CheckResult = { ok: true; message: string } | { ok: false; message: string; problem: string };
export type Check = (ctx: Context) => CheckResult[] | Promise<CheckResult[]>;

const pass = (message: string): CheckResult => ({ ok: true, message: `OK: ${message}` });
/** `problem` is the heading this is counted under in the totals */
const fail = (problem: string, message: string): CheckResult => ({ ok: false, message, problem });

/**
 * Tools the configs depend on, and where each comes from. The repo hygiene
 * test checks every `brew:` provider is actually in the Brewfile.
 */
export const REQUIRED_TOOLS: Record<string, string> = {
  brew: "homebrew",
  nvim: "brew:neovim",
  tmux: "brew:tmux",
  git: "brew:git",
  "git-lfs": "brew:git-lfs",
  gitleaks: "brew:gitleaks",
  rg: "brew:ripgrep",
  fzf: "brew:fzf",
  starship: "brew:starship",
  lazygit: "brew:lazygit",
  fnm: "brew:fnm",
  node: "fnm",
  pnpm: "brew:pnpm",
  deno: "brew:deno",
  bun: "brew:oven-sh/bun/bun",
  go: "brew:go",
  hx: "brew:helix",
  nu: "brew:nushell",
  stylua: "brew:stylua",
  pyenv: "brew:pyenv",
  rustup: "rust.ts",
  cargo: "rust.ts",
  rustc: "rust.ts",
};

/** Untracked files that may hold secrets, relative to HOME */
export const PRIVATE_FILES = [".bash_secrets", ".profile"];

export type StaleLink = { path: string; linkTarget: string; reason: "dangling" | "not managed by configs" };

/**
 * Symlinks in ~, ~/.config and the agent skill directories that are dangling,
 * or point into the configs repo without being in the manifest (e.g. left
 * behind by a removed config or skill).
 */
export function findStaleLinks(home: string, configsRoot: string, managedTargets: Set<string>): StaleLink[] {
  const stale: StaleLink[] = [];
  for (const dir of [home, ...[".config", ...AGENT_SKILL_DIRS].map((d) => join(home, d))]) {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      continue;
    }
    for (const entry of entries.sort()) {
      const path = join(dir, entry);
      const linkTarget = readLink(path);
      if (linkTarget === null || managedTargets.has(path)) continue;
      if (!existsSync(path)) {
        stale.push({ path, linkTarget, reason: "dangling" });
        continue;
      }
      const resolved = resolve(dirname(path), linkTarget);
      if (resolved === configsRoot || resolved.startsWith(configsRoot + "/")) {
        stale.push({ path, linkTarget, reason: "not managed by configs" });
      }
    }
  }
  return stale;
}

const LINK_PROBLEMS: Record<Exclude<VerifyStatus, "ok">, string> = {
  missing: "Missing",
  wrong: "Wrong target",
  "not-symlink": "Not a symlink",
  "source-missing": "Source missing",
};

const checkSymlinks: Check = (ctx) =>
  getSymlinks(ctx.configsRoot, ctx.home, ctx.platform).map((link) => {
    const { status, message } = verifySymlink(link);
    return status === "ok" ? { ok: true, message } : fail(LINK_PROBLEMS[status], message);
  });

const checkStaleLinks: Check = (ctx) => {
  const managed = new Set(getSymlinks(ctx.configsRoot, ctx.home, ctx.platform).map((l) => l.target));
  return findStaleLinks(ctx.home, ctx.configsRoot, managed).map((s) =>
    fail("Stale link", `Stale link: ${s.path} -> ${s.linkTarget} (${s.reason})`),
  );
};

const checkSubmodules: Check = (ctx) =>
  findEmptySubmodules(ctx.configsRoot).map((path) => fail("Submodule not checked out", `Submodule not checked out: ${path}`));

// This repo is public: a clone without the guard could publish a secret
const checkCommitGuard: Check = async (ctx) => {
  if (!existsSync(join(ctx.configsRoot, ".git"))) return [];
  return (await currentHooksPath(ctx)) === HOOKS_PATH
    ? [pass("commit guard is on")]
    : [fail("Commit guard off", "Commit guard is off: secrets would not be blocked")];
};

/** Any problem here makes `verify` fail. `setup` fixes all of them except stale links. */
export const SETUP_CHECKS: Check[] = [checkSymlinks, checkStaleLinks, checkSubmodules, checkCommitGuard];

const env = (ok: boolean, good: string, bad: string): CheckResult => (ok ? pass(good) : fail("issue", bad));

const checkShell: Check = (ctx) => {
  const shell = ctx.env.SHELL || "";
  return [
    env(Boolean(ctx.env.TMUX), "Inside tmux session", "Not inside tmux"),
    env(shell.endsWith("/bash"), `Default shell is bash (${shell})`, `Default shell is not bash (${shell || "unknown"})`),
  ];
};

const checkGitRemote: Check = async (ctx) => {
  const remote = await ctx.runner.run(["git", "-C", ctx.configsRoot, "remote", "get-url", "origin"], { mutates: false });
  if (remote.exitCode !== 0) return [fail("issue", "Could not determine git remote URL")];
  const url = remote.stdout.trim();
  return [env(url.startsWith("git@"), `Git remote uses SSH (${url})`, `Git remote uses HTTPS, not SSH (${url})`)];
};

const checkTools: Check = (ctx) =>
  Object.keys(REQUIRED_TOOLS).map((tool) => env(ctx.runner.which(tool) !== null, `${tool} is installed`, `${tool} is not installed`));

const checkPrivateFiles: Check = (ctx) =>
  PRIVATE_FILES.filter((name) => existsSync(join(ctx.home, name))).map((name) => {
    const isPrivate = (statSync(join(ctx.home, name)).mode & 0o077) === 0;
    return env(isPrivate, `~/${name} is private`, `~/${name} is open to other users (run: chmod 600 ~/${name})`);
  });

const FIREWALL = "/usr/libexec/ApplicationFirewall/socketfilterfw";

/**
 * Setup leaves FileVault and the firewall to you: FileVault shows a recovery key
 * to save, and the firewall could cut off a Mac you only reach remotely.
 */
const checkMacSecurity: Check = async (ctx) => {
  if (ctx.platform !== "darwin") return [];
  const read = async (cmd: string[]) => (await ctx.runner.run(cmd, { mutates: false })).stdout;
  return [
    env((await read(["fdesetup", "status"])).includes("FileVault is On"), "FileVault is on", "FileVault is off: the disk is not encrypted (System Settings → Privacy & Security)"),
    env(/State = [12]/.test(await read([FIREWALL, "--getglobalstate"])), "firewall is on", `Firewall is off (run: sudo ${FIREWALL} --setglobalstate on)`),
    env((await touchIdState(ctx)) === "on", "Touch ID works for sudo", "Touch ID for sudo is off (run: bun install/macos/touch-id.ts)"),
  ];
};

// Installers append to ~/.bashrc and friends, which are links into this public repo
const checkEditedDotfiles: Check = async (ctx) => {
  const status = await ctx.runner.run(["git", "-C", ctx.configsRoot, "status", "--porcelain", "--", "home"], { mutates: false });
  const edited = [...status.stdout.matchAll(/^.{2} (home\/.+)$/gm)].map((m) => m[1]);
  return edited.map((path) =>
    fail("issue", `Uncommitted change: ${path} (if an installer did this, move it to ~/.bashrc.local or ~/.gitconfig.local)`),
  );
};

const checkFzf: Check = (ctx) => {
  if (!ctx.runner.which("brew")) return [];
  const fix = "$(brew --prefix)/opt/fzf/install --key-bindings --completion --no-update-rc";
  return [env(lexists(join(ctx.home, ".fzf.bash")), "fzf shell completions installed", `fzf shell completions not installed (run: ${fix})`)];
};

/** Problems here are reported but don't make `verify` fail */
export const ENVIRONMENT_CHECKS: Check[] = [checkShell, checkGitRemote, checkTools, checkPrivateFiles, checkMacSecurity, checkEditedDotfiles, checkFzf];
