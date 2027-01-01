import { expect, test } from "bun:test";
import type { Job } from "../shared/snapshot";
import { rankJobs } from "./rankJobs";

function job(id: string, score: number | null, over: Partial<Job> = {}): Job {
  return {
    id, title: `Title ${id}`, company: `Company ${id}`, location: null, url: null, score, verdict: null,
    postedDate: null, deadline: null, rankDate: null, portal: null, strengths: [], gaps: [], pay: null,
    locationVerdict: null, locationFlag: null, languageFlag: null, tracked: null, ...over,
  };
}

const ids = (jobs: Job[]) => jobs.map((j) => j.id);

test("ranks by fit score, highest first", () => {
  expect(ids(rankJobs([job("a", 61), job("b", 84), job("c", 74)]))).toEqual(["b", "c", "a"]);
});

test("equal scores keep snapshot order", () => {
  expect(ids(rankJobs([job("c", 70), job("b", 80), job("a", 70), job("d", 70)]))).toEqual(["b", "c", "a", "d"]);
});

test("jobs without a score come last, in snapshot order", () => {
  expect(ids(rankJobs([job("c", null), job("b", 50), job("a", null), job("d", 90)]))).toEqual(["d", "b", "c", "a"]);
});

test("skipped or expired folder jobs come after every other job, unscored ones too, in snapshot order", () => {
  const ranked = rankJobs([job("e", 95, { folderStatus: "expired" }), job("u", null), job("s", null, { folderStatus: "skipped" }), job("b", 50)]);
  expect(ids(ranked)).toEqual(["b", "u", "e", "s"]);
  expect(ids(rankJobs([job("s", null, { folderStatus: "skipped" }), job("e", 95, { folderStatus: "expired" })]))).toEqual(["s", "e"]);
});
