import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadSnapshot } from "./snapshot";

const fixture = (name: string) => join(import.meta.dir, "../../fixtures", name);

// These tests set SNAPSHOT_PATH themselves; put back whatever the shell had.
const saved = process.env.SNAPSHOT_PATH;
beforeEach(() => delete process.env.SNAPSHOT_PATH);
afterEach(() => {
  if (saved === undefined) delete process.env.SNAPSHOT_PATH;
  else process.env.SNAPSHOT_PATH = saved;
});

test("with SNAPSHOT_PATH unset, reads the demo snapshot and says so", () => {
  const demo = JSON.parse(readFileSync(fixture("demo-snapshot.json"), "utf8"));
  expect(loadSnapshot()).toEqual({ source: "demo", snapshot: demo });
});

test("with SNAPSHOT_PATH set, reads that file as the person's own snapshot", () => {
  process.env.SNAPSHOT_PATH = fixture("hostile-snapshot.json");
  const loaded = loadSnapshot();
  expect(loaded.source).toBe("own");
  expect(loaded.snapshot.jobs[0]?.title).toBe("<img src=x onerror=alert(1)>");
});
