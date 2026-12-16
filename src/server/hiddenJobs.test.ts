import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { LoadedSnapshot, Snapshot } from "../shared/snapshot";
import { filterAndSortJobs, NO_FILTERS, showCounts, workStyleCounts } from "../web/filterAndSortJobs";
import { noDeadlineText } from "../web/closingWindow";
import { screenSummary } from "../web/headerText";
import { overviewFrom } from "../web/overviewText";
import { withHidden } from "./hiddenJobs";

const demo = JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures/demo-snapshot.json"), "utf8")) as Snapshot;
const loaded = (snapshot: Snapshot = demo): LoadedSnapshot => ({ source: "demo", snapshot, staleAfter: { days: 14, invalid: null } });
const at = "2026-12-14T16:30:00.000Z";
const row = (jobId: string) => ({ jobId, reason: "marked_closed" as const, hiddenAt: at });
// Bluefin Robotics, untracked, ranked third, with a ranked closing-soon item; Northwind Analytics, ranked first, has an application.
const BLUEFIN = "jd9f33823ec3e";
const NORTHWIND = "j434bc92c9f58";
const job = (id: string) => demo.jobs.find((j) => j.id === id)!;

test("a hidden job leaves the jobs and is listed with its reason and time", () => {
  const { snapshot, hidden } = withHidden(loaded(), [row(BLUEFIN)]);
  expect(snapshot.jobs.map((j) => j.id)).toEqual(demo.jobs.map((j) => j.id).filter((id) => id !== BLUEFIN));
  expect(hidden).toEqual([{ job: job(BLUEFIN), reason: "marked_closed", hiddenAt: at }]);
});

test("nothing hidden leaves the snapshot as it was, with an empty list", () => {
  expect(withHidden(loaded(), [])).toEqual({ ...loaded(), hidden: [] });
});

test("a hidden id no longer in the snapshot is neither shown nor listed", () => {
  const { snapshot, hidden } = withHidden(loaded(), [row("jgone0000000"), row(BLUEFIN)]);
  expect(snapshot.jobs.length).toBe(demo.jobs.length - 1);
  expect(hidden!.map((h) => h.job.id)).toEqual([BLUEFIN]);
});

test("a ranked closing-soon item for a hidden job goes; tracker items, applications, follow-ups and drafts stay as they were", () => {
  const { snapshot } = withHidden(loaded(), [row(BLUEFIN), row(NORTHWIND)]);
  expect(snapshot.closingSoon.items).toEqual(demo.closingSoon.items.filter((item) => item.jobId !== BLUEFIN));
  expect(snapshot.closingSoon.items.some((item) => item.where === "tracker")).toBe(true);
  expect(snapshot.applications).toEqual(demo.applications);
  expect(snapshot.followups).toEqual(demo.followups);
  expect(snapshot.drafts).toEqual(demo.drafts);
  expect(snapshot.applications.some((a) => a.company === job(NORTHWIND).company)).toBe(true);
});

test("a hidden job isn't counted in the Show buttons, the work styles, the header or the overview", () => {
  const { snapshot } = withHidden(loaded(), [row(BLUEFIN)]);
  expect(showCounts(snapshot, "", "any")).toEqual({ all: 5, newToday: 0, topOnly: 1 });
  expect(workStyleCounts(snapshot.jobs, "").any).toBe(5);
  expect(screenSummary("jobs", snapshot)!.map((part) => part.text)).toEqual(["5 scored", "0 new today", "2 close within 30 days", "4 list no deadline"]);
  expect(overviewFrom(withHidden(loaded(), [row(NORTHWIND)]).snapshot).tiles[1]).toMatchObject({ value: "78", caption: "Larkspur Health AI" });
});

test("a hidden job with no deadline isn't counted as listing none, in the header or the closing-soon note", () => {
  // Northwind Analytics lists no deadline; the demo has four such jobs of six, and three of its four open applications list none.
  const { snapshot } = withHidden(loaded(), [row(NORTHWIND)]);
  expect(screenSummary("jobs", snapshot)!.map((part) => part.text)).toEqual(["5 scored", "0 new today", "3 close within 30 days", "3 list no deadline"]);
  expect(noDeadlineText(snapshot)).toBe("No deadline is listed for 3 of 4 open applications and 3 of 5 scored jobs, so check those postings yourself.");
});

test("a hidden job isn't ranked, the ranks close up, and the next job that qualifies takes its Top match tag", () => {
  // Every job untracked and no applications, in a place that fits and with no pay listed, so the five highest-scored are Top matches and the sixth isn't.
  const untracked = { ...demo, applications: [], jobs: demo.jobs.map((j) => ({ ...j, tracked: null, locationVerdict: "PASS" as const, pay: null })) };
  const before = filterAndSortJobs(untracked, NO_FILTERS);
  expect(before.map(({ rank, top }) => [rank, top])).toEqual([[1, true], [2, true], [3, true], [4, true], [5, true], [6, false]]);
  const after = filterAndSortJobs(withHidden(loaded(untracked), [row(NORTHWIND)]).snapshot, NO_FILTERS);
  expect(after.map(({ job }) => job.id)).toEqual(before.slice(1).map(({ job }) => job.id));
  expect(after.map(({ rank, top }) => [rank, top])).toEqual([[1, true], [2, true], [3, true], [4, true], [5, true]]);
});
