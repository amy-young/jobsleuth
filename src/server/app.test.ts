import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { createApp } from "./app";
import { openDb, recordEvent } from "./db";

let dir: string;
let db: Database;
// Some tests set SNAPSHOT_PATH; put back whatever the shell had.
const savedSnapshotPath = process.env.SNAPSHOT_PATH;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "app-test-"));
  db = openDb(join(dir, "app.db"));
});

afterEach(() => {
  db.close(); // close before deleting: Windows refuses to delete an open file
  rmSync(dir, { recursive: true, force: true });
  if (savedSnapshotPath === undefined) delete process.env.SNAPSHOT_PATH;
  else process.env.SNAPSHOT_PATH = savedSnapshotPath;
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

test("events are counted by type, with zeros for types not seen", async () => {
  expect(await (await createApp(db).request("/api/events/count")).json()).toEqual({ opened: 0 });
  recordEvent(db, "opened");
  recordEvent(db, "opened");
  expect(await (await createApp(db).request("/api/events/count")).json()).toEqual({ opened: 2 });
});

test("stats prints the same format with no database at all", () => {
  const empty = mkdtempSync(join(tmpdir(), "stats-test-"));
  try {
    const p = Bun.spawnSync(["bun", "scripts/stats.ts"], { env: { ...process.env, DATA_DIR: empty }, stdout: "pipe" });
    expect(p.stdout.toString().trim()).toBe("opened 0");
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});
