import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { findEmptySubmodules, updateSubmodules } from "../../install/submodules.ts";
import { cleanupTempDirs, FakeRunner, makeCtx, tempDir } from "../helpers.ts";

afterEach(cleanupTempDirs);

describe("findEmptySubmodules", () => {
  test("reports submodules that are missing, empty or have no files checked out", () => {
    const root = tempDir();
    const paths = ["ok", "empty", "only-git", "missing", "no-git"];
    writeFileSync(join(root, ".gitmodules"), paths.map((p) => `[submodule "${p}"]\n\tpath = ${p}\n\turl = https://x/${p}\n`).join(""));
    for (const p of ["ok", "empty", "only-git", "no-git"]) mkdirSync(join(root, p));
    for (const p of ["ok", "only-git"]) writeFileSync(join(root, p, ".git"), "gitdir: x");
    for (const p of ["ok", "no-git"]) writeFileSync(join(root, p, "README.md"), "");

    expect(findEmptySubmodules(root)).toEqual(["empty", "only-git", "missing", "no-git"]);
  });

  test("finds nothing when the repo has no submodules", () => {
    expect(findEmptySubmodules(tempDir())).toEqual([]);
  });
});

describe("updateSubmodules", () => {
  const STATUS = "git -C /configs submodule status --recursive";
  const UPDATE = "git -C /configs submodule update --init --recursive";
  const run = (fake: FakeRunner, dryRun = false) => updateSubmodules(makeCtx({ fake, dryRun, configsRoot: "/configs" }));

  test("does nothing, and needs no network, when every submodule is at its pinned commit", async () => {
    const fake = new FakeRunner().on(STATUS, { stdout: " abc home/a (heads/main)\n def home/b (v1)\n" });
    expect((await run(fake)).changes?.[0].status).toBe("unchanged");
    expect(fake.mutatingCommands()).toEqual([]);
  });

  test("checks out missing and outdated submodules", async () => {
    const fake = new FakeRunner().on(STATUS, { stdout: "-abc home/a\n def home/b (v1)\n+123 home/c (v2)\n" });
    expect((await run(fake)).changes?.[0]).toMatchObject({ status: "replaced", detail: "checked out: home/a, home/c" });
    expect(fake.mutatingCommands()).toEqual([UPDATE]);
  });

  test("dry-run only plans it", async () => {
    const fake = new FakeRunner().on(STATUS, { stdout: "-abc home/a\n" });
    expect((await run(fake, true)).changes?.[0]).toMatchObject({ status: "planned", detail: "would check out: home/a" });
    expect(fake.mutatingCommands()).toEqual([]);
  });

  test("still tries to update when the status can't be read", async () => {
    const fake = new FakeRunner().on(STATUS, { exitCode: 128 });
    expect((await run(fake)).ok).toBe(true);
    expect(fake.mutatingCommands()).toEqual([UPDATE]);
  });

  test.each([
    ["Cloning into 'x'...\nfatal: unable to access\n", "fatal: unable to access"],
    ["", "git exited with code 1"],
  ])("reports a failed update (stderr %j)", async (stderr, error) => {
    const fake = new FakeRunner().on(STATUS, { stdout: "-abc home/a\n" }).on(UPDATE, { exitCode: 1, stderr });
    expect(await run(fake)).toMatchObject({ ok: false, error });
  });
});
