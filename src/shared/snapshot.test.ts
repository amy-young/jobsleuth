import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isMatch, type Snapshot, uncheckedPostings, waitingToScore, waitsToScore } from "./snapshot";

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

test("a scored match passed the rules and has a score; a job that passed but has none waits to be scored", () => {
  expect([isMatch({ score: 70 }), waitsToScore({ score: 70 })]).toEqual([true, false]);
  expect([isMatch({ score: null }), waitsToScore({ score: null })]).toEqual([false, true]);
  expect([isMatch({ score: 70, ruledOut: "location" }), waitsToScore({ score: 70, ruledOut: "location" })]).toEqual([false, false]);
  expect([isMatch({ score: null, ruledOut: "language" }), waitsToScore({ score: null, ruledOut: "language" })]).toEqual([false, false]);
  // A skipped or expired folder job is never a match and never waits to be scored, scored once or not.
  for (const folderStatus of ["skipped", "expired"] as const) {
    for (const score of [null, 81]) expect([isMatch({ score, folderStatus }), waitsToScore({ score, folderStatus })]).toEqual([false, false]);
  }
});

test("every job in every fixture snapshot but the added-jobs and add-ruled-out ones is a scored match", () => {
  const names = readdirSync(join(import.meta.dir, "../../fixtures")).filter((name) => name.endsWith("-snapshot.json"));
  expect(names.length).toBeGreaterThan(5);
  for (const name of names.filter((name) => name !== "added-jobs-snapshot.json" && name !== "add-ruled-out-snapshot.json")) expect(fixture(name).jobs.every(isMatch)).toBe(true);
  expect(fixture("add-ruled-out-snapshot.json").jobs.filter((job) => !isMatch(job)).map(({ id }) => id)).toEqual(["jadd5e1f0c0a1"]);
  expect(fixture("added-jobs-snapshot.json").jobs.filter((job) => !isMatch(job)).map(({ id }) => id)).toEqual(["j7c2e91b04d3a", "j5f0a8d3e6b17", "j9d41c6a2f08e", "j3e8b5c1d7f26", "j6a0f2e9b4c81"]);
});
