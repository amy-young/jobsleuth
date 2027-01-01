import { expect, test } from "bun:test";
import type { Job, Snapshot } from "../shared/snapshot";
import { barsNote, cardsNote, overviewFrom } from "./overviewText";
import { fixture, verdictFor } from "./testHelpers";
import { TOP_MATCH_RULE } from "./topMatch";

const demo = fixture("demo-snapshot.json");
// None of these test jobs is an application: they keep the demo's posting addresses, so the demo's applications go.
const withJobs = (jobs: Job[]): Snapshot => ({ ...demo, jobs, applications: [] });
// A job built on the demo's first (location passed, pay at target), untracked, with the verdict its score gets, so it is
// a Top match when that is a Good or Strong match.
const job = (id: string, score: number | null, over: Partial<Job> = {}): Job =>
  ({ ...demo.jobs[0]!, id, score, verdict: verdictFor(score), company: `Company ${id}`, title: `Title ${id}`, tracked: null, ...over });

test("three Top matches and three scored matches need no note", () => {
  const o = overviewFrom(withJobs([job("a", 80), job("b", 70), job("c", 60)]));
  expect(cardsNote(o)).toBeNull();
  expect(barsNote(o)).toBeNull();
});

test("the cards are the Top matches in their order; the tile and the bars are the highest fit scores, apart from them", () => {
  const o = overviewFrom(withJobs([
    job("flagged", 95, { locationVerdict: "FLAG" }),
    job("floor", 82, { pay: { ...demo.jobs[0]!.pay!, verdict: "floor" } }),
    job("target", 80),
    job("low", 50),
    job("applied", 90, { tracked: "role" }),
  ]));
  expect(o.cards.map(({ job, rank }) => [job.id, rank])).toEqual([["target", 4], ["floor", 3]]);
  expect(o.bars.map(({ job }) => job.id)).toEqual(["flagged", "applied", "floor"]);
  expect(o.tiles[1]).toMatchObject({ value: "95", caption: "Company flagged" });
  // The demo's highest fit, Northwind Analytics, is an application, so it stays on the tile but not in the cards.
  expect(overviewFrom(demo).tiles[1]).toMatchObject({ value: "84", caption: "Northwind Analytics" });
  expect(overviewFrom(demo).cards.map(({ job }) => job.company)).toEqual(["Orchard Labs"]);
});

test("bars run highest first, equal scores keep snapshot order, and unscored matches are left out", () => {
  const ties = withJobs([job("a", 60), job("b", 90), job("c", 75), job("d", 90)]);
  expect(overviewFrom(ties).bars.map(({ job }) => job.id)).toEqual(["b", "d", "c"]);
  const someUnscored = withJobs([job("a", null), job("b", 70), job("c", null), job("d", 50)]);
  expect(overviewFrom(someUnscored).bars.map(({ job }) => job.id)).toEqual(["b", "d"]);
  expect(overviewFrom(someUnscored).cards.map(({ job }) => job.id)).toEqual(["b"]);
  expect(barsNote(overviewFrom(someUnscored))).toBe("Only 2 scored matches in this snapshot.");
});

test("with no scored match, the top fit score says Not scored and the bars say so", () => {
  const o = overviewFrom(withJobs([job("a", null), job("b", null)]));
  expect(o.tiles[1]).toEqual({ tone: "mint", label: "Top fit score", value: "–", caption: "Not scored" });
  expect(o.bars).toEqual([]);
  expect(barsNote(o)).toBe("No scored matches in this snapshot.");
});

test("fewer than three Top matches, or none, are said in words", () => {
  const none = overviewFrom(withJobs([]));
  expect(cardsNote(none)).toBe(`No Top matches. ${TOP_MATCH_RULE}`);
  expect(cardsNote(overviewFrom(withJobs([job("a", 59)])))).toBe(`No Top matches. ${TOP_MATCH_RULE}`);
  expect(barsNote(none)).toBe("No scored matches in this snapshot.");
  expect(none.tiles[0]!.value).toBe("0");
  const one = overviewFrom(withJobs([job("a", 70)]));
  expect(cardsNote(one)).toBe("Only 1 job is a Top match in this snapshot.");
  expect(barsNote(one)).toBe("Only 1 scored match in this snapshot.");
  expect(cardsNote(overviewFrom(withJobs([job("a", 70), job("b", 60)])))).toBe("Only 2 jobs are Top matches in this snapshot.");
});

test("a snapshot with no Drafted count shows 0 drafted", () => {
  const { Drafted: _, ...rest } = demo.stats.buckets;
  expect(overviewFrom({ ...demo, stats: { ...demo.stats, buckets: rest } }).tiles[2]!.value).toBe("0");
});

test("the Scored matches tile and the bars count scored matches only, so an added job a rule ruled out or an expired folder job is never the top score; View all counts every job listed", () => {
  const added = fixture("added-jobs-snapshot.json");
  const ruledOut = added.jobs.find(({ ruledOut }) => ruledOut === "location")!;
  const expired = added.jobs.find(({ folderStatus }) => folderStatus === "expired")!;
  const o = overviewFrom({ ...added, jobs: added.jobs.map((job) => (job === ruledOut || job === expired ? { ...job, score: 99 } : job)) });
  expect(o.tiles[0]).toMatchObject({ label: "Scored matches", value: "6" });
  expect(o.matches).toBe(11);
  expect(o.tiles[1]).toMatchObject({ value: "84", caption: "Northwind Analytics" });
  expect(o.bars.map(({ job }) => job.id)).not.toContain(ruledOut.id);
  expect(o.bars.map(({ job }) => job.id)).not.toContain(expired.id);
  expect(overviewFrom(demo).matches).toBe(demo.jobs.length);
  expect(overviewFrom(demo).tiles[0]!.value).toBe(String(demo.jobs.length));
});
