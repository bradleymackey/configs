import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, writeFileSync } from "fs";
import { join } from "path";
import { downloadAndRun } from "../../install/lib/installer-script.ts";
import { HOMEBREW_INSTALL } from "../../install/macos/brew.ts";
import { RUSTUP_INSTALL } from "../../install/rust.ts";
import { cleanupTempDirs, tempDir } from "../helpers.ts";

afterEach(cleanupTempDirs);

/** Runs a command with a stub curl that has this body */
function run(command: string, curl: string) {
  const bin = tempDir();
  writeFileSync(join(bin, "curl"), `#!/bin/sh\n${curl}\n`);
  chmodSync(join(bin, "curl"), 0o755);
  const result = Bun.spawnSync(["/bin/sh", "-c", command], { env: { PATH: `${bin}:/usr/bin:/bin` }, stdin: Buffer.from("typed answer\n") });
  return { exitCode: result.exitCode, stdout: result.stdout.toString() };
}

describe("downloadAndRun", () => {
  test.each([["Homebrew", HOMEBREW_INSTALL], ["rustup", RUSTUP_INSTALL]])("%s: a failed download is a failure", (_, command) => {
    expect(run(command, "exit 6").exitCode).toBe(6);
    expect(run(command, "exit 0").exitCode).not.toBe(0); // empty response
  });

  test("never runs a partial download", () => {
    expect(run(downloadAndRun("https://x", "/bin/sh"), "echo 'echo ran'; exit 18")).toEqual({ exitCode: 18, stdout: "" });
  });

  test("passes arguments, stdin and the exit code through", () => {
    const script = "echo 'read -r line; echo \"$1 $2 $line\"; exit 3'";
    expect(run(downloadAndRun("https://x", "/bin/bash", ["-y", "--flag"]), script)).toEqual({ exitCode: 3, stdout: "-y --flag typed answer\n" });
  });
});
