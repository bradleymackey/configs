import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { AGENT_SKILL_DIRS, findSkills, getSkillLinks } from "../../install/skills.ts";
import { getSymlinks } from "../../install/symlinks.ts";
import { addSkills, cleanupTempDirs, tempDir } from "../helpers.ts";

afterEach(cleanupTempDirs);

describe("findSkills", () => {
  test("finds every folder with a SKILL.md, ignoring files and other folders", () => {
    const root = tempDir();
    addSkills(root, ["zebra", "alpha"]);
    mkdirSync(join(root, "skills", "drafts"));
    writeFileSync(join(root, "skills", "README.md"), "");
    expect(findSkills(root)).toEqual(["alpha", "zebra"]);
  });

  test("copes with no skills folder", () => {
    expect(findSkills(tempDir())).toEqual([]);
  });
});

describe("getSkillLinks", () => {
  test("links a new skill for every agent without any code change", () => {
    const root = tempDir();
    addSkills(root, ["new-skill"]);
    const expected = AGENT_SKILL_DIRS.map((dir) => ({
      source: join(root, "skills", "new-skill"),
      target: `/Users/me/${dir}/new-skill`,
      backupDir: `/Users/me/${dir}.backup`,
    }));
    expect(getSkillLinks(root, "/Users/me")).toEqual(expected);
    for (const link of expected) expect(getSymlinks(root, "/Users/me", "linux")).toContainEqual(link);
  });

  test("covers Claude Code and the shared agents directory", () => {
    expect(AGENT_SKILL_DIRS).toEqual([".claude/skills", ".agents/skills"]);
  });
});
