import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { snapshotIssues } from "./snapshotSchema";

const fixture = (name: string) => JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures", name), "utf8"));

test("the demo and hostile fixtures fit the schema's shape", () => {
  expect(snapshotIssues(fixture("demo-snapshot.json"))).toEqual([]);
  expect(snapshotIssues(fixture("hostile-snapshot.json"))).toEqual([]);
});

test("null is accepted where the schema's type allows it", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.candidate.name = null;
  snapshot.jobs[0].pay = null;
  expect(snapshotIssues(snapshot)).toEqual([]);
});

test("an integer field holding a decimal is the wrong type", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.targets.floor = 1.5;
  expect(snapshotIssues(snapshot)).toEqual(["targets.floor is the wrong type (expected integer, got number)"]);
});

test("a value under a schema for extra keys is checked against it", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.stats.buckets.Active = -1;
  snapshot.stats.byChannel.Referral = "many";
  expect(snapshotIssues(snapshot)).toEqual([
    "stats.buckets.Active is below the minimum of 0",
    "stats.byChannel.Referral is the wrong type (expected integer, got string)",
  ]);
});

test("a whole snapshot of the wrong type is named as such", () => {
  expect(snapshotIssues([])).toEqual(["the snapshot is the wrong type (expected object, got array)"]);
});
