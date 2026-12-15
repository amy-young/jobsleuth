import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setEnv } from "./runTestHelpers";
import { EXPORT_HINT, EXPORTED_SNAPSHOT, loadSnapshot, parseStaleAfterDays, snapshotPath } from "./snapshot";

const fixture = (name: string) => join(import.meta.dir, "../../fixtures", name);
const demo = () => JSON.parse(readFileSync(fixture("demo-snapshot.json"), "utf8"));

// These tests set SNAPSHOT_PATH and STALE_AFTER_DAYS themselves; put back whatever the shell had.
const saved = process.env.SNAPSHOT_PATH;
const savedStaleAfter = process.env.STALE_AFTER_DAYS;
let dir: string;
beforeEach(() => {
  delete process.env.SNAPSHOT_PATH;
  delete process.env.STALE_AFTER_DAYS;
  dir = mkdtempSync(join(tmpdir(), "snapshot-test-"));
});
afterEach(() => {
  if (saved === undefined) delete process.env.SNAPSHOT_PATH;
  else process.env.SNAPSHOT_PATH = saved;
  if (savedStaleAfter === undefined) delete process.env.STALE_AFTER_DAYS;
  else process.env.STALE_AFTER_DAYS = savedStaleAfter;
  rmSync(dir, { recursive: true, force: true });
});

/** Points SNAPSHOT_PATH at a temp file holding `text`, and returns its path. */
function snapshotFile(text: string): string {
  const path = join(dir, "snapshot.json");
  writeFileSync(path, text);
  process.env.SNAPSHOT_PATH = path;
  return path;
}

test("with SNAPSHOT_PATH unset, reads the demo snapshot and says so", () => {
  expect(loadSnapshot()).toEqual({ source: "demo", snapshot: demo(), staleAfter: { days: 14, invalid: null } });
});

test("with JOB_SEARCH_DIR set, reads the file the exporter writes there, and says how to get one, unless SNAPSHOT_PATH names another", () => {
  const restore = setEnv({ JOB_SEARCH_DIR: dir });
  try {
    const exported = join(dir, EXPORTED_SNAPSHOT);
    expect(snapshotPath()).toEqual({ path: exported, source: "own", exported: true });
    expect(loadSnapshot()).toEqual({ problem: `Snapshot file not found. ${EXPORT_HINT}`, path: exported });
    expect(EXPORT_HINT).toBe(
      "Find jobs or Rank exports a new one when it finishes, or run python tools/export_snapshot.py in your job-search folder, then reload.",
    );
    mkdirSync(join(dir, "reports"));
    writeFileSync(exported, JSON.stringify(demo()));
    expect(loadSnapshot()).toMatchObject({ source: "own", snapshot: demo() });

    const other = fixture("hostile-snapshot.json");
    process.env.SNAPSHOT_PATH = other;
    expect(snapshotPath()).toEqual({ path: other, source: "own", exported: false });
    // A file the owner named is theirs to fix, so nothing is added.
    process.env.SNAPSHOT_PATH = join(dir, "missing.json");
    expect(loadSnapshot()).toEqual({ problem: "Snapshot file not found.", path: join(dir, "missing.json") });
  } finally {
    restore();
  }
});

test("an unset STALE_AFTER_DAYS is 14 days", () => {
  expect(parseStaleAfterDays(undefined)).toEqual({ days: 14, invalid: null });
});

test("a whole number of days of 1 or more is used, with outer spaces ignored", () => {
  expect(parseStaleAfterDays("7")).toEqual({ days: 7, invalid: null });
  expect(parseStaleAfterDays(" 10 ")).toEqual({ days: 10, invalid: null });
  expect(parseStaleAfterDays("1")).toEqual({ days: 1, invalid: null });
});

test("anything else falls back to 14 days and keeps the raw value", () => {
  for (const raw of ["0", "-3", "7.5", "abc", ""]) {
    expect(parseStaleAfterDays(raw)).toEqual({ days: 14, invalid: raw });
  }
});

test("with SNAPSHOT_PATH set, reads that file as the person's own snapshot", () => {
  process.env.SNAPSHOT_PATH = fixture("hostile-snapshot.json");
  const loaded = loadSnapshot();
  if ("problem" in loaded) throw new Error(loaded.problem);
  expect(loaded.source).toBe("own");
  expect(loaded.snapshot.jobs[0]?.title).toBe("<img src=x onerror=alert(1)>");
});

test("a missing file is answered as not found, with its path", () => {
  const path = join(dir, "missing.json");
  process.env.SNAPSHOT_PATH = path;
  expect(loadSnapshot()).toEqual({ problem: "Snapshot file not found.", path });
});

test("a file that is not JSON is answered as such, with its path", () => {
  const path = snapshotFile("{ not json");
  const answer = loadSnapshot();
  expect(answer).toMatchObject({ path });
  expect("problem" in answer && answer.problem).toContain("not valid JSON");
});

test("JSON that is not an object (null or a number) is answered as a problem, with its path", () => {
  for (const text of ["null", "5"]) {
    const path = snapshotFile(text);
    const answer = loadSnapshot();
    expect(answer).toMatchObject({ path });
    expect("problem" in answer).toBe(true);
  }
});

test("missing required fields are named, with the path", () => {
  const { schemaVersion: _version, jobs: _jobs, targets: _targets, ...rest } = demo();
  const path = snapshotFile(JSON.stringify(rest));
  expect(loadSnapshot()).toEqual({ problem: "Snapshot file does not match its schema: schemaVersion is missing; targets is missing; jobs is missing.", path });
});

test("a schemaVersion that is not a string is a version problem, not a good snapshot", () => {
  const path = snapshotFile(JSON.stringify({ ...demo(), schemaVersion: 2 }));
  expect(loadSnapshot()).toEqual({
    problem: "Snapshot schema version 2 is not supported; this app reads version 1.x.",
    path,
  });
});

test("a schemaVersion major other than 1 names the version, even when fields are missing too", () => {
  const { jobs: _jobs, ...rest } = demo();
  const path = snapshotFile(JSON.stringify({ ...rest, schemaVersion: "2.0.0" }));
  expect(loadSnapshot()).toEqual({
    problem: 'Snapshot schema version "2.0.0" is not supported; this app reads version 1.x.',
    path,
  });
});

test("an unsupported schemaVersion is shown as escaped, capped text", () => {
  const path = snapshotFile(JSON.stringify({ ...demo(), schemaVersion: "2.0\u202eevil" + "x".repeat(200) }));
  const answer = loadSnapshot();
  expect(answer).toEqual({
    problem: String.raw`Snapshot schema version "2.0\u202eevil` + "x".repeat(46) + '…" is not supported; this app reads version 1.x.',
    path,
  });
  expect(JSON.stringify(answer)).not.toContain("\u202e");
});

test("a required field of the wrong type is named with the type the schema expects, with the path", () => {
  const path = snapshotFile(JSON.stringify({ ...demo(), jobs: null }));
  expect(loadSnapshot()).toEqual({ problem: "Snapshot file does not match its schema: jobs is the wrong type (expected array, got null).", path });
});

test("an array where the schema wants an object is the wrong type too", () => {
  const path = snapshotFile(JSON.stringify({ ...demo(), targets: [] }));
  expect(loadSnapshot()).toEqual({ problem: "Snapshot file does not match its schema: targets is the wrong type (expected object, got array).", path });
});

/** The problem text for a snapshot that breaks its schema in the given places. */
const schemaProblem = (issues: string) => `Snapshot file does not match its schema: ${issues}.`;

test("a wrong-typed entry inside an array is named by where it is, with the path", () => {
  const path = snapshotFile(JSON.stringify({ ...demo(), jobs: [null, demo().jobs[0]] }));
  expect(loadSnapshot()).toEqual({ problem: schemaProblem("jobs[0] is the wrong type (expected object, got null)"), path });
});

test("a wrong-typed entry inside a nested object's array is named by its dotted location", () => {
  const path = snapshotFile(JSON.stringify({ ...demo(), closingSoon: { ...demo().closingSoon, items: [42] } }));
  expect(loadSnapshot()).toEqual({
    problem: schemaProblem("closingSoon.items[0] is the wrong type (expected object, got number)"),
    path,
  });
});

test("a missing nested field is named", () => {
  const snapshot = demo();
  delete snapshot.targets.floor;
  const path = snapshotFile(JSON.stringify(snapshot));
  expect(loadSnapshot()).toEqual({ problem: schemaProblem("targets.floor is missing"), path });
});

test("a today that is not a calendar date is named, so the out-of-date notice is never silently off", () => {
  for (const today of ["2026-02-30", "2026-13-45"]) {
    const path = snapshotFile(JSON.stringify({ ...demo(), today }));
    expect(loadSnapshot()).toEqual({ problem: schemaProblem("today is not a calendar date"), path });
  }
});

test("a date inside an array entry that is not a calendar date is named by where it is", () => {
  const snapshot = demo();
  snapshot.applications[0].deadline = "2026-02-30";
  const path = snapshotFile(JSON.stringify(snapshot));
  expect(loadSnapshot()).toEqual({ problem: schemaProblem("applications[0].deadline is not a calendar date"), path });
});

test("a value the schema does not allow is named with what was found and what is allowed", () => {
  const path = snapshotFile(JSON.stringify({ ...demo(), targets: { ...demo().targets, currency: "EUR" } }));
  expect(loadSnapshot()).toEqual({ problem: schemaProblem('targets.currency is not one of the allowed values (expected "USD", got "EUR")'), path });
});

test("more than five problems names the first five and counts the rest", () => {
  const path = snapshotFile(JSON.stringify({ ...demo(), jobs: Array(7).fill(null) }));
  const named = [0, 1, 2, 3, 4].map((i) => `jobs[${i}] is the wrong type (expected object, got null)`);
  expect(loadSnapshot()).toEqual({ problem: schemaProblem(`${named.join("; ")}; and 2 more`), path });
});

test("unknown fields, at the top level or inside a job, still load", () => {
  const snapshot = demo();
  snapshot.addedLater = { anything: true };
  snapshot.jobs[0].addedLater = 1;
  snapshotFile(JSON.stringify(snapshot));
  expect("source" in loadSnapshot()).toBe(true);
});

test("a job's workArrangement is checked against its list when the snapshot loads", () => {
  const snapshot = demo();
  snapshot.jobs[0].workArrangement = "hybrid";
  snapshot.jobs[0].officeDays = 2;
  snapshotFile(JSON.stringify(snapshot));
  expect("source" in loadSnapshot()).toBe(true);

  snapshot.jobs[0].workArrangement = "office";
  const path = snapshotFile(JSON.stringify(snapshot));
  expect(loadSnapshot()).toEqual({
    problem: schemaProblem('jobs[0].workArrangement is not one of the allowed values (expected "remote" or "hybrid" or "onsite" or "unstated", got "office")'),
    path,
  });
});
