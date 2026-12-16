import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import type { ClosedCheckAnswer } from "../shared/closedCheck";
import { createApp } from "./app";
import { type ClosedChecks, createClosedCheck } from "./closedCheck";
import { hiddenRows, openDb } from "./db";
import { createRuns, type Runs } from "./runs";
import { ended, JOB_SEARCH, REPO, setEnv, STAND_IN, tempDir, until } from "./runTestHelpers";
import { createWork } from "./work";

// Check for closed jobs over HTTP: who may start it, what it may be given, and that it and a run never go together.

let temp: ReturnType<typeof tempDir>;
let db: Database;
let runs: Runs;
let checks: ClosedChecks;
let app: ReturnType<typeof createApp>;
let restoreEnv: () => void;

beforeEach(() => {
  temp = tempDir();
  db = openDb(":memory:");
  const work = createWork();
  runs = createRuns(db, work);
  // A long pause, so a check is still going while a test looks.
  checks = createClosedCheck(db, work, { pauseMs: 60_000 });
  app = createApp(db, work, runs, checks);
  restoreEnv = setEnv({
    CLAUDE_PATH: STAND_IN,
    JOB_SEARCH_DIR: JOB_SEARCH,
    SNAPSHOT_PATH: join(REPO, "fixtures/closed-check-snapshot.json"),
    STAND_IN_RUN: "hang",
    STAND_IN_READER_RECORD: join(temp.dir, "reads.jsonl"),
  });
});
afterEach(async () => {
  await Promise.all([runs.close(), checks.close()]);
  restoreEnv();
  db.close();
  temp.remove();
});

const OWN = { Origin: "http://localhost", "Content-Type": "application/json" };
const post = (path: string, body: unknown = undefined, headers: Record<string, string> = OWN) =>
  app.request(path, { method: "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) });
const said = async (res: Response | Promise<Response>) => {
  const r = await res;
  return { status: r.status, body: (await r.json()) as ClosedCheckAnswer & { problem?: string } };
};

test("the page starts a check, follows it and stops it, and a stop with nothing going is refused", async () => {
  expect(await said(app.request("/api/closed-check", { headers: OWN }))).toEqual({ status: 200, body: { unavailable: null, check: null } });
  expect(await said(post("/api/closed-check/stop"))).toEqual({ status: 409, body: { problem: "No check for closed jobs is going." } as never });
  const started = await said(post("/api/closed-check"));
  expect(started.status).toBe(202);
  expect(started.body.check).toMatchObject({ status: "checking", done: 0, total: 12 });
  await until("the first job is read", () => checks.answer().check!.done === 1);
  expect((await said(post("/api/closed-check/stop"))).status).toBe(202);
  await until("the check ends", () => checks.answer().check!.status === "ended");
  expect((await said(app.request("/api/closed-check", { headers: OWN }))).body.check).toMatchObject({ status: "ended", done: 1, closed: 1, stopped: true });
}, 30_000);

test("another website can't start, stop or read a check", async () => {
  const foreign: Record<string, string>[] = [{ Origin: "https://evil.example" }, {}, { Origin: "http://localhost", "Sec-Fetch-Site": "cross-site" }];
  for (const headers of foreign) {
    expect((await post("/api/closed-check", undefined, headers)).status).toBe(403);
    expect((await post("/api/closed-check/stop", undefined, headers)).status).toBe(403);
  }
  expect((await app.request("/api/closed-check", { headers: { Host: "evil.example" } })).status).toBe(403);
  expect(checks.answer().check).toBeNull();
});

test("a check reads only the snapshot's own links: a request naming a posting is refused, and nothing is read", async () => {
  for (const body of [{ url: "https://jobs.example.com/demo/closed/x" }, { posting: "x" }, { link: "x" }, { jobs: ["jc3open"] }]) {
    expect(await said(post("/api/closed-check", body))).toEqual({ status: 400, body: { problem: "Check for closed jobs reads only the snapshot's own posting links." } as never });
  }
  expect(checks.answer().check).toBeNull();
});

test("no check starts during a run, no run starts during a check, and neither without the folder", async () => {
  expect((await post("/api/run", { type: "rank" })).status).toBe(202);
  expect(await said(post("/api/closed-check"))).toEqual({ status: 409, body: { problem: "Score new jobs is running." } as never });
  await post("/api/run/stop");
  await ended(runs);

  expect((await post("/api/closed-check")).status).toBe(202);
  expect(await said(post("/api/run", { type: "rank" }))).toMatchObject({ status: 409, body: { problem: "Checking for closed jobs. Wait for it to finish, or stop it." } });
  expect(runs.answer().run!.status).toBe("stopped");
  await checks.close();

  delete process.env.JOB_SEARCH_DIR; // afterEach puts it back
  expect(await said(post("/api/closed-check"))).toEqual({ status: 409, body: { problem: "Set JOB_SEARCH_DIR to your AI Job Search folder to use this." } as never });
  expect((await said(app.request("/api/closed-check", { headers: OWN }))).body.unavailable).toBe("Set JOB_SEARCH_DIR to your AI Job Search folder to use this.");
}, 30_000);

test("the page can't hide a job as closed by its posting: only a check does", async () => {
  const hide = await said(post("/api/hidden", { job: "jc3open", reason: "posting_closed" }));
  expect(hide).toEqual({ status: 400, body: { problem: "That isn't a reason to hide a match." } as never });
  expect(hiddenRows(db)).toEqual([]);
});
