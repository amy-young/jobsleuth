import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import type { CheckResult } from "../shared/closedCheck";
import type { Job } from "../shared/snapshot";
import { type ClosedChecks, createClosedCheck, eligible } from "./closedCheck";
import { closedChecks, hiddenRows, openDb, putBackJob } from "./db";
import { snapshotAnswer } from "./hiddenJobs";
import { JOB_SEARCH, jsonLines, REPO, setEnv, tempDir, until } from "./runTestHelpers";
import { createWork, type Work } from "./work";

// Check for closed jobs, against fixtures/closed-check-snapshot.json, with the stand-in reader in the pretend folder.
// Its jobs, in order: two closed postings (jc1closed, posted long ago, and jc9closed, posted 5 days before NOW), two open
// ones (jc3open, jc11new), a 404, a sign-in page, a "likely closed", an error, two jobs at slow.example.com (the first
// answers 429), one with no portal, and one on a board whose posting has no Status line (jc12quiet, posted long ago).

const NOW = new Date(2026, 10, 20, 12);
let temp: ReturnType<typeof tempDir>;
let db: Database;
let work: Work;
let checks: ClosedChecks;
let restoreEnv: () => void;
const recordFile = () => join(temp.dir, "reads.jsonl");

beforeEach(() => {
  temp = tempDir();
  db = openDb(":memory:");
  work = createWork();
  checks = createClosedCheck(db, work, { pauseMs: 0, now: () => NOW });
  restoreEnv = setEnv({
    JOB_SEARCH_DIR: JOB_SEARCH,
    SNAPSHOT_PATH: join(REPO, "fixtures/closed-check-snapshot.json"),
    STAND_IN_READER_RECORD: recordFile(),
  });
});
afterEach(async () => {
  await checks.close();
  restoreEnv();
  db.close();
  temp.remove();
});

const ended = () =>
  until("the check ends", () => {
    const { check } = checks.answer();
    return check?.status === "ended" ? check : null;
  });
const visible = () => {
  const answer = snapshotAnswer(db);
  if ("problem" in answer) throw new Error(answer.problem);
  return answer.snapshot.jobs.map(({ id }) => id);
};
type Read = { event: string; url: string; at: number };
/** What the stand-in reader recorded. `writing` while the check may still be reading. */
const reads = (writing = false) => jsonLines<Read>(recordFile(), { writing });

test("a check reads the postings one at a time and moves only the ones that say they've closed to Hidden jobs", async () => {
  expect(checks.start()).toBeNull();
  expect(await ended()).toEqual({
    status: "ended",
    done: 12,
    total: 12,
    closed: 2,
    unchecked: ["jc4missing", "jc5signin", "jc7likely", "jc8error", "jc10noportal"],
    silent: ["jc12quiet"],
    slowed: [{ site: "slow.example.com", jobs: ["jc2slowopen", "jc6slowclosed"] }],
    stopped: false,
  });

  expect(hiddenRows(db)).toEqual([
    { jobId: "jc9closed", reason: "posting_closed", hiddenAt: NOW.toISOString() },
    { jobId: "jc1closed", reason: "posting_closed", hiddenAt: NOW.toISOString() },
  ]);
  // A 404, a sign-in page, "likely closed", an error, a slowed site, no reader and a site that doesn't say all leave the
  // job on the list.
  expect(visible()).toEqual(["jc2slowopen", "jc3open", "jc4missing", "jc5signin", "jc6slowclosed", "jc7likely", "jc8error", "jc10noportal", "jc11new", "jc12quiet"]);

  // Every job the reader read keeps its result and time; one it skipped or couldn't start for has none.
  const saved = closedChecks(db);
  expect(Object.fromEntries([...saved].map(([id, { result }]) => [id, result]))).toEqual({
    jc1closed: "closed",
    jc3open: "open",
    jc4missing: "unchecked",
    jc5signin: "unchecked",
    jc7likely: "unchecked",
    jc8error: "unchecked",
    jc9closed: "closed",
    jc11new: "open",
    jc12quiet: "silent",
  } satisfies Record<string, CheckResult>);
  expect(saved.get("jc1closed")!.checkedAt).toBe(NOW.toISOString());

  // One at a time: each read ends before the next starts, and once slow.example.com asked to slow down, its other job
  // wasn't read, while the rest went on.
  const events = reads();
  expect(events.map(({ event }) => event)).toEqual(Array.from({ length: 10 }, () => ["start", "end"]).flat());
  expect(events.filter(({ event, url }) => event === "start" && url.includes("slow.example.com"))).toHaveLength(1);
  expect(events.at(-1)!.url).toContain("/board/ashgrove");
});

test("progress counts move, and Stop ends the check mid-way with the rest neither read nor hidden", async () => {
  await checks.close();
  checks = createClosedCheck(db, work, { pauseMs: 60_000, now: () => NOW });
  expect(checks.start()).toBeNull();
  expect(checks.answer().check).toMatchObject({ status: "checking", done: 0, total: 12 });
  await until("the first read is done", () => checks.answer().check!.done === 1);
  expect(checks.stop()).toBe(true);
  expect(checks.stop()).toBe(false);
  expect(await ended()).toMatchObject({ done: 1, total: 12, closed: 1, stopped: true });
  expect(reads().filter(({ event }) => event === "start")).toHaveLength(1);
  expect(hiddenRows(db).map(({ jobId }) => jobId)).toEqual(["jc1closed"]);
  expect(closedChecks(db).size).toBe(1);
});

test("Stop during a read ends the reader, and that job is neither counted nor saved", async () => {
  const restore = setEnv({ SNAPSHOT_PATH: undefined });
  try {
    // A snapshot whose first job's posting never loads.
    const hanging = join(temp.dir, "hang.json");
    const snapshot = JSON.parse(readFileSync(join(REPO, "fixtures/closed-check-snapshot.json"), "utf8"));
    snapshot.jobs[0].url = "https://jobs.example.com/demo/hang/northwind";
    await Bun.write(hanging, JSON.stringify(snapshot));
    process.env.SNAPSHOT_PATH = hanging;
    expect(checks.start()).toBeNull();
    await until("the read starts", () => reads(true).length > 0);
    checks.stop();
    expect(await ended()).toMatchObject({ done: 0, closed: 0, unchecked: [], silent: [], stopped: true });
    expect(closedChecks(db).size).toBe(0);
  } finally {
    restore();
  }
});

test("a job put back stays on the list with its closed result kept, until a newer check finds it closed again", async () => {
  checks.start();
  await ended();
  expect(putBackJob(db, "jc1closed")).toBe(true);
  expect(putBackJob(db, "jc9closed")).toBe(true);
  expect(closedChecks(db).get("jc9closed")!.result).toBe("closed");
  expect(visible()).toEqual(expect.arrayContaining(["jc1closed", "jc9closed"]));

  // A newer check rereads jc1closed, whose posting is old, and finds it closed again. jc9closed's posting is recent and
  // was found closed today, so it isn't read again, and its stored result doesn't hide it.
  checks.start();
  const again = await ended();
  expect(again.closed).toBe(1);
  expect(visible()).not.toContain("jc1closed");
  expect(visible()).toContain("jc9closed");
  expect(reads().filter(({ event, url }) => event === "start" && url.includes("/closed/"))).toHaveLength(3);
});

test("each read starts only after the pause since the one before ended", async () => {
  const PAUSE = 1_500;
  await checks.close();
  checks = createClosedCheck(db, work, { pauseMs: PAUSE, now: () => NOW });
  checks.start();
  await until("the second read ends", () => reads(true).filter(({ event }) => event === "end").length >= 2);
  checks.stop();
  await ended();
  const [, firstEnd, secondStart] = reads();
  expect(secondStart!.event).toBe("start");
  expect(secondStart!.at - firstEnd!.at).toBeGreaterThanOrEqual(PAUSE);
}, 20_000);

test("with nothing closed left to find, a check says none closed, and a job on a site that doesn't say isn't read again", async () => {
  checks.start();
  await ended();
  checks.start();
  expect(await ended()).toMatchObject({ closed: 0, unchecked: ["jc4missing", "jc5signin", "jc7likely", "jc8error", "jc10noportal"], silent: [], stopped: false });
  expect(reads().filter(({ event, url }) => event === "start" && url.includes("/board/"))).toHaveLength(1);
});

test("a check doesn't start without the folder, while one is going, or while something else is", async () => {
  const restore = setEnv({ JOB_SEARCH_DIR: undefined });
  try {
    expect(checks.start()).toBe("Set JOB_SEARCH_DIR to your AI Job Search folder to use this.");
    expect(checks.answer()).toEqual({ unavailable: "Set JOB_SEARCH_DIR to your AI Job Search folder to use this.", check: null });
  } finally {
    restore();
  }
  let running = true;
  work.add(() => (running ? "Score jobs is running." : null));
  expect(checks.start()).toBe("Score jobs is running.");
  running = false;
  await checks.close();
  checks = createClosedCheck(db, work, { pauseMs: 60_000, now: () => NOW });
  expect(checks.start()).toBeNull();
  expect(checks.start()).toBe("Checking for closed jobs. Wait for it to finish, or stop it.");
  expect(work.busy()).toBe("Checking for closed jobs. Wait for it to finish, or stop it.");
  checks.stop();
  await ended();
  expect(work.busy()).toBeNull();
});

test("a job is checked when its posting is more than 14 days old, or it hasn't been read in 7 days, but one on a site that doesn't say waits the 7 days", () => {
  const job = (id: string, postedDate: string | null) => ({ id, postedDate }) as Job;
  const checked = (result: CheckResult, at: Date) => ({ result, checkedAt: at.toISOString() });
  const daysAgo = (n: number) => new Date(2026, 10, 20 - n, 9);
  const jobs = [
    job("old", "2026-11-05"), // 15 days
    job("edge", "2026-11-06"), // 14 days
    job("never", "2026-11-19"),
    job("open6", "2026-11-19"),
    job("open7", "2026-11-19"),
    job("unchecked1", "2026-11-19"),
    job("undated", null),
    job("silentOld", "2026-10-01"),
    job("silentOld7", "2026-10-01"),
  ];
  const checks = new Map([
    ["old", checked("open", daysAgo(1))],
    ["edge", checked("open", daysAgo(1))],
    ["open6", checked("open", daysAgo(6))],
    ["open7", checked("open", daysAgo(7))],
    ["unchecked1", checked("unchecked", daysAgo(1))],
    ["undated", checked("closed", daysAgo(2))],
    ["silentOld", checked("silent", daysAgo(6))],
    ["silentOld7", checked("silent", daysAgo(7))],
  ]);
  expect(eligible(jobs, checks, NOW).map(({ id }) => id)).toEqual(["old", "never", "open7", "unchecked1", "silentOld7"]);
});
