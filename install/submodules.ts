#!/usr/bin/env bun

/** Checks out this repo's git submodules at their pinned commits. */

import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import type { StepResult, SummaryItem } from "./types.ts";
import type { Context } from "./lib/context.ts";
import { runStandalone } from "./lib/standalone.ts";

/**
 * Submodule paths with nothing checked out. Their symlinks still look fine,
 * because git leaves an empty directory where the submodule should be.
 */
export function findEmptySubmodules(configsRoot: string): string[] {
  let gitmodules: string;
  try {
    gitmodules = readFileSync(join(configsRoot, ".gitmodules"), "utf8");
  } catch {
    return [];
  }
  const paths = [...gitmodules.matchAll(/^\s*path\s*=\s*(.+?)\s*$/gm)].map((m) => m[1]);
  return paths.filter((path) => {
    try {
      const entries = readdirSync(join(configsRoot, path));
      return !entries.includes(".git") || entries.length === 1;
    } catch {
      return true;
    }
  });
}

export async function updateSubmodules(ctx: Context): Promise<StepResult> {
  const git = ["git", "-C", ctx.configsRoot, "submodule"];
  const item = { category: "Package step", name: "Git submodules" } as const;

  // Each line starts with a space when that submodule is already at its pinned commit
  const status = await ctx.runner.run([...git, "status", "--recursive"], { mutates: false });
  const pending = status.stdout.split("\n").filter((line) => /^[^ ]/.test(line)).map((line) => line.split(" ")[1]);
  if (status.exitCode === 0 && pending.length === 0) return { ok: true, changes: [{ ...item, status: "unchanged" }] };

  const update = await ctx.runner.run([...git, "update", "--init", "--recursive"], { mutates: true });
  if (update.exitCode !== 0) {
    const error = update.stderr.trim().split("\n").at(-1) || `git exited with code ${update.exitCode}`;
    return { ok: false, changes: [{ ...item, status: "failed", detail: error }], error };
  }
  const names = pending.join(", ") || "all";
  const change: Pick<SummaryItem, "status" | "detail"> = ctx.dryRun
    ? { status: "planned", detail: `would check out: ${names}` }
    : { status: "replaced", detail: `checked out: ${names}` };
  return { ok: true, changes: [{ ...item, ...change }] };
}

if (import.meta.main) {
  process.exitCode = await runStandalone("Git submodules", updateSubmodules);
}
