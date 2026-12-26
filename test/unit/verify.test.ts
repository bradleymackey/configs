import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "fs";
import { join } from "path";
import { safeSymlink } from "../../install/lib/fs-ops.ts";
import { getSymlinks } from "../../install/symlinks.ts";
import { REQUIRED_TOOLS } from "../../install/checks.ts";
import { runVerify } from "../../install/verify.ts";
import { cleanupTempDirs, FakeRunner, makeCtx, makeFixtureRoot } from "../helpers.ts";

afterEach(cleanupTempDirs);

describe("runVerify with custom checks", () => {
  const broken = (problem: string) => () => [{ ok: false as const, message: "x", problem }];
  const fine = () => [{ ok: true as const, message: "OK: y" }];

  test("any setup problem fails and is counted, without registering its kind anywhere", async () => {
    const ctx = makeCtx();
    expect(await runVerify(ctx, [fine, broken("New problem"), broken("New problem")], [])).toBe(1);
    expect(ctx.logger.text()).toContain("2 New problem");
    expect(ctx.logger.text()).toContain("1 OK");
  });

  test("an environment problem is only reported", async () => {
    const ctx = makeCtx();
    expect(await runVerify(ctx, [fine], [broken("issue")])).toBe(0);
    expect(ctx.logger.text()).toContain("1 issue");
  });
});

describe("runVerify", () => {
  const ALL_TOOLS = new Set([...Object.keys(REQUIRED_TOOLS)]);

  function setup(options: { tools?: Set<string>; env?: Record<string, string>; remote?: object; fzf?: boolean; secure?: boolean; edited?: string } = {}) {
    const root = makeFixtureRoot();
    const fake = new FakeRunner(options.tools ?? ALL_TOOLS)
      .on("fdesetup", { stdout: options.secure === false ? "FileVault is Off.\n" : "FileVault is On.\n" })
      .on("/usr/libexec/ApplicationFirewall", { stdout: `Firewall (State = ${options.secure === false ? 0 : 1})\n` })
      .on("cat /etc/pam.d/sudo_local", { stdout: options.secure === false ? "" : "auth sufficient pam_tid.so\n" })
      .on(`git -C ${root} status`, { stdout: options.edited ?? "" })
      .on("git -C", options.remote ?? { stdout: "git@github.com:me/configs.git\n" });
    const ctx = makeCtx({ configsRoot: root, fake, env: { TMUX: "1", SHELL: "/bin/bash", ...options.env } });
    if (options.fzf ?? true) writeFileSync(join(ctx.home, ".fzf.bash"), "");
    const install = () => {
      for (const link of getSymlinks(root, ctx.home, ctx.platform)) safeSymlink(makeCtx({ home: ctx.home, configsRoot: root }), link);
    };
    return { ctx, fake, root, install };
  }

  test("passes everything on a fully configured machine", async () => {
    const { ctx, fake, install } = setup();
    install();
    expect(await runVerify(ctx)).toBe(0);
    expect(ctx.logger.text()).toContain("All checks passed!");
    expect(fake.mutatingCommands()).toEqual([]);
  });

  test("environment issues are reported but don't fail verification", async () => {
    const { ctx, install } = setup({
      tools: new Set(["brew"]),
      env: { TMUX: "", SHELL: "/bin/zsh" },
      remote: { stdout: "https://github.com/me/configs.git\n" },
      fzf: false,
    });
    install();

    expect(await runVerify(ctx)).toBe(0);
    const text = ctx.logger.text();
    expect(text).toContain("Not inside tmux");
    expect(text).toContain("Default shell is not bash (/bin/zsh)");
    expect(text).toContain("Git remote uses HTTPS, not SSH");
    expect(text).toContain("nvim is not installed");
    expect(text).toContain("fzf shell completions not installed");
    expect(text).toContain("Setup is correct");
  });

  test("handles an unknown shell, an unreadable remote and no brew", async () => {
    const tools = new Set([...ALL_TOOLS].filter((t) => t !== "brew"));
    const { ctx, install } = setup({ tools, env: { SHELL: "" }, remote: { exitCode: 128 } });
    install();
    expect(await runVerify(ctx)).toBe(0);
    expect(ctx.logger.text()).toContain("Default shell is not bash (unknown)");
    expect(ctx.logger.text()).toContain("Could not determine git remote URL");
    expect(ctx.logger.text()).not.toContain("fzf shell completions");
    expect(ctx.logger.text()).toContain("3 issues");
  });

  test("reports missing macOS protections, and changes none of them", async () => {
    const { ctx, fake, install } = setup({ secure: false });
    install();
    expect(await runVerify(ctx)).toBe(0);
    for (const line of ["FileVault is off", "Firewall is off", "Touch ID for sudo is off", "3 issues"]) expect(ctx.logger.text()).toContain(line);
    expect(fake.mutatingCommands()).toEqual([]);
  });

  test("warns when an installer edited a tracked dotfile", async () => {
    const { ctx, install } = setup({ edited: " M home/.bashrc\n" });
    install();
    expect(await runVerify(ctx)).toBe(0);
    expect(ctx.logger.text()).toContain("Uncommitted change: home/.bashrc");
  });

  test("warns when a file that may hold secrets is open to other users", async () => {
    const { ctx, install } = setup();
    install();
    const path = join(ctx.home, ".bash_secrets");
    writeFileSync(path, "");
    chmodSync(path, 0o644);
    await runVerify(ctx);
    expect(ctx.logger.text()).toContain("run: chmod 600 ~/.bash_secrets");

    chmodSync(path, 0o600);
    await runVerify(ctx);
    expect(ctx.logger.text()).toContain("OK: ~/.bash_secrets is private");
  });

  test("fails when a submodule is not checked out", async () => {
    const { ctx, root, install } = setup();
    install();
    writeFileSync(join(root, ".gitmodules"), '[submodule "x"]\n\tpath = home/x\n');
    expect(await runVerify(ctx)).toBe(1);
    expect(ctx.logger.text()).toContain("Submodule not checked out: home/x");
    expect(ctx.logger.text()).toContain("1 Submodule not checked out");
  });

  test.each([
    [".githooks\n", 0, "OK: commit guard is on"],
    ["", 1, "1 Commit guard off"],
    ["/elsewhere\n", 1, "1 Commit guard off"],
  ])("checks the commit guard in a git repo (core.hooksPath %j)", async (stdout, exitCode, message) => {
    const { ctx, root, install, fake } = setup({ remote: { stdout } });
    install();
    mkdirSync(join(root, ".git"));
    expect(await runVerify(ctx)).toBe(exitCode);
    expect(ctx.logger.text()).toContain(message);
    expect(fake.mutatingCommands()).toEqual([]);
  });

  test("fails with a count per problem type", async () => {
    const { ctx, root, install } = setup();
    install();
    rmSync(join(ctx.home, ".bashrc"));
    symlinkSync("/wrong", join(ctx.home, ".bashrc"));
    rmSync(join(ctx.home, ".vimrc"));
    writeFileSync(join(ctx.home, ".vimrc"), "");
    rmSync(join(ctx.home, ".tmux.conf"));
    rmSync(join(root, "home", ".lldbinit"));
    symlinkSync(join(root, "home", "gone"), join(ctx.home, ".stale"));

    expect(await runVerify(ctx)).toBe(1);
    const text = ctx.logger.text();
    for (const line of ["1 Missing", "1 Wrong target", "1 Not a symlink", "1 Source missing", "1 Stale link"]) {
      expect(text).toContain(line);
    }
    expect(text).toContain("Run 'bun run setup' to fix");
  });
});
