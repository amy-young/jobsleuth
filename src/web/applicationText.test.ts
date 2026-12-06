import { expect, test } from "bun:test";
import type { Application } from "../shared/snapshot";
import { dateLabel, stageText, trackerFitText } from "./applicationText";
import { fixture } from "./testHelpers";

const base = fixture("demo-snapshot.json").applications[0]!;
const app = (change: Partial<Application>): Application => ({ ...base, ...change });

test("the stage is the bucket, with the status after it only when the status says something more", () => {
  expect(stageText(app({ bucket: "Interview", status: "interview" }))).toBe("Interview");
  expect(stageText(app({ bucket: "Active", status: "applied" }))).toBe("Active · applied");
  expect(stageText(app({ bucket: "Active", status: "  " }))).toBe("Active");
});

test("a draft's date is when it was drafted; every other application's is when it was applied", () => {
  expect(dateLabel(app({ bucket: "Drafted" }))).toBe("Drafted");
  for (const bucket of ["Active", "Interview", "Offer", "Hired", "Rejected/Closed"] as const) {
    expect(dateLabel(app({ bucket }))).toBe("Applied");
  }
});

test("the tracker's fit never reads like a match card's score chip", () => {
  expect(trackerFitText(82)).toBe("Tracker fit 82");
  expect(trackerFitText(82)).not.toMatch(/\d+ fit$/);
  expect(trackerFitText(null)).toBe("No tracker fit");
});
