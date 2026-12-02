import { expect, test } from "bun:test";
import type { Job, Pay } from "../shared/snapshot";
import { rankJobs } from "./rankJobs";

const pay: Pay = { min: 110, max: 150, single: false, totalComp: true, basis: "Total cash", verdict: "total_comp_below_floor", minBelowFloor: true };

function job(id: string, score: number | null, jobPay: Pay | null = null): Job {
  return {
    id, title: `Title ${id}`, company: `Company ${id}`, location: null, url: null, score, verdict: null,
    postedDate: null, deadline: null, rankDate: null, portal: null, strengths: [], gaps: [], pay: jobPay,
    locationVerdict: null, locationFlag: null, languageFlag: null, tracked: null,
  };
}

const ids = (jobs: Job[]) => jobs.map((j) => j.id);

test("ranks by fit score, highest first", () => {
  expect(ids(rankJobs([job("a", 61), job("b", 84), job("c", 74)]))).toEqual(["b", "c", "a"]);
});

test("equal scores keep snapshot order", () => {
  expect(ids(rankJobs([job("a", 70), job("b", 80), job("c", 70), job("d", 70)]))).toEqual(["b", "a", "c", "d"]);
});

test("jobs without a score come last, in snapshot order", () => {
  expect(ids(rankJobs([job("a", null), job("b", 50), job("c", null), job("d", 90)]))).toEqual(["d", "b", "a", "c"]);
});

test("does not change the input", () => {
  const input = [job("a", 1), job("b", 2)];
  rankJobs(input);
  expect(ids(input)).toEqual(["a", "b"]);
});

test("returns the same job objects, so the pay verdict passes through as given", () => {
  const withPay = job("a", 60, pay);
  const [first] = rankJobs([withPay]);
  expect(first).toBe(withPay);
  expect(first?.pay?.verdict).toBe("total_comp_below_floor");
});
