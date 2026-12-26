#!/usr/bin/env bun

/**
 * Turns on the commit guard in .githooks/, which blocks secrets and private
 * files. Git never enables a repo's own hooks by itself, so every clone has to opt in.
 */

import type { StepResult } from "./types.ts";
import type { Context } from "./lib/context.ts";
import { runStandalone } from "./lib/standalone.ts";

export const HOOKS_PATH = ".githooks";

/** The configured hooks directory, or null when git uses its default */
export async function currentHooksPath(ctx: Context): Promise<string | null> {
  const read = await ctx.runner.run(
    ["git", "-C", ctx.configsRoot, "config", "--get", "core.hooksPath"],
    { mutates: false },
  );
  return (read.exitCode === 0 && read.stdout.trim()) || null;
}

export async function enableGitHooks(ctx: Context): Promise<StepResult> {
  const item = { category: "Setting", name: "Commit guard" } as const;
  const current = await currentHooksPath(ctx);
  if (current === HOOKS_PATH) return { ok: true, changes: [{ ...item, status: "unchanged", detail: HOOKS_PATH }] };

  const detail = `core.hooksPath: ${current ?? "unset"} → ${HOOKS_PATH}`;
  const write = await ctx.runner.run(
    ["git", "-C", ctx.configsRoot, "config", "--local", "core.hooksPath", HOOKS_PATH],
    { mutates: true },
  );
  if (ctx.dryRun) return { ok: true, changes: [{ ...item, status: "planned", detail }] };
  if (write.exitCode !== 0) {
    const error = `git config failed: ${write.stderr.trim()}`;
    return { ok: false, changes: [{ ...item, status: "failed", detail: error }], error };
  }
  return { ok: true, changes: [{ ...item, status: current === null ? "created" : "replaced", detail }] };
}

if (import.meta.main) {
  process.exitCode = await runStandalone("Commit guard", enableGitHooks);
}
