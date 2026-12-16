import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Snapshot, uncheckedPostings, waitingToScore } from "./snapshot";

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

test("the jobs waiting to be scored are those found but not yet scored and the postings to try again", () => {
  const ranking = fixture("demo-snapshot.json").ranking;
  const waiting = (count: { new: number; unreachable: number }) => waitingToScore({ ranking: { ...ranking, ...count } });
  expect(waiting({ new: 0, unreachable: 0 })).toBe(0);
  expect(waiting({ new: 3, unreachable: 0 })).toBe(3);
  expect(waiting({ new: 1, unreachable: 1 })).toBe(2);
  expect(waiting({ new: 0, unreachable: 2 })).toBe(2);
  expect(waiting({ new: 9, unreachable: 3 })).toBe(12);
});
