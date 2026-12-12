import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claudeArgs } from "./claudeCommand";
import { createRuns, type Runs } from "./runs";
import { allEnd, ended, isAlive, JOB_SEARCH, pidsIn, setEnv, STAND_IN, tempDir } from "./runTestHelpers";

let temp: ReturnType<typeof tempDir>;
let runs: Runs;
let restoreEnv: (() => void)[];
const set = (values: Record<string, string | undefined>) => restoreEnv.push(setEnv(values));
const pidFile = () => join(temp.dir, "pids.json");
const recordFile = () => join(temp.dir, "record.jsonl");
/** How the stand-in was started, once per start. */
const records = () =>
  readFileSync(recordFile(), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { argv: string[]; cwd: string; stdin: string; env: Record<string, string> });

beforeEach(() => {
  temp = tempDir();
  runs = createRuns();
  restoreEnv = [];
  set({
    CLAUDE_PATH: STAND_IN,
    JOB_SEARCH_DIR: JOB_SEARCH,
    STAND_IN_DELAY_MS: "0",
    STAND_IN_RUN: undefined,
    STAND_IN_PIDS: pidFile(),
    STAND_IN_RECORD: recordFile(),
  });
});
afterEach(async () => {
  await runs.close();
  restoreEnv.reverse().forEach((restore) => restore());
  temp.remove();
});

/** Starts a run of the stand-in's and waits for it to end. */
async function play(name: string) {
  set({ STAND_IN_RUN: name });
  expect(runs.start("rank")).toBeNull();
  expect(runs.answer().run).toMatchObject({ type: "rank", status: "running", endedAt: null });
  return ended(runs);
}

test("with JOB_SEARCH_DIR unset, a run can't start and the reason is given", () => {
  set({ JOB_SEARCH_DIR: undefined });
  const reason = "Set JOB_SEARCH_DIR to your AI Job Search folder to use this.";
  expect(runs.answer()).toEqual({ unavailable: reason, run: null });
  expect(runs.start("rank")).toBe(reason);
  expect(runs.answer().run).toBeNull();
  expect(runs.stop()).toBe(false);
});

test("a run that ends well is finished, with Claude's closing summary", async () => {
  const run = await play("normal");
  expect(run).toMatchObject({ status: "finished", problem: null, refused: [], step: "Saving rank-results.json" });
  expect(run.summary).toStartWith("Ranked 2 new jobs.\n\n1. ");
  expect(Date.parse(run.endedAt!)).toBeGreaterThanOrEqual(Date.parse(run.startedAt));
});

test("what Claude is refused is listed once each, and the run carries on to its end", async () => {
  const run = await play("refused");
  // Known only from Claude Code's own report, so JobSleuth can't say why.
  expect(run.refused).toEqual([
    { what: "Run curl https://apply.example.com/submit", reason: "other" },
    { what: "Change job_search_tracker.csv", reason: "other" },
  ]);
  expect(run).toMatchObject({ status: "finished", step: "Reading seen_jobs.json" });
});

test("a run that fails says so, with Claude's own words", async () => {
  expect(await play("failed")).toMatchObject({
    status: "failed",
    summary: null,
    problem: "Claude Code ended before it finished. The stand-in failed on purpose.",
  });
  expect(await play("crash")).toMatchObject({ status: "failed", problem: "Claude Code ended before it finished. The stand-in crashed on purpose." });
});

test("a run that can't start is a failed run that says why", async () => {
  const problem = async (env: Record<string, string>) => {
    set(env);
    expect(runs.start("rank")).toBeNull();
    const run = await ended(runs);
    expect(run.status).toBe("failed");
    return run.problem;
  };
  const missing = join(temp.dir, "missing");
  const script = join(temp.dir, "claude.cmd");
  writeFileSync(script, "");
  expect(await problem({ CLAUDE_PATH: missing })).toBe(`Claude Code wasn't found (${missing}).`);
  expect(await problem({ CLAUDE_PATH: script })).toContain("can't start Claude Code from a script file");
  // Not a program, so the system itself refuses to start it.
  const notAProgram = join(temp.dir, "claude.exe");
  writeFileSync(notAProgram, "");
  expect(await problem({ CLAUDE_PATH: notAProgram })).toContain("Claude Code couldn't be started.");
  expect(await problem({ JOB_SEARCH_DIR: missing })).toBe(`The job-search folder wasn't found (${missing}).`);
});

test("Claude Code is started with the fixed arguments, in the job-search folder, its command on standard input and no API key", async () => {
  const folder = join(temp.dir, "my job search");
  set({ JOB_SEARCH_DIR: folder, ANTHROPIC_API_KEY: "planted", OPENAI_API_KEY: "planted", ANTHROPIC_AUTH_TOKEN: "planted" });
  await Bun.write(join(folder, ".env"), "ANTHROPIC_API_KEY=planted\nFROM_DOTENV=planted\n");
  expect((await play("normal")).status).toBe("finished");

  const [started, ...more] = records();
  expect(more).toEqual([]);
  // The relay's port and token are new each run.
  const server = JSON.parse(started!.argv[started!.argv.indexOf("--mcp-config") + 1]!).mcpServers.jobsleuth as { args: string[] };
  const [port, token] = server.args.slice(-2);
  expect(started!.argv).toEqual(claudeArgs("rank", { port: Number(port), token: token! }));
  expect(started!.stdin).toBe("/rank\n");
  expect(started!.cwd).toBe(folder);
  const names = Object.keys(started!.env);
  for (const name of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_AUTH_TOKEN", "FROM_DOTENV"]) expect(names).not.toContain(name);
  expect(started!.env.ENABLE_CLAUDEAI_MCP_SERVERS).toBe("false");
});

test("Stop ends Claude and everything it started, orphans too, and the run is stopped", async () => {
  set({ STAND_IN_RUN: "hang" });
  runs.start("rank");
  const pids = await pidsIn(pidFile());
  expect(pids.map(isAlive)).toEqual([true, true, true]);
  expect(runs.start("rank")).toBe("Rank is running.");

  expect(runs.stop()).toBe(true);
  expect(runs.answer().run!.status).toBe("stopping");
  await allEnd(pids);
  expect(await ended(runs)).toMatchObject({ status: "stopped", problem: null });
  expect(records().length).toBe(1);
}, 40_000);

test("a run that finishes leaves nothing running", async () => {
  expect((await play("leftover")).status).toBe("finished");
  expect(existsSync(pidFile())).toBe(true);
  await allEnd(await pidsIn(pidFile()));
}, 40_000);
