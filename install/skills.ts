/**
 * Global agent skills. Every folder in skills/ with a SKILL.md is linked into
 * each agent's skills directory, so adding a skill needs no code change.
 */

import { existsSync, readdirSync } from "fs";
import { join } from "path";
import type { SymlinkSpec } from "./lib/fs-ops.ts";

/** Skills directories, relative to HOME. To support another agent, add its directory here. */
export const AGENT_SKILL_DIRS = [
  ".claude/skills", // Claude Code
  ".agents/skills", // Codex and other agents
];

export function findSkills(configsRoot: string): string[] {
  const dir = join(configsRoot, "skills");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => existsSync(join(dir, name, "SKILL.md"))).sort();
}

/** One link per skill, not per directory, because agents also keep their own files there. */
export function getSkillLinks(configsRoot: string, home: string): SymlinkSpec[] {
  const skills = findSkills(configsRoot);
  return AGENT_SKILL_DIRS.flatMap((dir) =>
    skills.map((name) => ({
      source: join(configsRoot, "skills", name),
      target: join(home, dir, name),
      // Agents would load a backup left inside the skills directory as a second skill
      backupDir: join(home, `${dir}.backup`),
    })),
  );
}
