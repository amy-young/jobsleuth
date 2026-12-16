import { expect, test } from "bun:test";
import type { Application } from "../shared/snapshot";
import {
  dateLabel,
  daysQuietText,
  draftAgeText,
  draftEntries,
  followupsSentText,
  stageText,
  staleText,
  reviewedFitText,
} from "./applicationText";
import { fixture } from "./testHelpers";

const demo = fixture("demo-snapshot.json");
const base = demo.applications[0]!;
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

test("the application's reviewed fit never reads like a match card's score chip", () => {
  expect(reviewedFitText(82)).toBe("Reviewed fit 82");
  expect(reviewedFitText(82)).not.toMatch(/\d+ fit$/);
  expect(reviewedFitText(null)).toBe("No reviewed fit");
});

test("each draft is joined to its application on applicationId, in draft order, or to null when none matches", () => {
  const orphan = { applicationId: "orphan0000001", ageDays: 12, deadlineDays: null, stale: true };
  const [first, second] = demo.drafts;
  const entries = draftEntries({ ...demo, drafts: [second!, orphan, first!] });
  expect(entries.map((e) => e.draft)).toEqual([second!, orphan, first!]);
  expect(entries[0]!.app!.id).toBe(second!.applicationId);
  expect(entries[1]!.app).toBeNull();
  expect(entries[2]!.app!.id).toBe(first!.applicationId);
});

test("a draft's age is worded in days, and says so when the snapshot has none", () => {
  expect(draftAgeText(0)).toBe("Drafted today");
  expect(draftAgeText(1)).toBe("Drafted 1 day ago");
  expect(draftAgeText(10)).toBe("Drafted 10 days ago");
  expect(draftAgeText(null)).toBe("Age not in the snapshot");
});

test("the stale mark names the threshold it is given, as at least that many days", () => {
  expect(staleText(7)).toBe("Stale · 7 days or more");
  expect(staleText(3)).toBe("Stale · 3 days or more");
  expect(staleText(1)).toBe("Stale · 1 day or more");
});

test("days quiet and follow-ups sent read as words, singular and plural", () => {
  expect(daysQuietText(0)).toBe("Quiet 0 days");
  expect(daysQuietText(1)).toBe("Quiet 1 day");
  expect(daysQuietText(23)).toBe("Quiet 23 days");
  expect(followupsSentText(0)).toBe("No follow-ups sent");
  expect(followupsSentText(1)).toBe("1 follow-up sent");
  expect(followupsSentText(2)).toBe("2 follow-ups sent");
});
