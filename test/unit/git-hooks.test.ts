import { afterEach, describe, expect, test } from "bun:test";
import { enableGitHooks } from "../../install/git-hooks.ts";
import { cleanupTempDirs, FakeRunner, makeCtx } from "../helpers.ts";

afterEach(cleanupTempDirs);

const run = (fake: FakeRunner, dryRun = false) => enableGitHooks(makeCtx({ fake, dryRun, configsRoot: "/configs" }));
const READ = "git -C /configs config --get";
const WRITE = "git -C /configs config --local core.hooksPath .githooks";

describe("enableGitHooks", () => {
  test("does nothing when already on", async () => {
    const fake = new FakeRunner().on(READ, { stdout: ".githooks\n" });
    expect((await run(fake)).changes?.[0].status).toBe("unchanged");
    expect(fake.mutatingCommands()).toEqual([]);
  });

  test.each([
    [{ exitCode: 1 }, "created", "unset"],
    [{ stdout: "/old\n" }, "replaced", "/old"],
  ])("turns the hooks on (current: %j)", async (current, status, from) => {
    const fake = new FakeRunner().on(READ, current);
    expect((await run(fake)).changes?.[0]).toMatchObject({ status, detail: `core.hooksPath: ${from} → .githooks` });
    expect(fake.mutatingCommands()).toEqual([WRITE]);
  });

  test("dry-run only plans it", async () => {
    const fake = new FakeRunner().on(READ, { exitCode: 1 });
    expect((await run(fake, true)).changes?.[0].status).toBe("planned");
    expect(fake.mutatingCommands()).toEqual([]);
  });

  test("reports a failed write", async () => {
    const fake = new FakeRunner().on(READ, { exitCode: 1 }).on(WRITE, { exitCode: 255, stderr: "could not lock\n" });
    expect(await run(fake)).toMatchObject({ ok: false, error: "git config failed: could not lock" });
  });
});
