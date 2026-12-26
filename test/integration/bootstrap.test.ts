/**
 * Runs bootstrap.sh under macOS's own bash with stub xcode-select/curl/git/bun
 * on PATH and a throwaway HOME, so nothing is installed or cloned.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { cleanupTempDirs, REPO_ROOT, tempDir } from "../helpers.ts";

const SCRIPT = join(REPO_ROOT, "bootstrap.sh");

let home: string;
let stubs: string;
let log: string;
let tools: string;
let env: Record<string, string>;

function stub(name: string, body = "", dir = stubs) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), `#!/bin/bash\necho "${name} $*" >> "$STUB_LOG"\n${body}\n`);
  chmodSync(join(dir, name), 0o755);
}

const calls = () => readFileSync(log, "utf8").split("\n").filter(Boolean);

beforeEach(() => {
  home = tempDir("configs-home-");
  stubs = tempDir("configs-stubs-");
  tools = join(tempDir("configs-clt-"), "CommandLineTools");
  log = join(stubs, "calls.log");
  writeFileSync(log, "");
  env = { HOME: home, PATH: `${stubs}:/usr/bin:/bin`, STUB_LOG: log, SHELL: "/bin/bash" };
  stub("uname", "echo Darwin");
  stub("sleep");
  stub("xcode-select", `[ "$1" = "-p" ] && echo "${tools}"`);
  stub("git", `[ "$1" = clone ] && mkdir -p "$3/install" && touch "$3/install/install.ts"`, join(tools, "usr/bin"));
  stub("git", `exec "${tools}/usr/bin/git" "$@"`);
  stub("bun");
});

afterEach(cleanupTempDirs);

function run() {
  const result = Bun.spawnSync(["/bin/bash", SCRIPT], { env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  return { exitCode: result.exitCode, output: result.stdout.toString() + result.stderr.toString() };
}

/** Runs it in a real pseudo-terminal and answers the prompt */
async function runInTerminal(answer: string) {
  let output = "";
  let answered = false;
  const proc = Bun.spawn(["/bin/bash", SCRIPT], {
    env,
    terminal: {
      data(terminal, data) {
        output += new TextDecoder().decode(data);
        if (!answered && output.includes("[y/N]")) {
          answered = true;
          terminal.write(answer);
        }
      },
    },
  });
  return { exitCode: await proc.exited, output };
}

describe("bootstrap.sh", () => {
  test("clones and previews, but never installs without a terminal to ask on", () => {
    const { exitCode, output } = run();
    expect(exitCode).toBe(0);
    expect(calls()).toContain(`git clone https://github.com/bradleymackey/configs ${home}/configs`);
    expect(calls().filter((c) => c.startsWith("bun"))).toEqual(["bun run dry-run"]);
    expect(output).toContain("bun run setup");
  });

  test.each([["y\n"], ["YES\n"]])("runs setup when the answer is %j", async (answer) => {
    expect((await runInTerminal(answer)).exitCode).toBe(0);
    expect(calls().filter((c) => c.startsWith("bun"))).toEqual(["bun run dry-run", "bun run setup --yes"]);
  });

  test.each([["n\n"], ["\n"], ["\u0004"]])("does not run setup when the answer is %j", async (answer) => {
    expect((await runInTerminal(answer)).exitCode).toBe(0);
    expect(calls().filter((c) => c.startsWith("bun"))).toEqual(["bun run dry-run"]);
  });

  test("stops when the preview reports problems", () => {
    stub("bun", "exit 1");
    const { exitCode, output } = run();
    expect(exitCode).toBe(1);
    expect(output).toContain("setup was not started");
  });

  test("installs a pinned Bun and uses it without a new terminal or editing rc files", () => {
    Bun.spawnSync(["rm", join(stubs, "bun")]);
    writeFileSync(join(home, ".bashrc"), "original");
    stub("fake-bun");
    stub("curl", `cat <<'SCRIPT'
echo "installer $1 SHELL=$SHELL" >> "$STUB_LOG"
mkdir -p "$BUN_INSTALL/bin" && cp "${stubs}/fake-bun" "$BUN_INSTALL/bin/bun"
SCRIPT`);

    expect(run().exitCode).toBe(0);

    expect(calls().find((c) => c.startsWith("installer"))).toMatch(/^installer bun-v\d+\.\d+\.\d+ SHELL=\/bin\/sh$/);
    expect(calls()).toContain("fake-bun run dry-run");
    expect(readFileSync(join(home, ".bashrc"), "utf8")).toBe("original");
  });

  test("stops when the Bun installer can't be downloaded", () => {
    Bun.spawnSync(["rm", join(stubs, "bun")]);
    stub("curl", "exit 22");
    expect(run().output).toContain("could not download the Bun installer");
    expect(existsSync(join(home, "configs"))).toBe(false);
  });

  test("installs Command Line Tools and waits, without touching the git stub first", () => {
    stub("xcode-select", `[ "$1" = "-p" ] && [ -f "${stubs}/clt-ready" ] && echo "${tools}"`);
    stub("sleep", `touch "${stubs}/clt-ready"`);

    expect(run().exitCode).toBe(0);

    const order = calls();
    expect(order).toContain("xcode-select --install");
    expect(order.indexOf("sleep 5")).toBeGreaterThan(order.indexOf("xcode-select --install"));
    expect(order.findIndex((c) => c.startsWith("git"))).toBeGreaterThan(order.indexOf("sleep 5"));
  });

  test("reuses an existing checkout", () => {
    mkdirSync(join(home, "configs/install"), { recursive: true });
    writeFileSync(join(home, "configs/install/install.ts"), "");
    expect(run().output).toContain("Using the existing");
    expect(calls().some((c) => c.startsWith("git"))).toBe(false);
  });

  test("refuses to touch an unrelated ~/configs", () => {
    mkdirSync(join(home, "configs"));
    writeFileSync(join(home, "configs/mine"), "");
    const { exitCode, output } = run();
    expect(exitCode).toBe(1);
    expect(output).toContain("not the configs repo");
  });

  test("refuses to run on anything but macOS", () => {
    stub("uname", "echo Linux");
    expect(run().exitCode).toBe(1);
    expect(calls()).toEqual(["uname -s"]);
  });
});
