import { expect, test } from "bun:test";
import type { Job, Pay } from "../shared/snapshot";
import {
  clearMatchFilters,
  filterAndSortJobs,
  filtersActive,
  hasArrangements,
  isNewToday,
  type MatchFilters,
  matchFiltersFrom,
  NO_FILTERS,
  noMatchesText,
  payTop,
  showCounts,
  WORK_STYLES,
  WORK_STYLE_NOTE,
  workStyleCounts,
  workStyleNote,
} from "./filterAndSortJobs";
import { TOP_MATCH_RULE, topMatches } from "./topMatch";
import { fixture, verdictFor } from "./testHelpers";

const demo = fixture("demo-snapshot.json");
const arranged = fixture("work-arrangement-snapshot.json");
const titles = (filters: Partial<MatchFilters>, jobs: readonly Job[] = demo.jobs, today = demo.today) =>
  filterAndSortJobs({ jobs, today, applications: demo.applications }, { ...NO_FILTERS, ...filters }).map(({ job }) => job.title);

/** A test job; its fit verdict follows its score, as AI Job Search sets it, unless given. */
function job(id: string, over: Partial<Job> = {}): Job {
  return {
    id, title: `Title ${id}`, company: `Company ${id}`, location: null, url: null, score: null, verdict: verdictFor(over.score ?? null),
    postedDate: null, deadline: null, rankDate: null, portal: null, strengths: [], gaps: [], pay: null,
    locationVerdict: null, locationFlag: null, languageFlag: null, tracked: null, ...over,
  };
}
const pay = (min: number, max: number, single = false): Pay =>
  ({ min, max, single, totalComp: false, basis: null, verdict: "target", minBelowFloor: false });

const BY_FIT = ["AI Enablement Lead", "Deployment Strategist", "AI Operations Program Manager",
  "Product Marketing Manager, AI", "Senior UX Researcher, AI Products", "Consumer Insights Manager"];

test("with no search, work style or sort, every job shows in fit order", () => {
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

test("search ignores hyphens, dashes, slashes, apostrophes and extra spaces, typed or in the job", () => {
  const jobs = [
    job("fd", { title: "Forward-Deployed Engineer" }), job("fds", { title: "Forward Deployed Product Manager" }),
    job("gtm", { title: "Go-to-Market Lead" }), job("ux", { title: "UX/UI Designer" }),
    job("w1", { title: "Womens Health Analyst" }), job("w2", { title: "Women’s Health Analyst" }),
  ];
  const forward = ["Forward-Deployed Engineer", "Forward Deployed Product Manager"];
  for (const query of ["forward-deployed", "forward deployed", "Forward–Deployed", "forward—deployed", "  forward   deployed "]) {
    expect({ query, found: titles({ query }, jobs) }).toEqual({ query, found: forward });
  }
  expect(titles({ query: "go to market" }, jobs)).toEqual(["Go-to-Market Lead"]);
  for (const query of ["ux/ui", "ux ui"]) expect(titles({ query }, jobs)).toEqual(["UX/UI Designer"]);
  for (const query of ["women's", "womens", "women’s"]) {
    expect(titles({ query }, jobs)).toEqual(["Womens Health Analyst", "Women’s Health Analyst"]);
  }
});

test("search still finds the words typed, in order, and part of a word", () => {
  const jobs = [job("a", { title: "AI Product Manager" }), job("b", { title: "Forward Deployed Product Manager" }),
    job("c", { title: "Product Marketing Manager" })];
  expect(titles({ query: "product manager" }, jobs)).toEqual(["AI Product Manager", "Forward Deployed Product Manager"]);
  expect(titles({ query: "manager product" }, jobs)).toEqual([]);
  expect(titles({ query: "prod" }, jobs)).toEqual(["AI Product Manager", "Forward Deployed Product Manager", "Product Marketing Manager"]);
});

test("C++ and C# search for themselves, and a search of only punctuation filters nothing", () => {
  const jobs = [job("a", { title: "C++ Engineer" }), job("b", { title: "C# Developer" }), job("c", { title: "Cloud Lead" })];
  expect(titles({ query: "c++" }, jobs)).toEqual(["C++ Engineer"]);
  expect(titles({ query: "C#" }, jobs)).toEqual(["C# Developer"]);
  for (const query of ["--", "–", "#", "+"]) expect(titles({ query })).toEqual(BY_FIT);
});

test("search finds letters of every language, accents included", () => {
  const jobs = [job("fr", { title: "Ingénieur logiciel" }), job("ru", { title: "Инженер данных" }), job("ja", { title: "データエンジニア" })];
  expect(titles({ query: "ingénieur" }, jobs)).toEqual(["Ingénieur logiciel"]);
  expect(titles({ query: "ingénieur" }, jobs)).toEqual(["Ingénieur logiciel"]);
  expect(titles({ query: "ИНЖЕНЕР" }, jobs)).toEqual(["Инженер данных"]);
  expect(titles({ query: "エンジニア" }, jobs)).toEqual(["データエンジニア"]);
});

test("search looks in each field on its own, never across the end of one and the start of the next", () => {
  const jobs = [job("a", { title: "Lead Data", company: "Analytics Co", location: null })];
  expect(titles({ query: "data analytics" }, jobs)).toEqual([]);
  expect(titles({ query: "lead-data" }, jobs)).toEqual(["Lead Data"]);
  expect(titles({ query: "analytics co" }, jobs)).toEqual(["Lead Data"]);
});

test("Fits my location rules shows only passed locations, hiding flagged and unchecked ones", () => {
  expect(titles({ workStyle: "fits" })).toEqual(BY_FIT.filter((t) => t !== "Deployment Strategist" && t !== "AI Operations Program Manager"));
  const jobs = [job("pass", { locationVerdict: "PASS" }), job("flag", { locationVerdict: "FLAG" }), job("none")];
  expect(titles({ workStyle: "fits" }, jobs)).toEqual(["Title pass"]);
});

test("under Fits my location rules with the Fit sort, remote jobs come first, then the rest, each in fit order, keeping their ranks", () => {
  // The fixture's lowest fit, an in-office job, made remote: it moves up ahead of every job that is not remote.
  const jobs = arranged.jobs.map((j) => (j.title === "Consumer Insights Manager" ? { ...j, workArrangement: "remote" as const } : j));
  const list = (filters: Partial<MatchFilters>) => filterAndSortJobs({ jobs, today: arranged.today, applications: arranged.applications }, { ...NO_FILTERS, ...filters });
  const fits = list({ workStyle: "fits" });
  expect(fits.map(({ job }) => job.title)).toEqual(["AI Enablement Lead", "Consumer Insights Manager",
    "Product Marketing Manager, AI", "Senior UX Researcher, AI Products"]);
  const anyRank = new Map(list({}).map(({ job, rank, top }) => [job.id, { rank, top }]));
  for (const { job, rank, top } of fits) expect({ rank, top }).toEqual(anyRank.get(job.id)!);
  // Any, and Fits under the other sorts, keep the order they had: no remote grouping.
  const titlesOf = (filters: Partial<MatchFilters>) => list(filters).map(({ job }) => job.title);
  expect(titlesOf({}).at(-1)).toBe("Consumer Insights Manager");
  for (const sort of ["pay", "newest"] as const) {
    expect(titlesOf({ workStyle: "fits", sort })).toEqual(titlesOf({ sort }).filter((t) => fits.some(({ job }) => job.title === t)));
  }
});

test("the note under the Work style row: the chosen option's note, then where work style comes from when no job states it", () => {
  const fitsNote = "Jobs that pass your location, office-day and travel rules.";
  expect(workStyleNote({ ...NO_FILTERS, workStyle: "fits" }, true)).toBe(fitsNote);
  expect(workStyleNote(NO_FILTERS, true)).toBeNull();
  expect(workStyleNote({ ...NO_FILTERS, workStyle: "remote" }, true)).toBeNull();
  expect(workStyleNote(NO_FILTERS, false)).toBe(WORK_STYLE_NOTE);
  expect(workStyleNote({ ...NO_FILTERS, workStyle: "fits" }, false)).toBe(`${fitsNote} ${WORK_STYLE_NOTE}`);
  // The empty list's notice carries the sentence instead (noMatchesText).
  expect(workStyleNote({ ...NO_FILTERS, workStyle: "remote" }, false)).toBeNull();
});

test("Remote, Hybrid and In office each show exactly the jobs with that arrangement, and each count matches its list", () => {
  const expected = { remote: ["AI Enablement Lead"], hybrid: ["AI Operations Program Manager", "Product Marketing Manager, AI"],
    onsite: ["Deployment Strategist", "Consumer Insights Manager"] };
  for (const [workStyle, list] of Object.entries(expected) as [keyof typeof expected, string[]][]) {
    expect(titles({ workStyle }, arranged.jobs)).toEqual(list);
  }
  for (const query of ["", "seattle", "zebra", "forward-deployed", "c++", "--"]) {
    const counts = workStyleCounts(arranged.jobs, query);
    for (const { key } of WORK_STYLES) expect({ query, key, count: counts[key] }).toEqual({ query, key, count: titles({ query, workStyle: key }, arranged.jobs).length });
  }
  expect(workStyleCounts(arranged.jobs, "seattle")).toEqual({ any: 3, fits: 2, remote: 0, hybrid: 1, onsite: 2 });
});

test("a snapshot where no job states its arrangement, missing or unstated, shows none under Remote, Hybrid or In office", () => {
  const unstated = demo.jobs.map((j) => ({ ...j, workArrangement: "unstated" as const }));
  for (const jobs of [demo.jobs, unstated]) {
    expect(workStyleCounts(jobs, "")).toEqual({ any: 6, fits: 4, remote: 0, hybrid: 0, onsite: 0 });
    expect(hasArrangements(jobs)).toBe(false);
  }
  expect(hasArrangements(arranged.jobs)).toBe(true);
  expect(hasArrangements([...unstated, job("a", { workArrangement: "onsite" })])).toBe(true);
});

test("search and the work style narrow together", () => {
  expect(titles({ query: "ai", workStyle: "fits" })).not.toContain("AI Operations Program Manager");
  expect(titles({ query: "strategist", workStyle: "fits" })).toEqual([]);
  expect(titles({ query: "seattle", workStyle: "hybrid" }, arranged.jobs)).toEqual(["Product Marketing Manager, AI"]);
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

test("each job keeps its fit rank whatever the search, work style or sort", () => {
  const rankOf = (filters: Partial<MatchFilters>) =>
    Object.fromEntries(filterAndSortJobs(demo, { ...NO_FILTERS, ...filters }).map(({ job, rank }) => [job.title, rank]));
  const byFit = rankOf({});
  expect(byFit["AI Operations Program Manager"]).toBe(3);
  for (const filters of [{ sort: "pay" as const }, { sort: "newest" as const }, { query: "ai" }, { workStyle: "fits" as const }]) {
    for (const [title, rank] of Object.entries(rankOf(filters))) expect({ title, rank }).toEqual({ title, rank: byFit[title]! });
  }
});

const topIds = (jobs: readonly Job[], filters: Partial<MatchFilters> = {}) =>
  filterAndSortJobs({ jobs, today: demo.today, applications: demo.applications }, { ...NO_FILTERS, ...filters }).filter(({ top }) => top).map(({ job }) => job.id);

test("the Top match tag is topMatches over the whole snapshot, whatever the fit rank", () => {
  // u1 is the highest fit but tracked as this role; u3 is tracked at the company only; u2 is flagged; u0 pays at target.
  const jobs = [
    job("u0", { score: 70, locationVerdict: "PASS", pay: pay(100, 120) }),
    job("u1", { score: 95, locationVerdict: "PASS", tracked: "role" }),
    job("u2", { score: 90, locationVerdict: "FLAG" }),
    job("u3", { score: 72, locationVerdict: "PASS", tracked: "company" }),
    job("u4", { score: 50, locationVerdict: "PASS" }),
  ];
  expect(topIds(jobs).sort()).toEqual(topMatches(jobs, demo.applications).map(({ id }) => id).sort());
  expect(topIds(jobs)).toEqual(["u3", "u0"]);
});

test("a search, the work style or a sort never moves the Top match tag", () => {
  const jobs = [90, 85, 80, 75, 70, 65, 60].map((score, i) =>
    job(`s${i}`, { score, pay: pay(100 + i * 10, 200 + i * 10), locationVerdict: i === 5 ? "FLAG" : "PASS" }));
  // Six qualify, so s6 is left without the tag: worked out after a search for it, it would take one.
  const all = new Set(topIds(jobs));
  expect(all.size).toBe(5);
  expect(all.has("s6")).toBe(false);
  for (const filters of [{ sort: "pay" as const }, { sort: "newest" as const }, { query: "s6" }, { query: "Title s1" }, { workStyle: "fits" as const }]) {
    for (const { job: j, top } of filterAndSortJobs({ jobs, today: demo.today, applications: demo.applications }, { ...NO_FILTERS, ...filters })) expect({ id: j.id, top }).toEqual({ id: j.id, top: all.has(j.id) });
  }
});

// Seven jobs ranked by score s0 (highest) to s6; s1, s4 and s6 were ranked today. The even ones pass the location rules,
// but s2 is tracked, so s0, s4 and s6 are the Top matches.
const TODAY = "2026-12-01";
const showJobs = [90, 85, 80, 75, 70, 65, 60].map((score, i) =>
  job(`s${i}`, {
    score,
    rankDate: [1, 4, 6].includes(i) ? TODAY : "2026-11-28",
    tracked: i === 2 ? "role" : null,
    location: i < 4 ? "Seattle" : "Denver",
    locationVerdict: i % 2 ? "FLAG" : "PASS",
  }));
const showIds = (filters: Partial<MatchFilters>) =>
  filterAndSortJobs({ jobs: showJobs, today: TODAY, applications: [] }, { ...NO_FILTERS, ...filters }).map(({ job }) => job.id);

test("a job is new today when it was ranked on the snapshot's own day", () => {
  expect(isNewToday(job("a", { rankDate: TODAY }), TODAY)).toBe(true);
  expect(isNewToday(job("b", { rankDate: "2026-11-28" }), TODAY)).toBe(false);
  expect(isNewToday(job("c"), TODAY)).toBe(false);
});

test("New today and Top matches each narrow the list, together, and with the search and the work style", () => {
  expect(showIds({})).toEqual(["s0", "s1", "s2", "s3", "s4", "s5", "s6"]);
  expect(showIds({ newToday: true })).toEqual(["s1", "s4", "s6"]);
  expect(showIds({ topOnly: true })).toEqual(["s0", "s4", "s6"]);
  expect(showIds({ newToday: true, topOnly: true })).toEqual(["s4", "s6"]);
  expect(showIds({ newToday: true, query: "denver" })).toEqual(["s4", "s6"]);
  expect(showIds({ topOnly: true, workStyle: "fits" })).toEqual(["s0", "s4", "s6"]);
  expect(showIds({ newToday: true, topOnly: true, query: "seattle", workStyle: "fits" })).toEqual([]);
  expect(showIds({ newToday: true, topOnly: true, query: "seattle" })).toEqual([]);
  expect(showIds({ newToday: true, topOnly: true, query: "denver" })).toEqual(["s4", "s6"]);
});

test("under New today and Top matches every card keeps its fit rank and Top match tag", () => {
  const all = new Map(filterAndSortJobs({ jobs: showJobs, today: TODAY, applications: [] }, NO_FILTERS).map((r) => [r.job.id, r]));
  for (const filters of [{ newToday: true }, { topOnly: true }, { newToday: true, topOnly: true, sort: "pay" as const }]) {
    for (const { job: j, rank, top } of filterAndSortJobs({ jobs: showJobs, today: TODAY, applications: [] }, { ...NO_FILTERS, ...filters })) {
      expect({ id: j.id, rank, top }).toEqual({ id: j.id, rank: all.get(j.id)!.rank, top: all.get(j.id)!.top });
    }
  }
});

test("each Show count is the number of cards pressing only that button shows, under the search and the work style", () => {
  for (const query of ["", "seattle", "denver", "zebra", "forward-deployed", "--"]) {
    for (const { key: workStyle } of WORK_STYLES) {
      const counts = showCounts({ jobs: showJobs, today: TODAY, applications: [] }, query, workStyle);
      expect({ query, workStyle, counts }).toEqual({ query, workStyle, counts: {
        all: showIds({ query, workStyle }).length,
        newToday: showIds({ query, workStyle, newToday: true }).length,
        topOnly: showIds({ query, workStyle, topOnly: true }).length,
      } });
    }
  }
  expect(showCounts({ jobs: showJobs, today: TODAY, applications: [] }, "", "any")).toEqual({ all: 7, newToday: 3, topOnly: 3 });
  // The demo was ranked days before its own date, so nothing in it is new today.
  // Of the demo's jobs only Orchard Labs qualifies: the others are tracked, flagged or paid below the floor.
  expect(showCounts(demo, "", "any")).toEqual({ all: 6, newToday: 0, topOnly: 1 });
});

test("with Top matches and the Fit sort the cards come in Top match order, each keeping its fit rank; Pay and Newest sort as ever", () => {
  // f1 pays at target, so 72 + 5 puts it ahead of 75; the 5 points never reach the score or the rank.
  const jobs = [
    job("f0", { score: 75, locationVerdict: "PASS", pay: { ...pay(100, 110), verdict: "floor" }, postedDate: "2026-11-01" }),
    job("f1", { score: 72, locationVerdict: "PASS", pay: pay(120, 130), postedDate: "2026-11-20" }),
    job("f2", { score: 65, locationVerdict: "PASS", postedDate: "2026-11-10" }),
  ];
  const shown = (filters: Partial<MatchFilters>) =>
    filterAndSortJobs({ jobs, today: TODAY, applications: [] }, { ...NO_FILTERS, ...filters }).map(({ job, rank }) => [job.id, rank, job.score]);
  expect(shown({})).toEqual([["f0", 1, 75], ["f1", 2, 72], ["f2", 3, 65]]);
  expect(shown({ topOnly: true })).toEqual([["f1", 2, 72], ["f0", 1, 75], ["f2", 3, 65]]);
  expect(shown({ topOnly: true, workStyle: "fits" })).toEqual(shown({ topOnly: true }));
  expect(shown({ topOnly: true, sort: "pay" })).toEqual([["f1", 2, 72], ["f0", 1, 75], ["f2", 3, 65]]);
  expect(shown({ topOnly: true, sort: "newest" })).toEqual([["f1", 2, 72], ["f2", 3, 65], ["f0", 1, 75]]);
});

test("payTop is the range's top or the single figure, and null with no pay", () => {
  expect(payTop(pay(150, 210))).toBe(210);
  expect(payTop(pay(200, 200, true))).toBe(200);
  expect(payTop(null)).toBeNull();
});

test("the no-matches text names the search and the work style in words", () => {
  expect(noMatchesText({ ...NO_FILTERS, query: "  zebra " })).toBe("No matches for “zebra”.");
  expect(noMatchesText({ ...NO_FILTERS, workStyle: "remote" })).toBe("No matches that are remote.");
  expect(noMatchesText({ ...NO_FILTERS, workStyle: "hybrid" })).toBe("No matches that are hybrid.");
  expect(noMatchesText({ ...NO_FILTERS, workStyle: "onsite" })).toBe("No matches that are in office.");
  expect(noMatchesText({ ...NO_FILTERS, query: "zebra", workStyle: "fits" })).toBe("No matches for “zebra” that fit your location rules.");
  expect(noMatchesText(NO_FILTERS)).toBe("No matches in this snapshot.");
});

test("the no-matches text names the Show buttons that are on", () => {
  expect(noMatchesText({ ...NO_FILTERS, newToday: true })).toBe("No matches new today.");
  expect(noMatchesText({ ...NO_FILTERS, topOnly: true })).toBe(`No Top matches. ${TOP_MATCH_RULE}`);
  expect(noMatchesText({ ...NO_FILTERS, newToday: true, topOnly: true })).toBe(`No Top matches new today. ${TOP_MATCH_RULE}`);
  expect(noMatchesText({ query: "zebra", workStyle: "remote", newToday: true, topOnly: true, sort: "fit" }))
    .toBe(`No Top matches new today for “zebra” that are remote. ${TOP_MATCH_RULE}`);
});

test("with no job stating its arrangement, choosing Remote, Hybrid or In office says where work style comes from", () => {
  for (const workStyle of ["remote", "hybrid", "onsite"] as const) {
    expect(noMatchesText({ ...NO_FILTERS, workStyle }, false)).toBe(WORK_STYLE_NOTE);
    expect(noMatchesText({ ...NO_FILTERS, query: "zebra", workStyle }, false)).toBe(WORK_STYLE_NOTE);
  }
  expect(noMatchesText({ ...NO_FILTERS, query: "zebra", workStyle: "fits" }, false)).toBe("No matches for “zebra” that fit your location rules.");
  expect(noMatchesText({ ...NO_FILTERS, workStyle: "remote" }, true)).toBe("No matches that are remote.");
});

test("the filters are active when the search has text, the work style is not Any or a Show button is on", () => {
  expect(filtersActive(NO_FILTERS)).toBe(false);
  expect(filtersActive({ ...NO_FILTERS, query: "   " })).toBe(false);
  expect(filtersActive({ ...NO_FILTERS, query: "zebra" })).toBe(true);
  for (const workStyle of ["fits", "remote", "hybrid", "onsite"] as const) expect(filtersActive({ ...NO_FILTERS, workStyle })).toBe(true);
  expect(filtersActive({ ...NO_FILTERS, newToday: true })).toBe(true);
  expect(filtersActive({ ...NO_FILTERS, topOnly: true })).toBe(true);
});

test("clearing the filters empties the search, sets the work style back to Any and Show to All, and keeps the sort", () => {
  expect(clearMatchFilters({ query: "x", workStyle: "hybrid", newToday: true, topOnly: true, sort: "pay" }))
    .toEqual({ query: "", workStyle: "any", newToday: false, topOnly: false, sort: "pay" });
});

test("a stored value that is not an object gives the default match filters", () => {
  for (const value of [undefined, null, "fit", 3, ["pay"]]) expect(matchFiltersFrom(value)).toEqual(NO_FILTERS);
});

test("stored match filters keep each valid field and put back the default for each one that is not", () => {
  const kept: MatchFilters = { query: "seattle", workStyle: "hybrid", newToday: true, topOnly: true, sort: "newest" };
  expect(matchFiltersFrom(kept)).toEqual(kept);
  for (const { key } of WORK_STYLES) expect(matchFiltersFrom({ ...kept, workStyle: key })).toEqual({ ...kept, workStyle: key });
  // A Fits choice saved before it was named Fits my location rules still opens on it.
  expect(matchFiltersFrom({ workStyle: "fits" }).workStyle).toBe("fits");
  expect(matchFiltersFrom({ ...kept, sort: "salary" })).toEqual({ ...kept, sort: "fit" });
  expect(matchFiltersFrom({ ...kept, sort: 1 })).toEqual({ ...kept, sort: "fit" });
  expect(matchFiltersFrom({ ...kept, query: 42 })).toEqual({ ...kept, query: "" });
  for (const workStyle of ["Remote", "office", 3, null, undefined]) {
    expect(matchFiltersFrom({ ...kept, workStyle })).toEqual({ ...kept, workStyle: "any" });
  }
  for (const flag of ["true", 1, null, undefined]) {
    expect(matchFiltersFrom({ ...kept, newToday: flag, topOnly: flag })).toEqual({ ...kept, newToday: false, topOnly: false });
  }
  // The checkbox this choice replaced stored locationOkOnly; that value is not a work style, so it opens on Any, and a
  // value stored before the Show buttons opens on All.
  expect(matchFiltersFrom({ query: "", locationOkOnly: true, sort: "pay" })).toEqual({ ...NO_FILTERS, sort: "pay" });
});
