#!/usr/bin/env bun

import { join } from "path";
import type { StepResult, SummaryItem } from "../types.ts";
import type { Context } from "../lib/context.ts";
import { runStandalone } from "../lib/standalone.ts";

/** macOS includes this file from /etc/pam.d/sudo and leaves it alone during updates */
export const SUDO_LOCAL = "/etc/pam.d/sudo_local";

export type TouchIdState = "on" | "off" | "custom";

/** "custom" means the file has other active rules, which must not be overwritten */
export async function touchIdState(ctx: Context): Promise<TouchIdState> {
  const read = await ctx.runner.run(["cat", SUDO_LOCAL], { mutates: false });
  if (read.exitCode !== 0) return "off";
  const rules = read.stdout.split("\n").filter((line) => line.trim() && !line.trim().startsWith("#"));
  if (rules.some((rule) => /^auth\s+sufficient\s+pam_tid\.so\b/.test(rule.trim()))) return "on";
  return rules.length > 0 ? "custom" : "off";
}

/**
 * Let Touch ID approve sudo. A broken PAM file can lock you out of sudo, so
 * this only ever installs the fixed file next to this module, and never
 * replaces rules someone else wrote.
 */
export async function enableTouchIdForSudo(ctx: Context): Promise<StepResult> {
  const item = (status: SummaryItem["status"], detail: string): SummaryItem[] => [{ category: "Setting", name: "Touch ID for sudo", status, detail }];

  const state = await touchIdState(ctx);
  if (state === "on") return { ok: true, changes: item("unchanged", "on") };
  if (state === "custom") return { ok: true, changes: item("skipped", `${SUDO_LOCAL} has other rules; add pam_tid.so by hand`) };

  const source = join(import.meta.dir, "sudo_local");
  // Interactive: sudo asks for the password this one time
  const install = await ctx.runner.run(["sudo", "install", "-o", "root", "-g", "wheel", "-m", "444", source, SUDO_LOCAL], {
    mutates: true,
    stream: true,
    interactive: true,
  });
  if (ctx.dryRun) return { ok: true, changes: item("planned", "off → on (asks for your password)") };
  if (install.exitCode !== 0) return { ok: false, changes: item("failed", "sudo failed (it needs a terminal)"), error: "could not enable Touch ID for sudo" };
  return { ok: true, changes: item("created", "off → on") };
}

if (import.meta.main) {
  process.exitCode = await runStandalone("Touch ID for sudo", enableTouchIdForSudo);
}
