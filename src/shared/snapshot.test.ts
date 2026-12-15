import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Snapshot, uncheckedPostings } from "./snapshot";

const fixture = (name: string) => JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures", name), "utf8")) as Snapshot;

test("only jobs whose posting check didn't run still need one; no value (an older snapshot), clean and flagged don't count", () => {
  const checked = fixture("posting-check-snapshot.json");
  // The fixture holds clean, flagged, two not_run and jobs with no value.
  expect(uncheckedPostings(checked.jobs)).toBe(2);
  expect(uncheckedPostings(fixture("demo-snapshot.json").jobs)).toBe(0);
  const done = checked.jobs.map((job, i) => ({ ...job, postingCheck: i % 2 ? ("clean" as const) : ("flagged" as const) }));
  expect(uncheckedPostings(done)).toBe(0);
  expect(uncheckedPostings([])).toBe(0);
});
