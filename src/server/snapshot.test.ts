import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadSnapshot } from "./snapshot";

const fixture = (name: string) => join(import.meta.dir, "../../fixtures", name);

test("with no path, reads the demo snapshot and says so", () => {
  const demo = JSON.parse(readFileSync(fixture("demo-snapshot.json"), "utf8"));
  expect(loadSnapshot()).toEqual({ source: "demo", snapshot: demo });
});

test("with a path, reads that file as the person's own snapshot", () => {
  const loaded = loadSnapshot(fixture("hostile-snapshot.json"));
  expect(loaded.source).toBe("own");
  expect(loaded.snapshot.jobs[0]?.title).toBe("<img src=x onerror=alert(1)>");
});
