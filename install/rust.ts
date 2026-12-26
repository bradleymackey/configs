#!/usr/bin/env bun

import { join } from "path";
import type { StepResult, SummaryItem } from "./types.ts";
import type { Context } from "./lib/context.ts";
import { downloadAndRun } from "./lib/installer-script.ts";
import { runStandalone } from "./lib/standalone.ts";
import { PLANNED_UPGRADE, versionChange } from "./lib/versions.ts";

export const RUST_COMPONENTS = ["rust-src", "clippy", "rustfmt"];
export const DEPRECATED_COMPONENTS = ["rls", "rust-analysis"];
export const CARGO_TOOLS = ["cargo-edit"];

// --no-modify-path: rustup would otherwise append to ~/.bashrc and ~/.bash_profile, which are
// symlinks into this repo; .bashrc already puts ~/.cargo/bin on PATH
export const RUSTUP_INSTALL = downloadAndRun("https://sh.rustup.rs", "/bin/sh", ["-y", "--no-modify-path"]);

export async function listInstalledComponents(ctx: Context): Promise<string[]> {
  const result = await ctx.runner.run(["rustup", "component", "list", "--installed"], { mutates: false });
  if (result.exitCode !== 0) return [];
  return result.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Installed cargo tools, name to version */
export async function listCargoTools(ctx: Context): Promise<Map<string, string>> {
  const result = await ctx.runner.run(["cargo", "install", "--list"], { mutates: false });
  const tools = new Map<string, string>();
  // Lines look like "cargo-edit v0.13.10:"; binaries are indented beneath
  for (const line of result.stdout.split("\n")) {
    const match = line.match(/^(\S+) v(\S+):$/);
    if (match) tools.set(match[1], match[2]);
  }
  return tools;
}

async function hasStableToolchain(ctx: Context): Promise<boolean> {
  const result = await ctx.runner.run(["rustup", "toolchain", "list"], { mutates: false });
  return result.exitCode === 0 && /^stable\b/m.test(result.stdout);
}

async function stableVersion(ctx: Context): Promise<string | undefined> {
  const result = await ctx.runner.run(["rustup", "run", "stable", "rustc", "--version"], { mutates: false });
  return result.stdout.match(/^rustc (\S+)/)?.[1];
}

/** Installs the stable toolchain if missing, or updates it if ctx.upgrade */
async function syncStableToolchain(ctx: Context): Promise<SummaryItem> {
  const item = { category: "Package step", name: "rust stable" } as const;
  if (!(await hasStableToolchain(ctx))) {
    const install = await ctx.runner.run(["rustup", "toolchain", "install", "stable"], { mutates: true, stream: true });
    if (ctx.dryRun) return { ...item, status: "planned", detail: "would install" };
    return install.exitCode === 0
      ? { ...item, status: "created" }
      : { ...item, status: "failed", detail: "rustup toolchain install returned non-zero" };
  }
  if (!ctx.upgrade) return { ...item, status: "unchanged" };

  const before = await stableVersion(ctx);
  const update = await ctx.runner.run(["rustup", "update", "stable"], { mutates: true, stream: true });
  if (ctx.dryRun) return { ...item, ...PLANNED_UPGRADE };
  if (update.exitCode !== 0) return { ...item, status: "failed", detail: "rustup update returned non-zero" };
  return { ...item, ...versionChange(before, await stableVersion(ctx)) };
}

const hasComponent = (installed: string[], name: string) => installed.some((line) => line.startsWith(name));

/**
 * Install whatever is missing of the Rust toolchain, components and cargo tools.
 * With ctx.upgrade, also update them and remove deprecated components.
 */
export async function installRust(ctx: Context): Promise<StepResult> {
  const changes: SummaryItem[] = [];
  const { runner } = ctx;

  if (!runner.which("rustup")) {
    const install = await runner.run(["/bin/sh", "-c", RUSTUP_INSTALL], { mutates: true, stream: true });
    if (ctx.dryRun) {
      changes.push({ category: "Package step", name: "rustup", status: "planned", detail: "would install" });
      for (const c of [...RUST_COMPONENTS, ...CARGO_TOOLS]) {
        changes.push({ category: "Package step", name: c, status: "planned", detail: "would install" });
      }
      return { ok: true, changes };
    }
    if (install.exitCode !== 0) {
      changes.push({ category: "Package step", name: "rustup", status: "failed", detail: "installer returned non-zero" });
      return { ok: false, changes, error: "rustup install failed" };
    }
    // rustup installs into ~/.cargo/bin; make it visible to the rest of this run
    ctx.env.PATH = `${join(ctx.home, ".cargo", "bin")}:${ctx.env.PATH ?? ""}`;
    changes.push({ category: "Package step", name: "rustup", status: "created" });
  } else {
    changes.push({ category: "Package step", name: "rustup", status: "unchanged" });
  }

  const stable = await syncStableToolchain(ctx);
  changes.push(stable);
  if (stable.status === "failed") return { ok: false, changes, error: "could not set up the stable toolchain" };

  const installedBefore = await listInstalledComponents(ctx);
  const deprecated = ctx.upgrade ? DEPRECATED_COMPONENTS.filter((c) => hasComponent(installedBefore, c)) : [];

  for (const name of deprecated) {
    const remove = await runner.run(["rustup", "component", "remove", name], { mutates: true });
    changes.push(
      ctx.dryRun
        ? { category: "Cleanup", name, status: "planned", detail: "would remove deprecated rustup component" }
        : remove.exitCode === 0
          ? { category: "Cleanup", name, status: "replaced", detail: "removed deprecated rustup component" }
          : { category: "Cleanup", name, status: "failed", detail: "rustup component remove failed" },
    );
  }

  const missing = RUST_COMPONENTS.filter((c) => !hasComponent(installedBefore, c));
  if (missing.length > 0) {
    await runner.run(["rustup", "component", "add", ...missing], { mutates: true, stream: true });
  }
  const installedAfter = ctx.dryRun || missing.length === 0 ? installedBefore : await listInstalledComponents(ctx);
  for (const c of RUST_COMPONENTS) {
    if (!missing.includes(c)) {
      changes.push({ category: "Package step", name: c, status: "unchanged" });
    } else if (ctx.dryRun) {
      changes.push({ category: "Package step", name: c, status: "planned", detail: "would install" });
    } else if (hasComponent(installedAfter, c)) {
      changes.push({ category: "Package step", name: c, status: "created" });
    } else {
      changes.push({ category: "Package step", name: c, status: "failed", detail: "component not present after add" });
    }
  }

  const cargoTools = await listCargoTools(ctx);
  for (const tool of CARGO_TOOLS) {
    const item = { category: "Package step", name: tool } as const;
    const before = cargoTools.get(tool);
    if (before && !ctx.upgrade) {
      changes.push({ ...item, status: "unchanged" });
      continue;
    }
    // Installs the tool, or updates it if a newer version is out
    const install = await runner.run(["cargo", "install", tool], { mutates: true, stream: true });
    if (ctx.dryRun) {
      changes.push({ ...item, ...(before ? PLANNED_UPGRADE : { status: "planned", detail: "would cargo install" }) });
    } else if (install.exitCode !== 0) {
      changes.push({ ...item, status: "failed", detail: "cargo install returned non-zero" });
    } else {
      const change = before ? versionChange(before, (await listCargoTools(ctx)).get(tool)) : ({ status: "created" } as const);
      changes.push({ ...item, ...change });
    }
  }

  return { ok: true, changes };
}

if (import.meta.main) {
  process.exitCode = await runStandalone("Rust toolchain", installRust);
}
