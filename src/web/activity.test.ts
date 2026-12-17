import { afterAll, beforeAll, expect, test } from "bun:test";
import type { HistoryAnswer, PastRun, Run } from "../shared/run";
import { activityFiltersFrom, type Loaded, mergeFresh, NO_ACTIVITY_FILTERS, showLive, TYPE_CHOICES, withLive, withOlder } from "./activity";
import { activityEmptyText, endText } from "./runText";

const savedTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Pacific/Auckland";
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

const past = (id: string, change: Partial<PastRun> = {}): PastRun => ({
  id, type: "rank", focus: null, status: "finished", startedAt: "2026-11-20T10:00:00.000Z", endedAt: "2026-11-20T10:03:05.000Z", summary: null, problem: null, documents: null, refused: [], suggestions: [], changes: null, waited: 0, asked: false, ...change,
});
const live = (change: Partial<Run> = {}): Run => ({
  id: "now", type: "scrape", status: "running", startedAt: "2026-11-21T01:00:00.000Z", endedAt: null, step: null, focus: null, drafting: null, asks: [], refused: [], question: null, summary: null, problem: null, refresh: null, documents: null, suggestions: [], changes: null, waited: { ms: 0, since: null }, ...change,
});
const answer = (runs: PastRun[], change: Partial<HistoryAnswer> = {}): HistoryAnswer => ({ runs, more: false, counts: { all: runs.length, attention: 0 }, lastFinished: {}, ...change });
/** r1 the newest. */
const many = (n: number, from = 1) => Array.from({ length: n }, (_, i) => past(`r${from + i}`));
const ids = (loaded: Loaded) => loaded.runs.map(({ id }) => id);

test("saved choices are read back field by field, an invalid one falling back to its default", () => {
  expect(activityFiltersFrom(undefined)).toEqual(NO_ACTIVITY_FILTERS);
  expect(activityFiltersFrom({ show: "attention", type: "remember" })).toEqual({ show: "attention", type: "remember" });
  expect(activityFiltersFrom({ show: "Attention", type: "remember" })).toEqual({ show: "all", type: "remember" });
  expect(activityFiltersFrom({ show: "attention", type: "constructor" })).toEqual({ show: "attention", type: "any" });
  expect(activityFiltersFrom("attention")).toEqual(NO_ACTIVITY_FILTERS);
  expect(TYPE_CHOICES.map(({ label }) => label)).toEqual(["Find jobs", "Score jobs", "Review fit and draft", "Remember"]);
});

test("a run that ends while 45 rows are loaded is added at the top, none dropped or repeated", () => {
  const loaded: Loaded = { ...answer(many(45)), more: false };
  const fresh = answer([past("new"), ...many(19)], { more: true, counts: { all: 46, attention: 0 } });
  const merged = mergeFresh(loaded, fresh, NO_ACTIVITY_FILTERS, []);
  expect(ids(merged)).toEqual(["new", ...many(45).map(({ id }) => id)]);
  expect(merged.more).toBe(false);
  expect(merged.counts).toEqual({ all: 46, attention: 0 });
});

test("with only the first page loaded, a fresh first page says whether there are more", () => {
  const merged = mergeFresh(answer(many(3)), answer(many(3), { more: true }), NO_ACTIVITY_FILTERS, []);
  expect(merged.more).toBe(true);
});

test("under Needs attention, a loaded row whose jobs are checked since leaves the list", () => {
  const changes = { kind: "scored" as const, jobs: ["j1"], ruledOut: 0, nothingWaiting: false };
  const loaded = answer([past("a", { status: "failed" }), past("b", { changes })]);
  const attention = { ...NO_ACTIVITY_FILTERS, show: "attention" as const };
  expect(ids(mergeFresh(loaded, answer([]), attention, [{ id: "j1", postingCheck: "not_run" }]))).toEqual(["a", "b"]);
  expect(ids(mergeFresh(loaded, answer([]), attention, [{ id: "j1", postingCheck: "clean" }]))).toEqual(["a"]);
});

test("Show older activity adds the next page under the rows, leaving out any already shown", () => {
  const added = withOlder({ ...answer(many(20)), more: true }, answer([past("r20"), ...many(5, 21)], { more: false }));
  expect(ids(added)).toEqual(many(25).map(({ id }) => id));
  expect(added.more).toBe(false);
});

test("the run going on now counts and shows where Show and Type let it through", () => {
  const ctx = { lastFinished: {}, jobs: [] };
  const counts = { all: 4, attention: 1 };
  const waiting = live({ status: "waiting" });
  expect(withLive(counts, null, NO_ACTIVITY_FILTERS, ctx)).toEqual(counts);
  expect(withLive(counts, live(), NO_ACTIVITY_FILTERS, ctx)).toEqual({ all: 5, attention: 1 });
  expect(withLive(counts, waiting, NO_ACTIVITY_FILTERS, ctx)).toEqual({ all: 5, attention: 2 });
  expect(withLive(counts, waiting, { show: "all", type: "rank" }, ctx)).toEqual(counts);
  expect(showLive(live(), { show: "attention", type: "any" }, ctx)).toBe(false);
  expect(showLive(waiting, { show: "attention", type: "scrape" }, ctx)).toBe(true);
  expect(showLive(waiting, { show: "all", type: "apply" }, ctx)).toBe(false);
});

test("a choice that leaves nothing says why in a few words", () => {
  expect(activityEmptyText({ show: "attention", type: "any" })).toBe("Nothing needs your attention.");
  expect(activityEmptyText({ show: "all", type: "remember" })).toBe("No Remember runs yet.");
  expect(activityEmptyText({ show: "attention", type: "scrape" })).toBe("No Find jobs runs need your attention.");
});

test("once everything is shown, the line says how far back the history goes, by the local day", () => {
  expect(endText("2026-10-02T12:30:00.000Z")).toBe("That's everything, back to October 3, 2026.");
});
