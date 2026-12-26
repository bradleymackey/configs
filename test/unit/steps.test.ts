import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { STEPS, stepsFor } from "../../install/steps.ts";
import { REPO_ROOT } from "../helpers.ts";

const INSTALL_DIR = join(REPO_ROOT, "install");

describe("STEPS", () => {
  test("lists every module that can run as a step, so none is written and then forgotten", () => {
    const modules = readdirSync(INSTALL_DIR, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".ts") && !file.startsWith("lib/"))
      .filter((file) => readFileSync(join(INSTALL_DIR, file), "utf8").includes("await runStandalone("));
    expect(modules.sort()).toEqual([...new Set(STEPS.map((s) => s.script))].sort());
  });

  test("have unique names", () => {
    expect(new Set(STEPS.map((s) => s.name)).size).toBe(STEPS.length);
  });

  test("run Homebrew before Node.js, which needs its pnpm", () => {
    const names = stepsFor("packages", "darwin").map((s) => s.name);
    expect(names.indexOf("Homebrew installation")).toBeLessThan(names.indexOf("Node.js packages"));
  });

  test("leave out steps for other platforms", () => {
    expect(stepsFor("packages", "linux").map((s) => s.script)).toEqual(["node.ts", "rust.ts"]);
  });
});
