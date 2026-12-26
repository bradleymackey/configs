/**
 * End-to-end tests of .githooks/: real `git commit` and `git push` in throwaway
 * repos. Fake secrets are built at runtime, or the guard would block this file.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { cleanupTempDirs, REPO_ROOT, tempDir } from "../helpers.ts";

const gitleaks = Bun.which("gitleaks");
const digest = (encoding: "hex" | "base64") => new Bun.CryptoHasher("sha256").update("fake secret for tests").digest(encoding);
const letters = digest("base64").replace(/[^A-Za-z0-9]/g, "");

const SECRETS: [string, string][] = [
  ["GitHub token", `token = "${"gh" + "p_"}${letters.slice(0, 36)}"`],
  ["private key", `${"-----BEGIN"} RSA PRIVATE KEY-----\n${letters.repeat(4)}\n${"-----END"} RSA PRIVATE KEY-----`],
  ["random string with a neutral name", `export THING="${letters.slice(0, 40)}"`],
  ["unquoted random string", `export THING=${letters.slice(0, 40)}`],
  ["hex string with a neutral name", `thing: ${digest("hex")}`],
  ["bash history", `${"#"}1766750000\ncd ~/work`],
  ["zsh history", `${":"} 1766750000:0;cd ~/work`],
];

const PRIVATE_FILES = [
  ".bash_history", ".bash_eternal_history", ".zsh_history", ".python_history", ".psql_history", "backup/.zsh_history.bak",
  ".histfile", ".viminfo", ".lesshst", ".bash_sessions/x.session", "nvim/main.shada", "notes.txt.swp",
  "home/.config/nvim/vimdid/%Users%me%notes.txt", "nushell/history.sqlite3", "data.db", "session.jsonl", "debug.log",
  ".bash_secrets", ".profile", ".netrc", ".npmrc", ".git-credentials", ".env", "app/.env.local", ".ssh/config", ".aws/credentials",
  ".claude/settings.json", "id_ed25519", "id_rsa.pub", "server.pem", "signing.p12", ".bashrc.backup.1766750000000", ".DS_Store",
];

let repo: string;
let env: Record<string, string>;

function git(...args: string[]) {
  const result = Bun.spawnSync(["git", "-C", repo, ...args], { env, stdout: "pipe", stderr: "pipe" });
  return { exitCode: result.exitCode, output: result.stdout.toString() + result.stderr.toString() };
}

function write(path: string, content: string) {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), content);
}

function commit(path: string, content: string, ...flags: string[]) {
  write(path, content);
  git("add", "-f", path);
  return git("commit", "-m", "test", ...flags);
}

beforeEach(() => {
  repo = tempDir("configs-guard-");
  const bin = tempDir("configs-guard-bin-");
  if (gitleaks) symlinkSync(gitleaks, join(bin, "gitleaks"));
  env = {
    HOME: tempDir("configs-home-"),
    PATH: `${bin}:/usr/bin:/bin`,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com",
  };
  git("init", "-q", "-b", "main");
  cpSync(join(REPO_ROOT, ".githooks"), join(repo, ".githooks"), { recursive: true });
  copyFileSync(join(REPO_ROOT, ".gitleaks.toml"), join(repo, ".gitleaks.toml"));
  git("config", "core.hooksPath", ".githooks");
});

afterEach(cleanupTempDirs);

describe("without gitleaks installed", () => {
  test("blocks the commit instead of skipping the scan", () => {
    env.PATH = "/usr/bin:/bin";
    const result = commit("ok.txt", "hello\n");
    expect(result.exitCode).not.toBe(0);
    expect(result.output).toContain("brew install gitleaks");
    expect(git("rev-parse", "--verify", "HEAD").exitCode).not.toBe(0);
  });

  test("blocks the commit when the scanner crashes", () => {
    const bin = tempDir();
    writeFileSync(join(bin, "gitleaks"), "#!/bin/sh\nexit 2\n");
    chmodSync(join(bin, "gitleaks"), 0o755);
    env.PATH = `${bin}:/usr/bin:/bin`;
    expect(commit("ok.txt", "hello\n").output).toContain("BLOCKED");
  });
});

describe("private files", () => {
  test("every sample path is blocked by name, even when empty and force-added", () => {
    const missed = PRIVATE_FILES.filter((path) => {
      write(path, "");
      git("add", "-f", path);
      const result = git("commit", "-m", "test");
      git("rm", "-q", "--cached", "-f", path);
      return result.exitCode === 0 || !result.output.includes("look private");
    });
    expect(missed).toEqual([]);
  });

  test("blocks binary files, which gitleaks skips", () => {
    expect(commit("undo/%Users%me%x", "Vim\u0000\u0001\u0002").output).toContain("%Users%me%x");
  });

  test("blocks renaming a harmless file to a private name", () => {
    commit("notes", "some notes\n", "--no-verify");
    git("mv", "notes", ".bash_history");
    expect(git("commit", "-m", "rename").output).toContain(".bash_history");
  });

  test("allows deleting a private file that was committed earlier", () => {
    commit(".bash_history", "ls\n", "--no-verify");
    git("rm", "-q", ".bash_history");
    expect(git("commit", "-m", "remove").output).not.toContain("look private");
  });
});

describe.skipIf(!gitleaks)("secrets", () => {
  test("allows ordinary config changes", () => {
    const result = commit("home/.bashrc", 'export PATH="$HOME/.local/bin:$PATH"\nPlug "hrsh7th/cmp-nvim-lsp-signature-help"\n');
    expect(result.output).not.toContain("BLOCKED");
    expect(result.exitCode).toBe(0);
  });

  test.each(SECRETS)("blocks a %s without printing it", (_, content) => {
    const result = commit("home/config.txt", `${content}\n`);
    expect(result.exitCode).not.toBe(0);
    expect(result.output).toContain("possible secret found");
    expect(result.output).not.toContain(letters.slice(5, 30));
    expect(result.output).not.toContain(digest("hex"));
  });

  test("blocks `git commit -a`", () => {
    commit("a.txt", "hello\n");
    write("a.txt", `${SECRETS[0][1]}\n`);
    expect(git("commit", "-am", "test").output).toContain("possible secret found");
  });

  test("a gitleaks:allow comment lets a false positive through", () => {
    expect(commit("a.txt", `${SECRETS[2][1]} # ${"gitleaks"}:allow\n`).exitCode).toBe(0);
  });
});

describe.skipIf(!gitleaks)("pre-push", () => {
  let remote: string;
  const remoteHas = (branch: string) => git("ls-remote", "--exit-code", remote, branch).exitCode === 0;

  beforeEach(() => {
    remote = tempDir("configs-remote-");
    Bun.spawnSync(["git", "init", "-q", "--bare", remote], { env });
    git("remote", "add", "origin", remote);
    commit("ok.txt", "hello\n");
  });

  test("pushes clean commits and can delete a branch", () => {
    expect(git("push", "origin", "main", "main:extra").exitCode).toBe(0);
    expect(git("push", "origin", ":extra").exitCode).toBe(0);
    expect(remoteHas("main")).toBe(true);
    expect(remoteHas("extra")).toBe(false);
  });

  test.each([
    ["secret", "a.txt", `${SECRETS[0][1]}\n`],
    ["private file", ".bash_history", "ls\n"],
  ])("blocks a %s committed with --no-verify, even if a later commit removes it", (_, path, content) => {
    git("push", "origin", "main");
    commit(path, content, "--no-verify");
    git("rm", "-q", path);
    git("commit", "-m", "remove", "--no-verify");

    expect(git("push", "origin", "main:feature").output).toContain("BLOCKED");
    expect(remoteHas("feature")).toBe(false);
  });

  test("checks every branch being pushed, not just the first", () => {
    git("branch", "a-clean");
    git("checkout", "-q", "-b", "z-dirty");
    commit("a.txt", `${SECRETS[0][1]}\n`, "--no-verify");
    expect(git("push", "origin", "a-clean", "z-dirty").output).toContain("BLOCKED");
    expect(remoteHas("a-clean")).toBe(false);
  });
});

describe("this repo", () => {
  const files = Bun.spawnSync(["git", "-C", REPO_ROOT, "ls-files", "-z", "--cached", "--others", "--exclude-standard"])
    .stdout.toString().split("\0").filter(Boolean);

  test("has no private files that are tracked or about to be", () => {
    const patterns = readFileSync(join(REPO_ROOT, ".githooks", "private-paths"), "utf8").trim().split("\n").map((p) => new RegExp(p, "i"));
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((f) => patterns.some((p) => p.test(f)))).toEqual([]);
  });

  test.skipIf(!gitleaks)("has no secrets in files that are tracked or about to be", async () => {
    const copy = tempDir("configs-scan-");
    for (const file of files) {
      const source = Bun.file(join(REPO_ROOT, file));
      if (await source.exists()) await Bun.write(join(copy, file), source);
    }
    const scan = Bun.spawnSync([gitleaks!, "dir", "--config", join(REPO_ROOT, ".gitleaks.toml"), "--redact", "--no-banner", "--verbose", "."], { cwd: copy });
    expect(scan.stdout.toString()).toBe("");
    expect(scan.exitCode).toBe(0);
  });
});
