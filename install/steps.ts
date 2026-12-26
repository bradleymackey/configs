/**
 * Every step setup runs, in order. To add one, write a module that ends with
 * `runStandalone` and list it here; the tests pick it up from this list.
 */

import type { StepResult } from "./types.ts";
import type { Context } from "./lib/context.ts";
import { enableGitHooks } from "./git-hooks.ts";
import { auditBrewfile, installBrew } from "./macos/brew.ts";
import { configureMacOS } from "./macos/macos.ts";
import { enableTouchIdForSudo } from "./macos/touch-id.ts";
import { syncNodePackages } from "./node.ts";
import { installRust } from "./rust.ts";
import { updateSubmodules } from "./submodules.ts";

export type StepDefinition = {
  name: string;
  /** Module that runs this step on its own, relative to install/ */
  script: string;
  /** "repo" steps prepare this checkout before linking; "packages" steps are skipped by --skip-packages */
  phase: "repo" | "packages";
  /** Only run on this platform; every platform when unset */
  platform?: NodeJS.Platform;
  run: (ctx: Context) => Promise<StepResult>;
};

export const STEPS: StepDefinition[] = [
  { name: "Git submodules", script: "submodules.ts", phase: "repo", run: updateSubmodules },
  { name: "Commit guard (secrets and private files)", script: "git-hooks.ts", phase: "repo", run: enableGitHooks },
  { name: "macOS system settings", script: "macos/macos.ts", phase: "packages", platform: "darwin", run: configureMacOS },
  { name: "Touch ID for sudo", script: "macos/touch-id.ts", phase: "packages", platform: "darwin", run: enableTouchIdForSudo },
  { name: "Homebrew installation", script: "macos/brew.ts", phase: "packages", platform: "darwin", run: installBrew },
  { name: "Brewfile deprecation audit", script: "macos/brew.ts", phase: "packages", platform: "darwin", run: auditBrewfile },
  // After Homebrew, which provides pnpm
  { name: "Node.js packages", script: "node.ts", phase: "packages", run: syncNodePackages },
  { name: "Rust toolchain", script: "rust.ts", phase: "packages", run: installRust },
];

export function stepsFor(phase: StepDefinition["phase"], platform: NodeJS.Platform): StepDefinition[] {
  return STEPS.filter((step) => step.phase === phase && (!step.platform || step.platform === platform));
}
