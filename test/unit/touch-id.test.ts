import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "fs";
import { join } from "path";
import { enableTouchIdForSudo, SUDO_LOCAL } from "../../install/macos/touch-id.ts";
import { cleanupTempDirs, FakeRunner, makeCtx, REPO_ROOT } from "../helpers.ts";

afterEach(cleanupTempDirs);

const SOURCE = join(REPO_ROOT, "install", "macos", "sudo_local");
const INSTALL = `sudo install -o root -g wheel -m 444 ${SOURCE} ${SUDO_LOCAL}`;
const withFile = (stdout: string) => new FakeRunner().on("cat", { stdout });
const withoutFile = () => new FakeRunner().on("cat", { exitCode: 1 });

describe("enableTouchIdForSudo", () => {
  test("the installed file has exactly one rule, so sudo still falls back to the password", () => {
    const rules = readFileSync(SOURCE, "utf8").split("\n").filter((l) => l && !l.startsWith("#"));
    expect(rules).toEqual(["auth       sufficient     pam_tid.so"]);
  });

  test.each([
    ["missing", withoutFile],
    ["only comments", () => withFile("# template\n#auth sufficient pam_tid.so\n\n")],
  ])("installs the file when it is %s, asking for the password", async (_, runner) => {
    const fake = runner();
    const result = await enableTouchIdForSudo(makeCtx({ fake }));
    expect(fake.mutatingCommands()).toEqual([INSTALL]);
    expect(fake.calls.at(-1)?.opts).toMatchObject({ interactive: true, stream: true });
    expect(result.changes?.[0]).toMatchObject({ status: "created" });
  });

  test.each([
    ["is already on", "auth       sufficient     pam_tid.so\n", "unchanged"],
    ["has other rules", "auth sufficient pam_other.so\n", "skipped"],
  ])("changes nothing when it %s", async (_, content, status) => {
    const fake = withFile(content);
    const result = await enableTouchIdForSudo(makeCtx({ fake }));
    expect(fake.mutatingCommands()).toEqual([]);
    expect(result).toMatchObject({ ok: true, changes: [{ status }] });
  });

  test("dry-run only plans it", async () => {
    const fake = withoutFile();
    const ctx = makeCtx({ dryRun: true, fake });
    const result = await enableTouchIdForSudo(ctx);
    expect(fake.mutatingCommands()).toEqual([]);
    expect(result.changes?.[0]).toMatchObject({ status: "planned" });
    expect(ctx.logger.text()).toContain("Would run: sudo install");
  });

  test("reports a failed sudo", async () => {
    const result = await enableTouchIdForSudo(makeCtx({ fake: withoutFile().on("sudo", { exitCode: 1 }) }));
    expect(result).toMatchObject({ ok: false, error: "could not enable Touch ID for sudo", changes: [{ status: "failed" }] });
  });
});
