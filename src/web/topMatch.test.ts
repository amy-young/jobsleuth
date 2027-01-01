import { expect, test } from "bun:test";
import type { Job, Pay, PayVerdict } from "../shared/snapshot";
import { fixture, verdictFor } from "./testHelpers";
import { TOP_MATCH_COUNT, topMatches, topMatchReason } from "./topMatch";

const pay = (verdict: PayVerdict): Pay => ({ min: 100, max: 120, single: false, totalComp: false, basis: null, verdict, minBelowFloor: false });

/**
 * A job that is a Top match unless `over` takes one of its conditions away: fit 70 (a Good match, the verdict following
 * the score unless given), location passed, pay at the floor.
 */
function job(id: string, over: Partial<Job> = {}): Job {
  const score = over.score === undefined ? 70 : over.score;
  return {
    id, title: `Title ${id}`, company: `Company ${id}`, location: null, url: null, score, verdict: verdictFor(score),
    postedDate: null, deadline: null, rankDate: null, portal: null, strengths: [], gaps: [], pay: pay("floor"),
    locationVerdict: "PASS", locationFlag: null, languageFlag: null, tracked: null, ...over,
  };
}
const ids = (jobs: Job[]) => topMatches(jobs, []).map(({ id }) => id);
const alone = (over: Partial<Job>) => ids([job("j", over)]);

test("a Good or Strong match, untracked, with a passed location, pay not below the floor and no language flag is a Top match", () => {
  expect(alone({})).toEqual(["j"]);
  expect(alone({ verdict: "Strong Fit" })).toEqual(["j"]);
  expect(alone({ verdict: " Good Fit " })).toEqual(["j"]);
});

test("each condition on its own keeps a job from being a Top match", () => {
  // The label decides, not the number: a Moderate Fit at 70 is a Possible match, a Good Fit with no score has no label.
  for (const verdict of ["Moderate Fit", "Weak Fit", "Poor Fit", "Not a verdict", null]) expect(alone({ verdict })).toEqual([]);
  expect(alone({ score: 59 })).toEqual([]);
  expect(alone({ score: null, verdict: "Good Fit" })).toEqual([]);
  expect(alone({ tracked: "role" })).toEqual([]);
  expect(alone({ locationVerdict: "FLAG" })).toEqual([]);
  expect(alone({ locationVerdict: null })).toEqual([]);
  expect(alone({ pay: pay("below_floor") })).toEqual([]);
  expect(alone({ pay: pay("total_comp_below_floor") })).toEqual([]);
  expect(alone({ languageFlag: { note: null } })).toEqual([]);
  expect(alone({ verdict: "Strong Fit", score: 81, folderStatus: "expired" })).toEqual([]);
});

test("an application to another role at the company, or no pay listed, still leaves a job a Top match", () => {
  expect(alone({ tracked: "company" })).toEqual(["j"]);
  expect(alone({ pay: null })).toEqual(["j"]);
  for (const verdict of ["floor", "target", "optimum", "total_comp"] as const) expect(alone({ pay: pay(verdict) })).toEqual(["j"]);
});

test("pay that reaches the target adds 5 points to the order only, never to the score", () => {
  const atTarget = job("t", { score: 70, pay: pay("target") });
  const atOptimum = job("o", { score: 69, pay: pay("optimum") });
  const higher = job("h", { score: 73 });
  expect(ids([higher, atTarget, atOptimum])).toEqual(["t", "o", "h"]);
  expect(atTarget.score).toBe(70);
  // 5 points don't overtake 76.
  expect(ids([job("x", { score: 76 }), atTarget])).toEqual(["x", "t"]);
});

test("equal totals go by fit score, then by snapshot order", () => {
  // 70 + 5 at target and 75 at the floor total the same; the higher fit comes first.
  expect(ids([job("t", { score: 70, pay: pay("target") }), job("f", { score: 75 })])).toEqual(["f", "t"]);
  expect(ids([job("a"), job("b"), job("c")])).toEqual(["a", "b", "c"]);
  expect(ids([job("c"), job("a"), job("b")])).toEqual(["c", "a", "b"]);
});

test("at most five are Top matches; fewer qualify, fewer are; none qualify, none are", () => {
  expect(TOP_MATCH_COUNT).toBe(5);
  const seven = [90, 85, 80, 75, 70, 65, 60].map((score, i) => job(`s${i}`, { score }));
  expect(ids(seven)).toEqual(["s0", "s1", "s2", "s3", "s4"]);
  expect(ids([job("a"), job("b", { score: 40 }), job("c", { locationVerdict: "FLAG" })])).toEqual(["a"]);
  expect(ids([job("b", { score: 40 }), job("c", { locationVerdict: "FLAG" })])).toEqual([]);
  expect(ids([])).toEqual([]);
});

const reason = (j: Job) => topMatchReason(j, [j], []);

test("the reason line names the fit, the location and the pay", () => {
  expect(reason(job("a", { verdict: "Strong Fit", pay: pay("target") }))).toBe("Top match: strong match, fits your location rules, pay reaches your target.");
  expect(reason(job("a", { pay: pay("optimum") }))).toBe("Top match: good match, fits your location rules, pay reaches your target.");
  expect(reason(job("a", { pay: pay("total_comp") }))).toBe("Top match: good match, fits your location rules, total pay meets your floor.");
  expect(reason(job("a", { pay: null }))).toBe("Top match: good match, fits your location rules, no pay listed.");
});

test("the reason line is only for a Top match among the jobs given", () => {
  expect(topMatchReason(job("a", { locationVerdict: "FLAG" }), [job("a", { locationVerdict: "FLAG" })], [])).toBeNull();
  // Sixth by fit among six that qualify: one of the five when shown alone, but not among them all.
  const six = [90, 85, 80, 75, 70, 65].map((score, i) => job(`s${i}`, { score }));
  expect(topMatchReason(six[5]!, six, [])).toBeNull();
  expect(topMatchReason(six[5]!, [six[5]!], [])).not.toBeNull();
  expect(topMatchReason(six[0]!, six, [])).not.toBeNull();
});

test("a job one of the applications holds the posting address of is never a Top match, whatever tracked says", () => {
  const url = "https://jobs.example.com/acme/research-lead";
  const draft = { ...fixture("demo-snapshot.json").applications[0]!, company: "Acme (Acme Institute for AI)", source: `${url}/`, bucket: "Drafted" as const };
  expect(topMatches([job("j", { url })], [draft])).toEqual([]);
  expect(topMatches([job("j", { url, tracked: "company" })], [draft])).toEqual([]);
  expect(topMatchReason(job("j", { url }), [job("j", { url })], [draft])).toBeNull();
  // A different query string is a different posting.
  expect(ids([job("j", { url: `${url}?id=2` })])).toEqual(["j"]);
  expect(topMatches([job("j", { url: `${url}?id=2` })], [draft]).map(({ id }) => id)).toEqual(["j"]);
});
