import { expect, test } from "bun:test";
import type { Job, Pay } from "../shared/snapshot";
import {
  clearMatchFilters,
  filterAndSortJobs,
  filtersActive,
  type MatchFilters,
  matchFiltersFrom,
  NO_FILTERS,
  noMatchesText,
  payTop,
  TOP_MATCH_COUNT,
} from "./filterAndSortJobs";
import { fixture } from "./testHelpers";

const demo = fixture("demo-snapshot.json");
const titles = (filters: Partial<MatchFilters>, jobs: readonly Job[] = demo.jobs) =>
  filterAndSortJobs(jobs, { ...NO_FILTERS, ...filters }).map(({ job }) => job.title);

function job(id: string, over: Partial<Job> = {}): Job {
  return {
    id, title: `Title ${id}`, company: `Company ${id}`, location: null, url: null, score: null, verdict: null,
    postedDate: null, deadline: null, rankDate: null, portal: null, strengths: [], gaps: [], pay: null,
    locationVerdict: null, locationFlag: null, languageFlag: null, tracked: null, ...over,
  };
}
const pay = (min: number, max: number, single = false): Pay =>
  ({ min, max, single, totalComp: false, basis: null, verdict: "target", minBelowFloor: false });

const BY_FIT = ["AI Enablement Lead", "Deployment Strategist", "AI Operations Program Manager",
  "Product Marketing Manager, AI", "Senior UX Researcher, AI Products", "Consumer Insights Manager"];

test("with no search, toggle or sort, every job shows in fit order", () => {
  expect(titles({})).toEqual(BY_FIT);
  expect(titles({}, [...demo.jobs].reverse())).toEqual(BY_FIT);
});

test("search matches the title, company or location, ignoring case and outer spaces", () => {
  expect(titles({ query: "  STRATEGIST " })).toEqual(["Deployment Strategist"]);
  expect(titles({ query: "northwind" })).toEqual(["AI Enablement Lead"]);
  expect(titles({ query: "SEATTLE" })).toEqual(["Deployment Strategist", "Product Marketing Manager, AI", "Consumer Insights Manager"]);
  expect(titles({ query: "ai" }).length).toBeGreaterThan(1);
  expect(titles({ query: "   " })).toEqual(BY_FIT);
  expect(titles({ query: "no such text anywhere" })).toEqual([]);
});

test("a job with no location still matches on title or company, and searching it does not throw", () => {
  const jobs = [job("a", { title: "Data Lead", company: "Harbor", location: null }), job("b", { location: "Remote" })];
  expect(titles({ query: "data" }, jobs)).toEqual(["Data Lead"]);
  expect(titles({ query: "harbor" }, jobs)).toEqual(["Data Lead"]);
  expect(titles({ query: "remote" }, jobs)).toEqual(["Title b"]);
  // Search guards each field's type itself, so a job with odd field types does not throw.
  const odd = job("c", { title: null as unknown as string, company: 7 as unknown as string });
  expect(() => titles({ query: "x" }, [odd])).not.toThrow();
  expect(titles({ query: "x" }, [odd])).toEqual([]);
});

test("Location OK only hides flagged locations and keeps passed and unchecked ones", () => {
  expect(titles({ locationOkOnly: true })).toEqual(BY_FIT.filter((t) => t !== "Deployment Strategist" && t !== "AI Operations Program Manager"));
  const jobs = [job("pass", { locationVerdict: "PASS" }), job("flag", { locationVerdict: "FLAG" }), job("none")];
  expect(titles({ locationOkOnly: true }, jobs)).toEqual(["Title pass", "Title none"]);
});

test("search and the toggle narrow together", () => {
  expect(titles({ query: "ai", locationOkOnly: true })).not.toContain("AI Operations Program Manager");
  expect(titles({ query: "strategist", locationOkOnly: true })).toEqual([]);
});

test("pay sorts by the top of the posted pay, highest first, with no pay listed last", () => {
  expect(titles({ sort: "pay" })).toEqual(["AI Operations Program Manager", "AI Enablement Lead", "Deployment Strategist",
    "Product Marketing Manager, AI", "Consumer Insights Manager", "Senior UX Researcher, AI Products"]);
  const jobs = [job("none", { score: 90 }), job("single", { score: 80, pay: pay(200, 200, true) }), job("range", { score: 70, pay: pay(150, 210) })];
  expect(titles({ sort: "pay" }, jobs)).toEqual(["Title range", "Title single", "Title none"]);
});

test("newest sorts by posted date, newest first, with no date last", () => {
  expect(titles({ sort: "newest" })).toEqual(["Senior UX Researcher, AI Products", "AI Operations Program Manager",
    "Product Marketing Manager, AI", "AI Enablement Lead", "Deployment Strategist", "Consumer Insights Manager"]);
  const jobs = [job("none", { score: 90 }), job("bad", { score: 85, postedDate: "soon" }),
    job("old", { score: 80, postedDate: "2026-01-02" }), job("new", { score: 70, postedDate: "2026-11-30" })];
  expect(titles({ sort: "newest" }, jobs)).toEqual(["Title new", "Title old", "Title none", "Title bad"]);
});

test("in every sort, ties keep fit order", () => {
  const jobs = [job("c", { score: 60, pay: pay(100, 200), postedDate: "2026-11-01" }),
    job("a", { score: 90, pay: pay(150, 200), postedDate: "2026-11-01" }),
    job("b", { score: 75, pay: pay(120, 200), postedDate: "2026-11-01" })];
  for (const sort of ["fit", "pay", "newest"] as const) expect(titles({ sort }, jobs)).toEqual(["Title a", "Title b", "Title c"]);
  const unpaid = [job("y", { score: 50 }), job("x", { score: 80 })];
  expect(titles({ sort: "pay" }, unpaid)).toEqual(["Title x", "Title y"]);
});

test("each job keeps its fit rank whatever the search, toggle or sort", () => {
  const rankOf = (filters: Partial<MatchFilters>) =>
    Object.fromEntries(filterAndSortJobs(demo.jobs, { ...NO_FILTERS, ...filters }).map(({ job, rank }) => [job.title, rank]));
  const byFit = rankOf({});
  expect(byFit["AI Operations Program Manager"]).toBe(3);
  for (const filters of [{ sort: "pay" as const }, { sort: "newest" as const }, { query: "ai" }, { locationOkOnly: true }]) {
    for (const [title, rank] of Object.entries(rankOf(filters))) expect({ title, rank }).toEqual({ title, rank: byFit[title]! });
  }
});

const topIds = (jobs: readonly Job[], filters: Partial<MatchFilters> = {}) =>
  filterAndSortJobs(jobs, { ...NO_FILTERS, ...filters }).filter(({ top }) => top).map(({ job }) => job.id);

test("the five highest-scored jobs not tracked as an application are Top matches, and only they", () => {
  expect(TOP_MATCH_COUNT).toBe(5);
  const seven = [40, 90, 60, 80, 50, 70, 30].map((score, i) => job(`u${i}`, { score }));
  expect(topIds(seven)).toEqual(["u1", "u3", "u5", "u2", "u4"]);
  const tracked = [...seven, job("t1", { score: 99, tracked: "role" }), job("t2", { score: 95, tracked: "company" })];
  expect(topIds(tracked)).toEqual(["u1", "u3", "u5", "u2", "u4"]);
  const trackedAmong = seven.map((j) => (j.id === "u1" ? { ...j, tracked: "role" as const } : j));
  expect(topIds(trackedAmong)).toEqual(["u3", "u5", "u2", "u4", "u0"]);
});

test("fewer scored, untracked jobs give fewer Top matches, and an unscored job is never one", () => {
  expect(topIds([job("a", { score: 70 }), job("b", { score: 60 }), job("c", { score: 50 }), job("n1"), job("n2"), job("n3")]))
    .toEqual(["a", "b", "c"]);
  expect(topIds([job("n")])).toEqual([]);
});

test("on equal scores the earlier job in the snapshot is the Top match, as it is the higher rank", () => {
  const jobs = [90, 80, 80, 80, 80, 80].map((score, i) => job(`e${i}`, { score }));
  expect(topIds(jobs)).toEqual(["e0", "e1", "e2", "e3", "e4"]);
});

test("a search, the toggle or a sort never moves the Top match tag", () => {
  const jobs = [90, 85, 80, 75, 70, 65, 60].map((score, i) =>
    job(`s${i}`, { score, pay: pay(100 + i * 10, 200 + i * 10), locationVerdict: i % 2 ? "FLAG" : "PASS" }));
  const all = new Set(topIds(jobs));
  expect(all.size).toBe(5);
  for (const filters of [{ sort: "pay" as const }, { sort: "newest" as const }, { query: "s6" }, { query: "Title s1" }, { locationOkOnly: true }]) {
    for (const { job: j, top } of filterAndSortJobs(jobs, { ...NO_FILTERS, ...filters })) expect({ id: j.id, top }).toEqual({ id: j.id, top: all.has(j.id) });
  }
});

test("payTop is the range's top or the single figure, and null with no pay", () => {
  expect(payTop(pay(150, 210))).toBe(210);
  expect(payTop(pay(200, 200, true))).toBe(200);
  expect(payTop(null)).toBeNull();
});

test("the no-matches text names the search and the toggle", () => {
  expect(noMatchesText({ ...NO_FILTERS, query: "  zebra " })).toBe("No matches for “zebra”.");
  expect(noMatchesText({ ...NO_FILTERS, locationOkOnly: true })).toBe("No matches with Location OK only.");
  expect(noMatchesText({ ...NO_FILTERS, query: "zebra", locationOkOnly: true })).toBe("No matches for “zebra” with Location OK only.");
  expect(noMatchesText(NO_FILTERS)).toBe("No matches in this snapshot.");
});

test("the filters are active when the search has text or the toggle is on", () => {
  expect(filtersActive(NO_FILTERS)).toBe(false);
  expect(filtersActive({ ...NO_FILTERS, query: "   " })).toBe(false);
  expect(filtersActive({ ...NO_FILTERS, query: "zebra" })).toBe(true);
  expect(filtersActive({ ...NO_FILTERS, locationOkOnly: true })).toBe(true);
});

test("clearing the filters turns off the search and the toggle and keeps the sort", () => {
  expect(clearMatchFilters({ query: "x", locationOkOnly: true, sort: "pay" })).toEqual({ query: "", locationOkOnly: false, sort: "pay" });
});

test("a stored value that is not an object gives the default match filters", () => {
  for (const value of [undefined, null, "fit", 3, ["pay"]]) expect(matchFiltersFrom(value)).toEqual(NO_FILTERS);
});

test("stored match filters keep each valid field and put back the default for each one that is not", () => {
  const kept: MatchFilters = { query: "seattle", locationOkOnly: true, sort: "newest" };
  expect(matchFiltersFrom(kept)).toEqual(kept);
  expect(matchFiltersFrom({ ...kept, sort: "salary" })).toEqual({ ...kept, sort: "fit" });
  expect(matchFiltersFrom({ ...kept, sort: 1 })).toEqual({ ...kept, sort: "fit" });
  expect(matchFiltersFrom({ ...kept, query: 42 })).toEqual({ ...kept, query: "" });
  expect(matchFiltersFrom({ ...kept, locationOkOnly: "true" })).toEqual({ ...kept, locationOkOnly: false });
});
