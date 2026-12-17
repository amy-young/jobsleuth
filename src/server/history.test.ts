import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { HISTORY_LENGTH, type HistoryQuery, type Run } from "../shared/run";
import { openDb, pastRuns, runIndex, saveRun } from "./db";
import { historyPage, historyQuery } from "./history";

let db: Database;
beforeEach(() => {
  db = openDb(":memory:");
});
afterEach(() => db.close());

/** A run that started `minutes` after a fixed time, saved as given. */
const run = (id: string, minutes: number, change: Partial<Run> = {}): Run => {
  const startedAt = new Date(Date.UTC(2026, 9, 3, 9) + minutes * 60_000).toISOString();
  return { id, type: "rank", focus: null, drafting: null, status: "finished", startedAt, endedAt: startedAt, step: null, asks: [], refused: [], question: null, summary: null, problem: null, refresh: null, documents: null, suggestions: [], changes: null, waited: { ms: 0, since: null }, ...change };
};
/** Saves `n` runs, r1 the oldest, one minute apart. */
const saveMany = (n: number) => {
  for (let i = 1; i <= n; i++) saveRun(db, run(`r${i}`, i));
};
const ANY: HistoryQuery = { type: "any", show: "all", before: null };
const page = (query: Partial<HistoryQuery> = {}, jobs: { id: string; postingCheck?: "clean" | "flagged" | "not_run" }[] = []) => {
  const answer = historyPage(runIndex(db), { ...ANY, ...query }, jobs);
  if ("problem" in answer) throw new Error(answer.problem);
  return answer;
};
/** Every page in turn, each read after the last id of the one before, as Show older activity reads them. */
const allPages = (query: Partial<HistoryQuery> = {}) => {
  const pages = [page(query)];
  while (pages.at(-1)!.more) pages.push(page({ ...query, before: pages.at(-1)!.ids.at(-1)! }));
  return pages;
};

for (const [n, sizes] of [
  [0, [0]],
  [20, [20]],
  [21, [20, 1]],
  [45, [20, 20, 5]],
] as const) {
  test(`with ${n} runs saved, the pages are ${sizes.join(", ")} long and between them give every run once, newest first`, () => {
    saveMany(n);
    const pages = allPages();
    expect(pages.map(({ ids }) => ids.length)).toEqual([...sizes]);
    expect(pages.map(({ more }) => more)).toEqual(sizes.map((_, i) => i < sizes.length - 1));
    expect(pages.flatMap(({ ids }) => ids)).toEqual(Array.from({ length: n }, (_, i) => `r${n - i}`));
    for (const { counts } of pages) expect(counts).toEqual({ all: n, attention: 0 });
  });
}

test("two runs that started at once across a page edge are neither repeated nor dropped", () => {
  for (let i = 1; i <= 19; i++) saveRun(db, run(`r${i}`, 100 - i));
  // The 20th and 21st start at the same moment; the one saved later comes first.
  saveRun(db, run("tieA", 50));
  saveRun(db, run("tieB", 50));
  saveRun(db, run("old", 10));
  const pages = allPages();
  expect(pages[0]!.ids.at(-1)).toBe("tieB");
  expect(pages[1]!.ids).toEqual(["tieA", "old"]);
  expect(new Set(pages.flatMap(({ ids }) => ids)).size).toBe(22);
});

test("Type and Needs attention cover every saved run, not only the first page, alone and together", () => {
  // 45 runs: every fifth a Find jobs run. Three failed, each cleared by a later finished run of its type.
  for (let i = 1; i <= 45; i++) {
    const type = i % 5 === 0 ? "scrape" : "rank";
    const status = i === 5 || i === 10 || i === 2 ? "failed" : "finished";
    saveRun(db, run(`r${i}`, i, { type, status }));
  }
  expect(page().counts).toEqual({ all: 45, attention: 0 });
  // A failed Find jobs run that no later finished one clears.
  saveRun(db, run("r46", 46, { type: "scrape", status: "failed" }));
  expect(page({ show: "attention" })).toEqual({ ids: ["r46"], more: false, counts: { all: 46, attention: 1 }, lastFinished: expect.any(Object) });
  expect(page({ type: "scrape" }).counts).toEqual({ all: 10, attention: 1 });
  expect(page({ type: "scrape" }).ids).toHaveLength(10);
  expect(page({ type: "rank", show: "attention" })).toMatchObject({ ids: [], more: false, counts: { all: 36, attention: 0 } });
  expect(page({ type: "scrape", show: "attention" })).toMatchObject({ ids: ["r46"], counts: { all: 10, attention: 1 } });
});

test("an old run that needs attention is found past the first page, and a Score jobs run with jobs still to check counts", () => {
  saveRun(db, run("broken", 1, { type: "apply", status: "interrupted", endedAt: null }));
  saveRun(db, run("scored", 2, { changes: { kind: "scored", jobs: ["j1"], ruledOut: 0, nothingWaiting: false } }));
  for (let i = 1; i <= 30; i++) saveRun(db, run(`r${i}`, 10 + i, { type: "remember" }));
  expect(page({ show: "attention" }, [{ id: "j1", postingCheck: "not_run" }])).toMatchObject({ ids: ["scored", "broken"], counts: { all: 32, attention: 2 } });
  expect(page({ show: "attention" }, [{ id: "j1", postingCheck: "clean" }])).toMatchObject({ ids: ["broken"], counts: { all: 32, attention: 1 } });
  // A read after a run that no longer needs attention still goes on from its place.
  expect(page({ show: "attention", before: "scored" }, [{ id: "j1", postingCheck: "clean" }]).ids).toEqual(["broken"]);
});

test("a choice that leaves nothing gives no runs and counts of 0", () => {
  saveMany(3);
  expect(page({ type: "apply", show: "attention" })).toMatchObject({ ids: [], more: false, counts: { all: 0, attention: 0 } });
});

test("no page is ever longer than the history's length, and runs are read back by id in the order given", () => {
  saveMany(45);
  for (const query of [{}, { type: "rank" as const }]) expect(page(query).ids.length).toBeLessThanOrEqual(HISTORY_LENGTH);
  expect(pastRuns(db, ["r3", "r40", "nope"]).map(({ id }) => id)).toEqual(["r3", "r40"]);
  saveRun(db, run("going", 99, { status: "running" }));
  expect(pastRuns(db, ["going"])).toEqual([]);
  expect(runIndex(db).map(({ id }) => id)).not.toContain("going");
});

test("a malformed query is refused with a plain sentence; missing keys take their defaults", () => {
  const read = (query: string) => historyQuery(new URLSearchParams(query));
  expect(read("")).toEqual(ANY);
  expect(read("type=remember&show=attention&before=r1")).toEqual({ type: "remember", show: "attention", before: "r1" });
  expect(read("limit=500")).toEqual({ problem: "That isn't a way to read the history." });
  expect(read("show=all&show=attention")).toEqual({ problem: "That isn't a way to read the history." });
  expect(read("type=toString")).toEqual({ problem: "That isn't a type of run." });
  expect(read("show=everything")).toEqual({ problem: "That isn't a way to show the history." });
  expect(read("before=")).toEqual({ problem: "That run isn't in the history." });
  saveMany(1);
  expect(historyPage(runIndex(db), { ...ANY, before: "nope" }, [])).toEqual({ problem: "That run isn't in the history." });
});
