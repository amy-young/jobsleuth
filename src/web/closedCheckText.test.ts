import { expect, test } from "bun:test";
import type { ClosedCheck } from "../shared/closedCheck";
import { checkEnding, checkProgress, checkStatus } from "./closedCheckText";

const ended = (more: Partial<ClosedCheck>): ClosedCheck => ({ status: "ended", done: 40, total: 40, closed: 0, unchecked: 0, slowed: [], stopped: false, ...more });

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

test("the ending adds how many couldn't be checked, and each site that asked to slow down", () => {
  expect(checkEnding(ended({ closed: 3, unchecked: 4 }))).toBe("3 jobs have closed and were moved to Hidden jobs. 4 couldn't be checked.");
  expect(checkEnding(ended({ unchecked: 1, slowed: [{ site: "linkedin.com", skipped: 9 }, { site: "slow.example.com", skipped: 1 }] }))).toBe(
    "No closed jobs found. 1 couldn't be checked. linkedin.com asked us to slow down, so 9 of its jobs weren't checked. slow.example.com asked us to slow down, so 1 of its jobs wasn't checked.",
  );
});

test("a stopped check says first how far it got", () => {
  expect(checkEnding(ended({ done: 12, closed: 2, unchecked: 1, stopped: true }))).toBe(
    "Stopped after 12 of 40. 2 jobs have closed and were moved to Hidden jobs. 1 couldn't be checked.",
  );
});
