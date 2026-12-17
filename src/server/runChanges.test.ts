import { expect, test } from "bun:test";
import type { Snapshot } from "../shared/snapshot";
import { fixture } from "../web/testHelpers";
import { baselineOf, changesBetween, readBaseline } from "./runChanges";

// The demo's six jobs, all scored on 2026-11-16, 84 down to 61; one ruled out, and two waiting to be scored.
const demo = fixture("demo-snapshot.json");
const ids = demo.jobs.map(({ id }) => id);
const edit = (change: (s: Snapshot) => void): Snapshot => {
  const copy = structuredClone(demo);
  change(copy);
  return copy;
};

test("a snapshot with no change scores nothing, and says whether anything was waiting", () => {
  expect(changesBetween("scored", baselineOf(demo), demo)).toEqual({ kind: "scored", jobs: [], ruledOut: 0, nothingWaiting: false });
  const none = edit((s) => Object.assign(s.ranking, { new: 0, unreachable: 0 }));
  expect(changesBetween("scored", baselineOf(none), demo)).toMatchObject({ jobs: [], nothingWaiting: true });
});

test("scored: new jobs, a rescored job and a job scored again on a new date count, best first; an unchanged job, or one gone since, doesn't", () => {
  const before = edit((s) => {
    s.jobs = s.jobs.filter(({ id }) => id !== ids[1] && id !== ids[4]); // two new since
    s.jobs.find(({ id }) => id === ids[2])!.score = 50; // rescored
    s.jobs.find(({ id }) => id === ids[5])!.rankDate = "2026-11-01"; // scored again, same score
    s.jobs.push({ ...s.jobs[0]!, id: "jgone" }); // gone since
  });
  const after = edit((s) => {
    // A job not scored yet never counts.
    s.jobs.push({ ...s.jobs[0]!, id: "junscored", score: null });
  });
  expect(changesBetween("scored", baselineOf(before), after)).toEqual({ kind: "scored", jobs: [1, 2, 4, 5].map((i) => ids[i]!), ruledOut: 0, nothingWaiting: false });
  // A score that was null before is a new score.
  const unscored = edit((s) => (s.jobs[0]!.score = null));
  expect(changesBetween("scored", baselineOf(unscored), demo)).toMatchObject({ jobs: [ids[0]] });
});

test("scored jobs with the same score keep the snapshot's order", () => {
  const after = edit((s) => s.jobs.forEach((job) => (job.score = 70)));
  expect(changesBetween("scored", baselineOf(demo), after)).toMatchObject({ jobs: ids });
});

test("ruled out is how many more the snapshot rules out than before, never below 0", () => {
  const more = edit((s) => (s.ranking.vetoed = 3));
  expect(changesBetween("scored", baselineOf(demo), more)).toMatchObject({ ruledOut: 2 });
  expect(changesBetween("scored", baselineOf(more), demo)).toMatchObject({ ruledOut: 0 });
});

test("found is how many more jobs wait to be scored than before, never below 0", () => {
  const more = edit((s) => Object.assign(s.ranking, { new: 27, unreachable: 1 }));
  expect(changesBetween("found", baselineOf(demo), more)).toEqual({ kind: "found", count: 26 });
  expect(changesBetween("found", baselineOf(demo), demo)).toEqual({ kind: "found", count: 0 });
  expect(changesBetween("found", baselineOf(more), demo)).toEqual({ kind: "found", count: 0 });
});

test("a saved baseline reads back as saved; one in another shape, or not JSON, is none", () => {
  const baseline = baselineOf(demo);
  expect(readBaseline(JSON.stringify(baseline))).toEqual(baseline);
  for (const wrong of [null, "not json", "[]", '{"jobs":[],"waiting":0,"vetoed":0}', '{"jobs":{},"waiting":"2","vetoed":0}', '{"jobs":{"j1":{"score":"84","rankDate":null}},"waiting":0,"vetoed":0}', '{"jobs":{"j1":null},"waiting":0,"vetoed":0}']) {
    expect({ wrong, read: readBaseline(wrong) }).toEqual({ wrong, read: null });
  }
});
