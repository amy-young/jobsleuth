import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BUTTONS, claudeArgs } from "./claudeCommand";
import { closeOnSignals } from "./closing";
import type { PastRun, Run, RunType } from "../shared/run";
import type { Snapshot } from "../shared/snapshot";
import type { Database } from "bun:sqlite";
import { countFinished, hideJob, openDb, recentRuns, saveRun } from "./db";
import { createRuns, type Runs } from "./runs";
import { claudeProblem, EXPORT_STOPPED, exportedElsewhere, exportFailed, troubleMessage } from "./runTrouble";
import { allEnd, ended, isAlive, JOB_SEARCH, pidsIn, REPO, setEnv, STAND_IN, tempDir } from "./runTestHelpers";
import { EXPORTED_SNAPSHOT } from "./snapshot";

let temp: ReturnType<typeof tempDir>;
let db: Database;
let runs: Runs;
let restoreEnv: (() => void)[];
const set = (values: Record<string, string | undefined>) => restoreEnv.push(setEnv(values));
const pidFile = () => join(temp.dir, "pids.json");
const recordFile = () => join(temp.dir, "record.jsonl");
const exportRecordFile = () => join(temp.dir, "export-record.jsonl");
/** How a stand-in was started, once per start. */
const readRecords = (file: string) =>
  existsSync(file)
    ? readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { argv: string[]; cwd: string; stdin: string; env: Record<string, string> })
    : [];
const records = () => readRecords(recordFile());
const exports = () => readRecords(exportRecordFile());

beforeEach(() => {
  temp = tempDir();
  db = openDb(":memory:");
  runs = createRuns(db);
  restoreEnv = [];
  set({
    CLAUDE_PATH: STAND_IN,
    JOB_SEARCH_DIR: JOB_SEARCH,
    STAND_IN_DELAY_MS: "0",
    STAND_IN_RUN: undefined,
    STAND_IN_PIDS: pidFile(),
    STAND_IN_RECORD: recordFile(),
    STAND_IN_EXPORT: undefined,
    STAND_IN_EXPORT_RECORD: exportRecordFile(),
    SNAPSHOT_PATH: undefined,
  });
});
afterEach(async () => {
  await runs.close();
  db.close();
  restoreEnv.reverse().forEach((restore) => restore());
  temp.remove();
});

/** Starts a run of the stand-in's and waits for it to end. */
async function play(name: string, type: RunType = "rank", focus: string | null = null) {
  set({ STAND_IN_RUN: name });
  expect(runs.start(type, focus)).toBeNull();
  expect(runs.answer().run).toMatchObject({ type, focus, status: "running", endedAt: null, refresh: null });
  return ended(runs);
}

/** A copy of the pretend job-search folder, which a run may export into, as the job-search folder. */
function ownFolder(): string {
  const folder = join(temp.dir, "job-search");
  cpSync(JOB_SEARCH, folder, { recursive: true });
  set({ JOB_SEARCH_DIR: folder });
  return folder;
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

/** A failed run, once it has ended: nothing refreshed, and the buttons on again, so a run can be tried again. */
async function failedRun(): Promise<Run> {
  const run = await ended(runs);
  expect(run).toMatchObject({ status: "failed", summary: null, refresh: null });
  expect(run.endedAt).not.toBeNull();
  expect(runs.answer()).toEqual({ unavailable: null, run });
  return run;
}

test("a run that fails says so and what to do, with Claude's own words, and another can start", async () => {
  for (const [name, quoted] of [
    ["failed", "The stand-in failed on purpose."],
    ["crash", "The stand-in crashed on purpose."],
    ["unknown", "Not logged in · Please run /login. Usage limit reached. Do you trust the files in this folder?"],
  ]) {
    set({ STAND_IN_RUN: name });
    expect(runs.start("rank")).toBeNull();
    expect((await failedRun()).problem).toBe(troubleMessage("failed", { quoted }));
  }
});

test("a run Claude Code reports as signed out or over the plan's usage limit says that, and what to do", async () => {
  for (const [name, trouble, quoted] of [
    ["signed-out", "signedOut", "Not logged in · Please run /login"],
    ["limit", "limit", "The stand-in's usage limit was reached on purpose."],
  ] as const) {
    set({ STAND_IN_RUN: name });
    expect(runs.start("rank")).toBeNull();
    expect((await failedRun()).problem).toBe(troubleMessage(trouble, { quoted }));
  }
});

test("a run that can't start is a failed run that says why and what to do", async () => {
  const problem = async (env: Record<string, string>) => {
    set(env);
    expect(runs.start("rank")).toBeNull();
    return (await failedRun()).problem;
  };
  const missing = join(temp.dir, "missing");
  const script = join(temp.dir, "claude.cmd");
  writeFileSync(script, "");
  expect(await problem({ CLAUDE_PATH: missing })).toBe(troubleMessage("notInstalled", { path: missing }));
  expect(await problem({ CLAUDE_PATH: script })).toBe(claudeProblem({ problem: "script", name: script }));
  // Not a program, so the system itself refuses to start it.
  const notAProgram = join(temp.dir, "claude.exe");
  writeFileSync(notAProgram, "");
  expect(await problem({ CLAUDE_PATH: notAProgram })).toContain(`The program couldn't be started (${notAProgram}).`);
  set({ CLAUDE_PATH: STAND_IN });
  expect(await problem({ JOB_SEARCH_DIR: missing })).toBe(troubleMessage("folderMissing", { path: missing }));
  // A folder, but not one AI Job Search set up.
  const other = join(temp.dir, "other");
  mkdirSync(other);
  expect(await problem({ JOB_SEARCH_DIR: other })).toBe(troubleMessage("notJobSearch", { path: other }));
  // Fixed, it runs.
  set({ JOB_SEARCH_DIR: JOB_SEARCH, STAND_IN_RUN: "normal" });
  expect(runs.start("rank")).toBeNull();
  expect((await ended(runs)).status).toBe("finished");
});

test("Claude Code is started with the fixed arguments, in the job-search folder, its command on standard input and no API key", async () => {
  const folder = join(temp.dir, "my job search");
  set({ JOB_SEARCH_DIR: folder, ANTHROPIC_API_KEY: "planted", OPENAI_API_KEY: "planted", ANTHROPIC_AUTH_TOKEN: "planted" });
  await Bun.write(join(folder, ".env"), "ANTHROPIC_API_KEY=planted\nFROM_DOTENV=planted\n");
  await Bun.write(join(folder, "tools/export_snapshot.py"), "");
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
  expect(runs.start("rank")).toBe("Score jobs is running.");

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

test("Find jobs sends /job-scraper, with the focus after it when there is one, and offering more work still counts as finished", async () => {
  ownFolder();
  const plain = await play("scrape", "scrape");
  expect(plain).toMatchObject({ type: "scrape", focus: null, status: "finished", problem: null });
  expect(plain.summary).toEndWith("Would you like me to rank them now?");
  const focused = await play("scrape", "scrape", "product manager");
  expect(focused).toMatchObject({ focus: "product manager", status: "finished" });
  expect(records().map(({ stdin }) => stdin)).toEqual(["/job-scraper\n", "/job-scraper product manager\n"]);
});

test("Score jobs and Find jobs both start Claude Code told to name JobSleuth's buttons rather than slash commands", async () => {
  ownFolder();
  await play("normal");
  await play("scrape", "scrape");
  const told = records().map(({ argv, stdin }) => [stdin, argv[argv.indexOf("--append-system-prompt") + 1]]);
  expect(told).toEqual([
    ["/rank\n", expect.stringContaining(BUTTONS)],
    ["/job-scraper\n", expect.stringContaining(BUTTONS)],
  ]);
});

test("a run that finishes refreshes the snapshot: the exporter runs in the folder without SNAPSHOT_PATH, and the number waiting comes from the new snapshot", async () => {
  const folder = ownFolder();
  // The jobs found but not yet scored, and the postings that couldn't be read and will be tried again.
  const { ranking } = JSON.parse(readFileSync(join(REPO, "fixtures/demo-snapshot.json"), "utf8")) as { ranking: { new: number; unreachable: number } };
  const waiting = ranking.new + ranking.unreachable;
  const run = await play("normal");
  expect(run).toMatchObject({ status: "finished", problem: null, refresh: { status: "done", waiting, unchecked: 0 } });
  const [exporter, ...more] = exports();
  expect(more).toEqual([]);
  expect(exporter!.argv).toEqual(["tools/export_snapshot.py"]);
  expect(exporter!.cwd).toBe(folder);
  expect(Object.keys(exporter!.env)).not.toContain("SNAPSHOT_PATH");
  expect(existsSync(join(folder, EXPORTED_SNAPSHOT))).toBe(true);
});

test("a finished run counts the visible postings in the new snapshot that still need the hidden-text check", async () => {
  ownFolder();
  // The fixture's two not_run jobs; its clean and flagged ones, and those with no value, don't count.
  set({ STAND_IN_SNAPSHOT: join(REPO, "fixtures/posting-check-snapshot.json") });
  expect(await play("normal")).toMatchObject({ status: "finished", refresh: { status: "done", unchecked: 2 } });
  // A hidden job is off the screens (withHidden), so it doesn't count either.
  const checked = JSON.parse(readFileSync(join(REPO, "fixtures/posting-check-snapshot.json"), "utf8")) as { jobs: { id: string; postingCheck?: string }[] };
  hideJob(db, checked.jobs.find((job) => job.postingCheck === "not_run")!.id, "marked_closed");
  expect(await play("normal")).toMatchObject({ status: "finished", refresh: { status: "done", unchecked: 1 } });
});

test("an exporter that fails, writes a snapshot that can't be used, or can't be found leaves the run finished, with what to do", async () => {
  const folder = ownFolder();
  const refreshed = async (env: Record<string, string>) => {
    set(env);
    const run = await play("normal");
    expect(run).toMatchObject({ status: "finished", problem: null, refresh: { status: "failed" } });
    return (run.refresh as { message: string }).message;
  };
  // What happened, what to do, then what the exporter said.
  expect(await refreshed({ STAND_IN_EXPORT: "fail" })).toBe(
    "Refreshing the snapshot failed, so the screens still show the earlier data. To see why, run python tools/export_snapshot.py in your job-search folder, then reload JobSleuth. The exporter said: “The stand-in exporter failed on purpose.”",
  );
  expect(exportFailed("")).toEndWith("then reload JobSleuth.");
  const bad = await refreshed({ STAND_IN_EXPORT: "bad" });
  expect(bad).toStartWith(`The new snapshot can't be used (${join(folder, EXPORTED_SNAPSHOT)}), so the screens still show the earlier data. To try again, run python tools/export_snapshot.py`);
  expect(bad).toContain("not valid JSON");
  const missing = join(temp.dir, "python");
  expect(await refreshed({ PYTHON_PATH: missing })).toStartWith(`Python wasn't found (${missing}), so the screens still show the earlier data. Set PYTHON_PATH`);
});

test("when SNAPSHOT_PATH names another file, a refreshed run says the screens won't show the new results", async () => {
  const folder = ownFolder();
  const other = join(REPO, "fixtures/demo-snapshot.json");
  set({ SNAPSHOT_PATH: other });
  const run = await play("normal");
  expect(run.status).toBe("finished");
  expect(run.refresh).toEqual({ status: "elsewhere", message: exportedElsewhere(join(folder, EXPORTED_SNAPSHOT), other) });
  // The exporter still never sees it.
  expect(Object.keys(exports()[0]!.env)).not.toContain("SNAPSHOT_PATH");
});

test("a run that fails or is stopped refreshes nothing", async () => {
  ownFolder();
  expect(await play("failed")).toMatchObject({ status: "failed", refresh: null });
  set({ STAND_IN_RUN: "hang" });
  runs.start("rank");
  await pidsIn(pidFile());
  runs.stop();
  expect(await ended(runs)).toMatchObject({ status: "stopped", refresh: null });
  expect(exports()).toEqual([]);
}, 40_000);

test("Stop while the snapshot refreshes ends the exporter, and the run is stopped with the earlier data kept", async () => {
  ownFolder();
  const exportPids = join(temp.dir, "export-pids.json");
  set({ STAND_IN_RUN: "normal", STAND_IN_EXPORT: "hang", STAND_IN_EXPORT_PIDS: exportPids });
  runs.start("scrape");
  const pids = await pidsIn(exportPids);
  expect(runs.answer().run).toMatchObject({ status: "running", refresh: { status: "refreshing" } });
  expect(runs.start("rank")).toBe("Find jobs is running.");
  expect(runs.stop()).toBe(true);
  await allEnd(pids);
  expect(await ended(runs)).toMatchObject({
    status: "stopped",
    problem: null,
    refresh: { status: "failed", message: EXPORT_STOPPED },
  });
}, 40_000);

/** What is saved of a run as it is now. */
const saved = ({ id, type, focus, status, startedAt, endedAt, summary, problem, documents, refused, suggestions, change, changes, waited }: Run) =>
  ({ id, type, focus, status, startedAt, endedAt, summary, problem, documents, refused, suggestions, change, changes, waited: waited.ms, asked: waited.ms! > 0 }) as PastRun;

test("every run is saved as it ended, finished, failed or stopped, with its type, focus, times, summary and problem", async () => {
  const finished = await play("scrape", "scrape", "product manager");
  const failed = await play("failed");
  set({ STAND_IN_RUN: "hang" });
  runs.start("rank");
  await pidsIn(pidFile());
  runs.stop();
  const stopped = await ended(runs);
  expect(finished.summary).not.toBeNull();
  expect(failed.problem).not.toBeNull();
  expect(recentRuns(db)).toEqual([saved(stopped), saved(failed), saved(finished)]);
  expect(recentRuns(db).map(({ status }) => status)).toEqual(["stopped", "failed", "finished"]);
}, 40_000);

test("a run whose snapshot export failed afterwards is saved as finished and counts", async () => {
  ownFolder();
  set({ STAND_IN_EXPORT: "fail" });
  const run = await play("normal");
  expect(run.refresh?.status).toBe("failed");
  expect(recentRuns(db)).toEqual([saved(run)]);
  expect(countFinished(db)).toBe(1);
});

test("closing JobSleuth stops its run, and it is saved as stopped with an end time", async () => {
  set({ STAND_IN_RUN: "hang" });
  runs.start("rank");
  const pids = await pidsIn(pidFile());
  let exited: number | undefined;
  let dispose = () => {};
  const closed = new Promise<void>((resolve) => {
    dispose = closeOnSignals(() => runs.close(), (code) => {
      exited = code;
      resolve();
    });
  });
  try {
    process.emit("SIGINT"); // Ctrl+C; closing.test.ts sends a real SIGTERM
    await closed;
  } finally {
    dispose();
  }
  expect(exited).toBe(0);
  await allEnd(pids);
  expect(recentRuns(db)).toEqual([expect.objectContaining({ status: "stopped", problem: null, endedAt: expect.any(String) })]);
}, 40_000);

test("a run cut off by a crash shows as interrupted when JobSleuth starts again, and a new run can start", async () => {
  const startedAt = new Date().toISOString();
  saveRun(db, { id: "cut-off", type: "rank", focus: null, drafting: null, status: "running", startedAt, endedAt: null, step: null, asks: [], refused: [], question: null, summary: null, problem: null, refresh: null, documents: null, suggestions: [], change: null, changes: null, waited: { ms: 0, since: null } });
  await runs.close();
  runs = createRuns(db); // JobSleuth starting again; afterEach closes this one
  expect(recentRuns(db).find(({ id }) => id === "cut-off")).toMatchObject({ status: "interrupted", endedAt: null });
  expect((await play("normal")).status).toBe("finished");
});

test("a run that can't be saved is logged, and still runs and ends", async () => {
  db.exec("DROP TABLE runs");
  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    const run = await play("normal");
    expect(run.status).toBe("finished");
    expect(runs.answer().run).toBe(run);
    expect(logged).toHaveBeenCalledTimes(2); // as it started and as it ended
  } finally {
    logged.mockRestore();
  }
});

/** The demo snapshot as the folder's exported file before a run: without three of its jobs, and one other scored differently. */
function demoBefore(folder: string, change: (snapshot: Snapshot) => void = () => {}): string[] {
  const demo = JSON.parse(readFileSync(join(REPO, "fixtures/demo-snapshot.json"), "utf8")) as Snapshot;
  const ids = demo.jobs.map(({ id }) => id);
  demo.jobs = demo.jobs.filter(({ id }) => ![ids[0], ids[3], ids[5]].includes(id));
  demo.jobs.find(({ id }) => id === ids[2])!.score = 40;
  change(demo);
  mkdirSync(join(folder, "reports"), { recursive: true });
  writeFileSync(join(folder, EXPORTED_SNAPSHOT), JSON.stringify(demo));
  return [ids[0], ids[2], ids[3], ids[5]] as string[];
}

test("a Score jobs run saves the jobs it scored, by comparing the snapshot before it with the one its export made", async () => {
  const scored = demoBefore(ownFolder(), (s) => (s.ranking.vetoed = 0));
  const run = await play("normal");
  expect(run.changes).toEqual({ kind: "scored", jobs: scored, ruledOut: 1, nothingWaiting: false });
  expect(recentRuns(db)[0]!.changes).toEqual(run.changes);
});

test("a Find jobs run saves how many more jobs wait to be scored", async () => {
  demoBefore(ownFolder(), (s) => Object.assign(s.ranking, { new: 0, unreachable: 0 }));
  expect((await play("scrape", "scrape")).changes).toEqual({ kind: "found", count: 2 });
});

test("with no snapshot before the run, or none usable after it, a run saves no count; nor does a run that fails or is stopped partway, or a type that counts nothing", async () => {
  const folder = ownFolder();
  rmSync(join(folder, EXPORTED_SNAPSHOT), { force: true });
  expect(await play("normal")).toMatchObject({ status: "finished", refresh: { status: "done" }, changes: null });
  expect(recentRuns(db)[0]!.changes).toBeNull();
  demoBefore(folder);
  set({ STAND_IN_EXPORT: "bad" });
  expect(await play("normal")).toMatchObject({ refresh: { status: "failed" }, changes: null });
  set({ STAND_IN_EXPORT: undefined });
  demoBefore(folder);
  expect(await play("failed")).toMatchObject({ status: "failed", changes: null });
  set({ STAND_IN_RUN: "hang" });
  expect(runs.start("rank")).toBeNull();
  await allEnd(await pidsIn(pidFile()).then((pids) => (runs.stop(), pids)));
  expect(await ended(runs)).toMatchObject({ status: "stopped", changes: null });
  expect(recentRuns(db).map(({ changes }) => changes)).toEqual([null, null, null, null]);
}, 40_000);

test("an Add a job run reads the posting through the posting check, refreshes the snapshot and saves the job it added, by JobSleuth's own count", async () => {
  const folder = ownFolder();
  mkdirSync(join(folder, "reports"), { recursive: true });
  cpSync(join(REPO, "fixtures/demo-snapshot.json"), join(folder, EXPORTED_SNAPSHOT));
  // As architecture.md gives it: relative to the repository, though the exporter runs in the job-search folder.
  set({ STAND_IN_SNAPSHOT: "fixtures/add-job-snapshot.json" });
  const link = "https://careers.example.com/fernhollow/jobs/4821";
  const run = await play("add-added", "add", link);
  expect(run).toMatchObject({ status: "finished", refused: [], refresh: { status: "done" } });
  expect(run.summary).toEndWith("Result: added (fernhollow-trust__data-programme-lead)");
  expect(run.changes).toEqual({ kind: "scored", jobs: ["jadd5e1f0c0a1"], ruledOut: 0, nothingWaiting: false });
  expect(records().map(({ stdin }) => stdin)).toEqual([`/add-job ${link}\n`]);
  expect(exports()).toHaveLength(1);
}, 30_000);
