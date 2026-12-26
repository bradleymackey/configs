import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, symlinkSync, writeFileSync } from "fs";
import { join } from "path";
import { findStaleLinks, REQUIRED_TOOLS } from "../../install/checks.ts";
import { cleanupTempDirs, makeFixtureRoot, tempDir } from "../helpers.ts";

afterEach(cleanupTempDirs);

describe("findStaleLinks", () => {
  test("reports dangling links and unmanaged links into the configs root", () => {
    const home = tempDir();
    const root = makeFixtureRoot();
    mkdirSync(join(home, ".config"));
    symlinkSync(join(root, "home", ".config", "old-terminal"), join(home, ".config", "old-terminal")); // removed config
    symlinkSync("configs/home/.config/stylua", join(home, ".config", "stylua")); // broken relative link
    symlinkSync(join(root, "home", ".vimrc"), join(home, ".old-vimrc")); // valid, but not in the manifest
    symlinkSync(join(root, "home", ".bashrc"), join(home, ".bashrc")); // managed
    symlinkSync("/usr/bin", join(home, "bin")); // unrelated, valid
    symlinkSync(root, join(home, "configs-link")); // the root itself
    writeFileSync(join(home, "plain"), "");

    const stale = findStaleLinks(home, root, new Set([join(home, ".bashrc")]));

    expect(stale.map((s) => [s.path.slice(home.length), s.reason])).toEqual([
      ["/.old-vimrc", "not managed by configs"],
      ["/configs-link", "not managed by configs"],
      ["/.config/old-terminal", "dangling"],
      ["/.config/stylua", "dangling"],
    ]);
  });

  test.each([".claude/skills", ".agents/skills"])("reports removed skills still linked in ~/%s", (dir) => {
    const home = tempDir();
    const root = makeFixtureRoot();
    mkdirSync(join(home, dir), { recursive: true });
    symlinkSync(join(root, "skills", "removed"), join(home, dir, "removed"));
    symlinkSync(join(root, "skills", "file-pr"), join(home, dir, "old-name"));
    mkdirSync(join(home, dir, "not-ours"));

    expect(findStaleLinks(home, root, new Set()).map((s) => [s.path, s.reason])).toEqual([
      [join(home, dir, "old-name"), "not managed by configs"],
      [join(home, dir, "removed"), "dangling"],
    ]);
  });

  test("copes with a missing ~/.config", () => {
    expect(findStaleLinks(tempDir(), "/configs", new Set())).toEqual([]);
  });
});

describe("REQUIRED_TOOLS", () => {
  test("covers the tools the shell and editor configs rely on", () => {
    for (const tool of ["nvim", "tmux", "git-lfs", "hx", "nu", "stylua", "starship", "fnm", "pyenv", "go"]) {
      expect(REQUIRED_TOOLS).toHaveProperty(tool);
    }
  });
});
