import { expect, test } from "bun:test";
import type { Job, Snapshot } from "../shared/snapshot";
import { filterAndSortJobs, NO_FILTERS } from "./filterAndSortJobs";
import { barsNote, cardsNote, overviewFrom, viewAllText } from "./overviewText";
import { fixture } from "./testHelpers";

const demo = fixture("demo-snapshot.json");
const withJobs = (jobs: Job[]): Snapshot => ({ ...demo, jobs });
const job = (id: string, score: number | null, company = `Company ${id}`): Job => ({ ...demo.jobs[0]!, id, score, company, title: `Title ${id}` });
const barScores = (s: Snapshot) => overviewFrom(s).bars.map(({ job }) => job.score);

test("the demo's tiles, bars and cards", () => {
  const o = overviewFrom(demo);
  expect(o.tiles).toEqual([
    { tone: "violet", label: "Ranked matches", value: "6", caption: "Passed search criteria" },
    { tone: "mint", label: "Top fit score", value: "84", caption: "Northwind Analytics" },
    { tone: "amber", label: "Drafted applications", value: "2", caption: "Awaiting submission" },
    { tone: "blue", label: "Researched companies", value: "2", caption: "Benefits on file" },
  ]);
  expect(barScores(demo)).toEqual([84, 78, 74]);
  expect(o.matches).toBe(6);
  expect(viewAllText(o.matches)).toBe("View all 6");
  expect(cardsNote(o)).toBeNull();
  expect(barsNote(o)).toBeNull();
});

test("the cards are the match list's first three, with its ranks", () => {
  const reversed = withJobs([...demo.jobs].reverse());
  expect(overviewFrom(reversed).cards).toEqual(filterAndSortJobs(reversed.jobs, NO_FILTERS).slice(0, 3));
  expect(overviewFrom(reversed).cards.map((c) => c.rank)).toEqual([1, 2, 3]);
});

test("bars run highest first, equal scores keep snapshot order, and unscored matches are left out", () => {
  const ties = withJobs([job("a", 60), job("b", 90), job("c", 75), job("d", 90)]);
  expect(overviewFrom(ties).bars.map(({ job }) => job.id)).toEqual(["b", "d", "c"]);
  const someUnscored = withJobs([job("a", null), job("b", 70), job("c", null), job("d", 50)]);
  expect(overviewFrom(someUnscored).bars.map(({ job }) => job.id)).toEqual(["b", "d"]);
  expect(overviewFrom(someUnscored).cards.map(({ job }) => job.id)).toEqual(["b", "d", "a"]);
  expect(barsNote(overviewFrom(someUnscored))).toBe("Only 2 scored matches in this snapshot.");
});

test("with no scored match, the top fit score says Not scored and the bars say so", () => {
  const o = overviewFrom(withJobs([job("a", null), job("b", null)]));
  expect(o.tiles[1]).toEqual({ tone: "mint", label: "Top fit score", value: "–", caption: "Not scored" });
  expect(o.bars).toEqual([]);
  expect(barsNote(o)).toBe("No scored matches in this snapshot.");
});

test("fewer than three matches, or none, are said in words", () => {
  const none = overviewFrom(withJobs([]));
  expect(cardsNote(none)).toBe("No matches in this snapshot.");
  expect(barsNote(none)).toBe("No scored matches in this snapshot.");
  expect(none.tiles[0]!.value).toBe("0");
  const one = overviewFrom(withJobs([job("a", 70)]));
  expect(cardsNote(one)).toBe("Only 1 match in this snapshot.");
  expect(barsNote(one)).toBe("Only 1 scored match in this snapshot.");
  expect(cardsNote(overviewFrom(withJobs([job("a", 70), job("b", 60)])))).toBe("Only 2 matches in this snapshot.");
});

test("a snapshot with no Drafted count shows 0 drafted", () => {
  const { Drafted: _, ...rest } = demo.stats.buckets;
  expect(overviewFrom({ ...demo, stats: { ...demo.stats, buckets: rest } }).tiles[2]!.value).toBe("0");
});
