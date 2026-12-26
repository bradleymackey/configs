/**
 * Verification mode: report setup + environment status without changing
 * anything. The checks themselves are in checks.ts.
 */

import { colors, type Context } from "./lib/context.ts";
import { ENVIRONMENT_CHECKS, SETUP_CHECKS, type Check, type CheckResult } from "./checks.ts";

/** Runs the checks in order, printing each result as it goes */
async function runChecks(ctx: Context, checks: Check[], problemColor: string): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const check of checks) {
    for (const result of await check(ctx)) {
      const mark = result.ok ? `${colors.green}✓` : `${problemColor}✗`;
      ctx.log.plain(`${mark}${colors.reset} ${result.message}`);
      results.push(result);
    }
  }
  return results;
}

/** Number of results per kind of problem */
export function countProblems(results: CheckResult[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const result of results) {
    if (!result.ok) counts.set(result.problem, (counts.get(result.problem) ?? 0) + 1);
  }
  return counts;
}

/** Returns the process exit code: 1 if any setup check fails, else 0. */
export async function runVerify(ctx: Context, setupChecks = SETUP_CHECKS, environmentChecks = ENVIRONMENT_CHECKS): Promise<number> {
  const { log } = ctx;
  log.info("Running verification mode...");
  log.info(`Configs root: ${ctx.configsRoot}`);

  log.plain("");
  const setup = await runChecks(ctx, setupChecks, colors.red);

  log.plain("");
  log.info("Checking environment...");
  log.plain("");
  const environment = await runChecks(ctx, environmentChecks, colors.yellow);

  const setupProblems = countProblems(setup);
  const issues = environment.filter((r) => !r.ok).length;

  log.plain("");
  log.plain("Setup:");
  log.plain(`  ${colors.green}${setup.filter((r) => r.ok).length} OK${colors.reset}`);
  for (const [problem, count] of setupProblems) log.plain(`  ${colors.red}${count} ${problem}${colors.reset}`);

  log.plain("");
  log.plain("Environment:");
  log.plain(
    issues > 0
      ? `  ${colors.yellow}${issues} issue${issues === 1 ? "" : "s"}${colors.reset}`
      : `  ${colors.green}All checks passed${colors.reset}`,
  );

  log.plain("");
  if (setupProblems.size > 0) {
    log.info("Run 'bun run setup' to fix symlinks, submodules and the commit guard (remove stale links by hand)");
    return 1;
  }
  log.success(issues > 0 ? "Setup is correct, with environment issues listed above" : "All checks passed!");
  return 0;
}
