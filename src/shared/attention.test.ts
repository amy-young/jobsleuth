import { expect, test } from "bun:test";
import { type AttentionContext, type AttentionRun, lastFinishedOf, needsAttention } from "./attention";

const run = (change: Partial<AttentionRun> = {}): AttentionRun => ({ type: "rank", status: "finished", startedAt: "2026-11-20T10:00:00.000Z", changes: null, ...change });
const ctx = (runs: AttentionRun[] = [], jobs: AttentionContext["jobs"] = []): AttentionContext => ({ lastFinished: lastFinishedOf(runs), jobs });
const ask = { id: "a1", kind: "command" as const, what: "ls" };

test("a run waiting for the owner needs attention until it is answered", () => {
  expect(needsAttention(run({ status: "waiting" }), ctx())).toBe(true);
  expect(needsAttention(run({ status: "running", asks: [ask] }), ctx())).toBe(true);
  expect(needsAttention(run({ status: "running", asks: [] }), ctx())).toBe(false);
  expect(needsAttention(run({ status: "stopping" }), ctx())).toBe(false);
});

for (const status of ["failed", "interrupted"] as const) {
  test(`a run that ${status} needs attention until a later run of the same type has finished`, () => {
    const broken = run({ type: "scrape", status, startedAt: "2026-11-20T10:00:00.000Z" });
    expect(needsAttention(broken, ctx([broken]))).toBe(true);
    const later = { startedAt: "2026-11-21T10:00:00.000Z" };
    expect(needsAttention(broken, ctx([broken, run({ type: "scrape", ...later })]))).toBe(false);
    // Not a later run of another type, an earlier finished one of the same type, or a later one that failed too.
    expect(needsAttention(broken, ctx([broken, run({ type: "rank", ...later })]))).toBe(true);
    expect(needsAttention(broken, ctx([broken, run({ type: "scrape", startedAt: "2026-11-19T10:00:00.000Z" })]))).toBe(true);
    expect(needsAttention(broken, ctx([broken, run({ type: "scrape", status: "failed", ...later })]))).toBe(true);
  });
}

test("a stopped run never needs attention", () => {
  expect(needsAttention(run({ status: "stopped" }), ctx())).toBe(false);
});

test("a Score jobs run whose jobs still need the hidden-text check needs attention until they are checked, hidden or gone", () => {
  const scored = run({ changes: { kind: "scored", jobs: ["j1", "j2"], ruledOut: 0, nothingWaiting: false } });
  expect(needsAttention(scored, ctx([], [{ id: "j1", postingCheck: "not_run" }, { id: "j2", postingCheck: "clean" }]))).toBe(true);
  expect(needsAttention(scored, ctx([], [{ id: "j1", postingCheck: "clean" }, { id: "j2", postingCheck: "clean" }]))).toBe(false);
  // Hidden or gone: no longer among the snapshot's visible jobs.
  expect(needsAttention(scored, ctx([], [{ id: "j3", postingCheck: "not_run" }]))).toBe(false);
});

test("a finished draft or Remember run doesn't need attention", () => {
  expect(needsAttention(run({ type: "apply" }), ctx())).toBe(false);
  expect(needsAttention(run({ type: "remember" }), ctx())).toBe(false);
  expect(needsAttention(run({ type: "scrape", changes: { kind: "found", count: 4 } }), ctx())).toBe(false);
});

test("the latest finished start of each type is over finished runs only", () => {
  expect(
    lastFinishedOf([
      run({ startedAt: "2026-11-19T10:00:00.000Z" }),
      run({ startedAt: "2026-11-21T10:00:00.000Z" }),
      run({ startedAt: "2026-11-22T10:00:00.000Z", status: "failed" }),
      run({ type: "apply", startedAt: "2026-11-18T10:00:00.000Z" }),
    ]),
  ).toEqual({ rank: "2026-11-21T10:00:00.000Z", apply: "2026-11-18T10:00:00.000Z" });
});
