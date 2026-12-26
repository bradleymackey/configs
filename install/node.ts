#!/usr/bin/env bun

import { join } from "path";
import type { StepResult, SummaryItem } from "./types.ts";
import type { Context } from "./lib/context.ts";
import { runStandalone } from "./lib/standalone.ts";
import { PLANNED_UPGRADE, versionChange } from "./lib/versions.ts";

// pyright is installed by Homebrew (see home/Brewfile), not here
export const NODE_PACKAGES = [
  "fixjson",
  "jsonlint",
  "firebase-tools",
  "npm",
  "eslint_d",
  "yarn",
  "neovim",
  "typescript",
  "typescript-language-server",
  "prettier",
  "prettier_d_slim",
  "markdownlint-cli",
];

export type NodeAuditResult = StepResult & { packages: string[] };

/** Installed global packages, name to version */
export async function listGlobalPackages(ctx: Context): Promise<Map<string, string>> {
  // pnpm list --json prints an array of objects; each has a `dependencies` map
  const result = await ctx.runner.run(["pnpm", "list", "-g", "--depth", "0", "--json"], { mutates: false });
  if (result.exitCode !== 0) return new Map();
  try {
    const parsed = JSON.parse(result.stdout);
    const packages = new Map<string, string>();
    for (const entry of Array.isArray(parsed) ? parsed : [parsed]) {
      for (const [name, info] of Object.entries<{ version?: string }>(entry?.dependencies ?? {})) {
        packages.set(name, info.version ?? "");
      }
    }
    return packages;
  } catch {
    return new Map();
  }
}

export async function checkDeprecated(ctx: Context, pkg: string): Promise<string | null> {
  // `npm view <pkg> deprecated --json` prints a JSON string or nothing.
  // Use npm view rather than pnpm — works without auth, parseable output.
  const result = await ctx.runner.run(["npm", "view", pkg, "deprecated", "--json"], { mutates: false });
  if (result.exitCode !== 0) return null;
  const raw = result.stdout.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === "string" && parsed.length > 0 ? parsed : null;
  } catch {
    // Some versions print the bare string (no JSON quotes) — accept that too
    return raw !== "undefined" ? raw : null;
  }
}

/**
 * Audit pnpm global packages for deprecation warnings. Deprecated packages
 * are dropped from the returned install list, and uninstalled by an upgrade.
 */
export async function auditNodePackages(ctx: Context, packages: string[] = NODE_PACKAGES): Promise<NodeAuditResult> {
  if (!ctx.runner.which("npm")) {
    return {
      ok: true,
      packages,
      changes: [{ category: "Audit", name: "pnpm globals", status: "skipped", detail: "npm not available for registry lookup" }],
    };
  }

  const changes: SummaryItem[] = [];
  const installed = await listGlobalPackages(ctx);
  const keep: string[] = [];

  for (const pkg of packages) {
    const message = await checkDeprecated(ctx, pkg);
    if (!message) {
      keep.push(pkg);
      continue;
    }
    if (!installed.has(pkg)) {
      changes.push({
        category: "Cleanup",
        name: pkg,
        status: ctx.dryRun ? "planned" : "replaced",
        detail: `deprecated, ${ctx.dryRun ? "would drop" : "dropped"} from install list`,
      });
      continue;
    }
    if (!ctx.upgrade) {
      changes.push({ category: "Cleanup", name: pkg, status: "skipped", detail: `deprecated, 'bun run upgrade' uninstalls it: ${message}` });
      continue;
    }
    const remove = await ctx.runner.run(["pnpm", "rm", "-g", pkg], { mutates: true });
    changes.push(
      ctx.dryRun
        ? { category: "Cleanup", name: pkg, status: "planned", detail: `deprecated, would uninstall: ${message}` }
        : remove.exitCode === 0
          ? { category: "Cleanup", name: pkg, status: "replaced", detail: `deprecated: ${message}` }
          : { category: "Cleanup", name: pkg, status: "failed", detail: "deprecated, removal failed" },
    );
  }

  if (keep.length === packages.length) {
    changes.push({ category: "Audit", name: `${packages.length} pnpm globals`, status: "unchanged", detail: "no deprecated packages" });
  }

  return { ok: true, changes, packages: keep };
}

/**
 * Install missing global Node.js packages via pnpm, and update the rest if ctx.upgrade
 */
export async function installNodePackages(ctx: Context, packages: string[] = NODE_PACKAGES): Promise<StepResult> {
  if (packages.length === 0) {
    return {
      ok: true,
      changes: [{ category: "Package step", name: "pnpm globals", status: "unchanged", detail: "no packages to install" }],
    };
  }

  if (!ctx.runner.which("pnpm")) {
    if (ctx.dryRun) {
      return {
        ok: true,
        changes: [{ category: "Package step", name: "pnpm globals", status: "planned", detail: "pnpm not installed yet (Brewfile provides it)" }],
      };
    }
    return { ok: false, error: "pnpm not installed" };
  }

  const before = await listGlobalPackages(ctx);
  // `pnpm add` moves an installed package to the latest version, so only name those when upgrading
  const wanted = ctx.upgrade ? packages : packages.filter((pkg) => !before.has(pkg));
  if (wanted.length > 0) {
    const add = await ctx.runner.run(["pnpm", "add", "-g", ...wanted], { mutates: true, stream: true });
    if (add.exitCode !== 0) return { ok: false, error: "pnpm add -g returned non-zero" };
  }

  const after = ctx.dryRun || wanted.length === 0 ? before : await listGlobalPackages(ctx);
  const change = (pkg: string): Pick<SummaryItem, "status" | "detail"> => {
    if (!wanted.includes(pkg)) return { status: "unchanged" };
    if (ctx.dryRun) return before.has(pkg) ? PLANNED_UPGRADE : { status: "planned", detail: "would install" };
    if (!after.has(pkg)) return { status: "failed" };
    return before.has(pkg) ? versionChange(before.get(pkg), after.get(pkg)) : { status: "created" };
  };
  return { ok: true, changes: packages.map((pkg) => ({ category: "Package step", name: pkg, ...change(pkg) })) };
}

/**
 * pnpm -g needs PNPM_HOME set, and refuses to run unless PNPM_HOME/bin is on
 * PATH. .bashrc does both, but setup may be launched from another shell (zsh on
 * a fresh Mac) or one opened before .bashrc changed, so mirror it for this run.
 */
export function ensurePnpmHome(ctx: Context): void {
  ctx.env.PNPM_HOME ||= join(ctx.home, "Library", "pnpm");
  const bin = join(ctx.env.PNPM_HOME, "bin");
  const path = ctx.env.PATH ?? "";
  if (!path.split(":").includes(bin)) ctx.env.PATH = `${bin}:${path}`;
}

/** Audit then install, as one step (the install list depends on the audit). */
export async function syncNodePackages(ctx: Context, packages: string[] = NODE_PACKAGES): Promise<StepResult> {
  ensurePnpmHome(ctx);
  const audit = await auditNodePackages(ctx, packages);
  const install = await installNodePackages(ctx, audit.packages);
  return {
    ok: audit.ok && install.ok,
    changes: [...(audit.changes ?? []), ...(install.changes ?? [])],
    error: install.error,
  };
}

if (import.meta.main) {
  process.exitCode = await runStandalone("Node.js packages", syncNodePackages);
}
