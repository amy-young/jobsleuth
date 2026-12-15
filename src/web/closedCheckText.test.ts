import { expect, test } from "bun:test";
import type { ClosedCheck } from "../shared/closedCheck";
import { checkEnding, checkJobGroups, checkProgress, checkStatus } from "./closedCheckText";

const ended = (more: Partial<ClosedCheck>): ClosedCheck => ({ status: "ended", done: 40, total: 40, closed: 0, unchecked: [], silent: [], slowed: [], stopped: false, ...more });
const ids = (n: number, prefix = "j") => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

test("while a check goes it says how far it has got", () => {
  expect(checkProgress(ended({ status: "checking", done: 12 }))).toBe("Checking 12 of 40…");
  expect(checkStatus(ended({ status: "stopping", done: 12 }))).toBe("Checking 12 of 40…");
  expect(checkStatus(null)).toBe("");
});

test("the ending says what closed, or that none did", () => {
  expect(checkEnding(ended({ closed: 3 }))).toBe("3 jobs have closed and were moved to Hidden jobs.");
  expect(checkEnding(ended({ closed: 1 }))).toBe("1 job has closed and was moved to Hidden jobs.");
  expect(checkEnding(ended({}))).toBe("No closed jobs found.");
  expect(checkStatus(ended({}))).toBe("No closed jobs found.");
});

test("the ending adds how many couldn't be checked, how many are on sites that don't say, and each site that asked to slow down", () => {
  expect(checkEnding(ended({ closed: 3, unchecked: ids(4) }))).toBe("3 jobs have closed and were moved to Hidden jobs. 4 couldn't be checked.");
  expect(checkEnding(ended({ unchecked: ids(4), silent: ids(33, "s") }))).toBe(
    "No closed jobs found. 4 couldn't be checked. 33 are on sites that don't say whether a job has closed.",
  );
  expect(checkEnding(ended({ silent: ["s"] }))).toBe("No closed jobs found. 1 is on a site that doesn't say whether a job has closed.");
  expect(
    checkEnding(ended({ unchecked: ["u"], slowed: [{ site: "linkedin.com", jobs: ids(9) }, { site: "slow.example.com", jobs: ["x"] }] })),
  ).toBe(
    "No closed jobs found. 1 couldn't be checked. linkedin.com asked us to slow down, so 9 of its jobs weren't checked. slow.example.com asked us to slow down, so 1 of its jobs wasn't checked.",
  );
});

test("a stopped check says first how far it got", () => {
  expect(checkEnding(ended({ done: 12, closed: 2, unchecked: ["u"], stopped: true }))).toBe(
    "Stopped after 12 of 40. 2 jobs have closed and were moved to Hidden jobs. 1 couldn't be checked.",
  );
});

test("the jobs an ending names come in groups, leaving out an empty one", () => {
  expect(checkJobGroups(ended({ unchecked: ["u"], silent: ["s1", "s2"], slowed: [{ site: "linkedin.com", jobs: ["l"] }] }))).toEqual([
    { heading: "Couldn't be checked", jobs: ["u"] },
    { heading: "On sites that don't say whether a job has closed", jobs: ["s1", "s2"] },
    { heading: "Not checked because linkedin.com asked us to slow down", jobs: ["l"] },
  ]);
  expect(checkJobGroups(ended({ silent: ["s"] }))).toEqual([{ heading: "On sites that don't say whether a job has closed", jobs: ["s"] }]);
  expect(checkJobGroups(ended({}))).toEqual([]);
});
