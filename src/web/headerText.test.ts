import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Closing, Snapshot } from "../shared/snapshot";
import { type StatusPill, screenSummary, statusPill } from "./headerText";
import { SCREENS } from "./screens";
import { fixture, staleAfter, withClosing } from "./testHelpers";

const demo = fixture("demo-snapshot.json");
const [first] = demo.closingSoon.items as [Closing];
const own = (snapshot: Snapshot = demo) => ({ source: "own" as const, staleAfter, snapshot });

// The export time is local; every test here runs in a zone west of UTC, so a UTC-day slip would show.
let savedTz: string | undefined;
beforeEach(() => {
  savedTz = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
});
afterEach(() => {
  process.env.TZ = savedTz ?? "UTC";
});

test("the demo snapshot's pill says Demo data, fresh or stale", () => {
  const pill: StatusPill = { tone: "demo", icon: null, words: "Demo data", time: null };
  expect(statusPill({ ...own(), source: "demo" }, new Date(2026, 10, 20))).toEqual(pill);
  expect(statusPill({ ...own(), source: "demo" }, new Date(2026, 11, 12))).toEqual(pill);
});

test("an own snapshot within STALE_AFTER_DAYS is up to date, with its local export time", () => {
  const snapshot = { ...demo, today: "2026-12-12", generatedAt: "2026-12-13T00:30:00Z" };
  expect(statusPill(own(snapshot), new Date(2026, 11, 14))).toEqual({
    tone: "good",
    icon: "check",
    words: "Up to date",
    time: { dateTime: "2026-12-13T00:30:00Z", text: "Dec 12, 4:30 PM" },
  });
});

test("an up-to-date pill whose export time is not a time shows the snapshot's date instead", () => {
  const pill = statusPill(own({ ...demo, generatedAt: "soon" }), new Date(2026, 10, 20));
  expect(pill.time).toEqual({ dateTime: "2026-11-20", text: "Nov 20, 2026" });
});

test("an own snapshot past STALE_AFTER_DAYS says how old it is and its date, never the next UTC day", () => {
  const snapshot = { ...demo, today: "2026-11-20", generatedAt: "2026-11-21T03:00:00Z" };
  expect(statusPill(own(snapshot), new Date(2026, 11, 12, 12))).toEqual({
    tone: "warn",
    icon: "clock",
    words: "22 days old",
    time: { dateTime: "2026-11-20", text: "Nov 20" },
  });
  // At the threshold it is still up to date; a day past it, stale.
  expect(statusPill(own(snapshot), new Date(2026, 11, 4)).tone).toBe("good");
  expect(statusPill(own(snapshot), new Date(2026, 11, 5)).words).toBe("15 days old");
});

const job = demo.jobs[0]!;
const jobs = (rankDates: (string | null)[], deadline: string | null = "2026-12-24") =>
  rankDates.map((rankDate, i) => ({ ...job, id: `j${i}`, rankDate, deadline }));
const item = (days: number): Closing => ({ ...first, days });
const summary = (snapshot: Snapshot) => screenSummary("jobs", snapshot)!.map((p) => (p.strong ? `[${p.text}]` : p.text)).join(" · ");

test("the job matches summary counts none, one and many of each, new today in bold", () => {
  const today = demo.today;
  expect(summary(withClosing({ ...demo, jobs: [] }, [], 7))).toBe("0 scored · [0 new today] · 0 close this week");
  expect(summary(withClosing({ ...demo, jobs: jobs([today]) }, [item(3)], 7))).toBe("1 scored · [1 new today] · 1 closes this week");
  expect(summary(withClosing({ ...demo, jobs: jobs([today, today, "2026-11-19", null]) }, [item(0), item(7), item(2)], 7))).toBe(
    "4 scored · [2 new today] · 3 close this week",
  );
});

test("only a job ranked on the snapshot's day is new, and only what closes within the window counts", () => {
  const snapshot = withClosing({ ...demo, jobs: jobs(["2026-11-19", "2026-11-21", null]) }, [item(-1), item(8), item(7)], 7);
  expect(summary(snapshot)).toBe("3 scored · [0 new today] · 1 closes this week");
});

test("a window that is not a week is worded by its days", () => {
  // The demo's window is 30 days; nothing in it is ranked on its own day.
  expect(summary(demo)).toBe(`${demo.jobs.length} scored · [0 new today] · 3 close within 30 days · 4 list no deadline`);
  expect(summary(withClosing(demo, [item(1)], 1))).toContain("1 closes within 1 day");
});

test("the summary says how many scored jobs list no deadline, singular for one, and leaves it out when none does", () => {
  const listed = jobs([null, null, null]);
  expect(summary(withClosing({ ...demo, jobs: listed }, [], 7))).toBe("3 scored · [0 new today] · 0 close this week");
  expect(summary(withClosing({ ...demo, jobs: [...listed, ...jobs([null], null)] }, [], 7))).toBe(
    "4 scored · [0 new today] · 0 close this week · 1 lists no deadline",
  );
  expect(summary(withClosing({ ...demo, jobs: jobs([null, null], null) }, [], 7))).toBe(
    "2 scored · [0 new today] · 0 close this week · 2 list no deadline",
  );
});

test("no screen but the job matches has a summary yet", () => {
  for (const { key } of SCREENS) expect({ key, has: screenSummary(key, demo) !== null }).toEqual({ key, has: key === "jobs" });
});

test("the job matches summary counts scored matches only: added jobs a rule ruled out or not scored yet, and skipped or expired folder jobs, aren't", () => {
  const added = fixture("added-jobs-snapshot.json");
  expect(added.jobs.length).toBe(11);
  expect(summary(added)).toStartWith("6 scored · ");
  expect(summary(demo)).toStartWith(`${demo.jobs.length} scored · `);
});
