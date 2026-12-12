import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { createApp } from "./app";
import { openDb, recordEvent, saveRun, summarizeEvents } from "./db";
import { localDate } from "../shared/localDate";

let dir: string;
let db: Database;
// Some tests set SNAPSHOT_PATH or STALE_AFTER_DAYS; put back whatever the shell had.
const savedSnapshotPath = process.env.SNAPSHOT_PATH;
const savedStaleAfter = process.env.STALE_AFTER_DAYS;

const DEMO = join(import.meta.dir, "../../fixtures/demo-snapshot.json");
/** A POST as JobSleuth's own page sends it: the app's test requests go to http://localhost. */
const OWN_PAGE_POST = { method: "POST", headers: { Origin: "http://localhost" } };
const opens = () => summarizeEvents(db, "opened").count;

beforeEach(() => {
  delete process.env.SNAPSHOT_PATH;
  delete process.env.STALE_AFTER_DAYS;
  dir = mkdtempSync(join(tmpdir(), "app-test-"));
  db = openDb(join(dir, "app.db"));
});

afterEach(() => {
  db.close(); // close before deleting: Windows refuses to delete an open file
  rmSync(dir, { recursive: true, force: true });
  if (savedSnapshotPath === undefined) delete process.env.SNAPSHOT_PATH;
  else process.env.SNAPSHOT_PATH = savedSnapshotPath;
  if (savedStaleAfter === undefined) delete process.env.STALE_AFTER_DAYS;
  else process.env.STALE_AFTER_DAYS = savedStaleAfter;
});

test("health answers ok", async () => {
  const res = await createApp(db).request("/health");
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("ok");
});

test("a snapshot that cannot be used is a 500 naming the problem and path, and the server keeps serving", async () => {
  const app = createApp(db);
  const missing = join(dir, "missing.json");
  process.env.SNAPSHOT_PATH = missing;
  const res = await app.request("/api/snapshot");
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ problem: "Snapshot file not found.", path: missing });

  // Fixing the path needs no restart: the next request reads the file again.
  process.env.SNAPSHOT_PATH = join(import.meta.dir, "../../fixtures/demo-snapshot.json");
  const fixed = await app.request("/api/snapshot");
  expect(fixed.status).toBe(200);
  expect((await fixed.json()).source).toBe("own");
  expect((await app.request("/health")).status).toBe(200);
});

test("the snapshot answer carries the out-of-date threshold, and the raw value when it fell back", async () => {
  const app = createApp(db);
  const staleAfter = async () => (await (await app.request("/api/snapshot")).json()).staleAfter;
  expect(await staleAfter()).toEqual({ days: 14, invalid: null });
  process.env.STALE_AFTER_DAYS = "7";
  expect(await staleAfter()).toEqual({ days: 7, invalid: null });
  process.env.STALE_AFTER_DAYS = "abc";
  expect(await staleAfter()).toEqual({ days: 14, invalid: "abc" });
});

test("a snapshot with a required field of the wrong type is a 500 naming the field and path, and the server keeps serving", async () => {
  const app = createApp(db);
  const path = join(dir, "jobs-null.json");
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(DEMO, "utf8")), jobs: null }));
  process.env.SNAPSHOT_PATH = path;
  const res = await app.request("/api/snapshot");
  expect(res.status).toBe(500);
  const body = await res.json();
  expect(body.problem).toContain("jobs");
  expect(body.path).toBe(path);
  expect(await (await app.request("/health")).text()).toBe("ok");
});

test("an open with the demo data records nothing", async () => {
  const res = await createApp(db).request("/api/opened", OWN_PAGE_POST);
  expect(res.status).toBe(204);
  expect(opens()).toBe(0);
});

test("each open with an own snapshot records one open", async () => {
  process.env.SNAPSHOT_PATH = DEMO;
  const app = createApp(db);
  expect((await app.request("/api/opened", OWN_PAGE_POST)).status).toBe(204);
  expect((await app.request("/api/opened", OWN_PAGE_POST)).status).toBe(204);
  expect(opens()).toBe(2);
});

test("an own snapshot that cannot be used records nothing", async () => {
  process.env.SNAPSHOT_PATH = join(dir, "missing.json");
  expect((await createApp(db).request("/api/opened", OWN_PAGE_POST)).status).toBe(204);
  expect(opens()).toBe(0);
});

test("a failed open write is logged", async () => {
  process.env.SNAPSHOT_PATH = DEMO;
  const noTable = new Database(":memory:");
  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    const app = createApp(noTable);
    logged.mockClear(); // the runs' start-up sweep finds no table either; this is about the open
    const res = await app.request("/api/opened", OWN_PAGE_POST);
    expect(res.status).toBe(500);
    expect(logged).toHaveBeenCalled();
  } finally {
    logged.mockRestore();
    noTable.close();
  }
});

test("opens survive a restart", async () => {
  process.env.SNAPSHOT_PATH = DEMO;
  await createApp(db).request("/api/opened", OWN_PAGE_POST);
  db.close();
  db = openDb(join(dir, "app.db")); // afterEach closes this one
  expect(opens()).toBe(1);
});

/**
 * Runs `bun run stats` against a data folder and returns its lines.
 * bun test runs in UTC but a child process uses the machine's zone, so hand the
 * child this process's zone: its local dates then match `localDate` here.
 */
function stats(dataDir: string): string[] {
  const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const p = Bun.spawnSync(["bun", "scripts/stats.ts"], { env: { ...process.env, DATA_DIR: dataDir, TZ }, stdout: "pipe" });
  return p.stdout.toString().trim().split(/\r?\n/);
}

test("stats on a fresh clone prints zeros and none, and creates nothing", () => {
  const empty = join(dir, "fresh");
  expect(stats(empty)).toEqual([
    "days used (last 14): 0 of 14",
    "opens (last 14): 0",
    "last opened: none",
    "runs finished (last 14): 0",
    "applications drafted (last 14): 0",
  ]);
  expect(existsSync(empty)).toBe(false);
});

test("stats reads opens recorded by another process", () => {
  recordEvent(db, "opened");
  expect(stats(dir)).toEqual([
    "days used (last 14): 1 of 14",
    "opens (last 14): 1",
    `last opened: ${localDate(new Date())}`,
    "runs finished (last 14): 0",
    "applications drafted (last 14): 0",
  ]);
});

test("stats counts the runs another process saved as finished, and only those", () => {
  const time = new Date().toISOString();
  for (const status of ["finished", "stopped", "failed"] as const) {
    saveRun(db, { id: status, type: "rank", focus: null, status, startedAt: time, endedAt: time, step: null, asks: [], refused: [], summary: null, problem: null, refresh: null });
  }
  expect(stats(dir).slice(3)).toEqual(["runs finished (last 14): 1", "applications drafted (last 14): 0"]);
});
