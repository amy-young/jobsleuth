import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SnapshotAnswer } from "../shared/snapshot";
import { SnapshotScreen } from "./App";
import { formatSnapshotDate } from "./formatSnapshotDate";
import type { ScreenKey } from "./screens";
import { fixture, staleAfter } from "./testHelpers";

// A fixed "now" on the demo snapshot's own day, so these tests never depend on the real clock.
const render = (answer: SnapshotAnswer, screen?: ScreenKey) =>
  renderToStaticMarkup(createElement(SnapshotScreen, { ...answer, screen, now: new Date(2026, 10, 20) }));

test("the job matches show in the JobSleuth frame: mark, name, toggle, screen name, snapshot date, demo label", () => {
  const html = render({ source: "demo", staleAfter, snapshot: fixture("demo-snapshot.json") });
  expect(html).toContain('class="mark"');
  expect(html).toContain("JobSleuth");
  expect(html).toContain('<button id="theme" type="button" aria-pressed="false">');
  expect(html).toContain("<h1>Job matches</h1>");
  expect(html).toContain('<time dateTime="2026-11-20">Nov 20, 2026</time>');
  expect(html).toContain("Demo data");
  expect(html).toContain("Northwind Analytics");
});

test("an own snapshot shows no demo label, and markup in its date shows as text", () => {
  // The list's own hostile check is in JobMatches.test.ts; this covers what the frame renders.
  const html = render({ source: "own", staleAfter, snapshot: { ...fixture("demo-snapshot.json"), today: "<img src=x onerror=alert(1)>" } });
  expect(html).not.toContain("Demo data");
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<script");
});

test("a problem shows in the frame with no screen header", () => {
  const html = render({ problem: "Snapshot file not found.", path: "/home/someone/snapshot.json" });
  expect(html).toContain("JobSleuth");
  expect(html).not.toContain("<header>");
});

test("the snapshot's today shows as the same calendar day whatever the local zone, and as given when it is not a date", () => {
  // bun test runs in UTC; west of it, midnight UTC is still the day before locally.
  const saved = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
  try {
    expect(formatSnapshotDate("2026-11-20")).toBe("Nov 20, 2026");
  } finally {
    process.env.TZ = saved ?? "UTC";
  }
  expect(formatSnapshotDate("not a date")).toBe("not a date");
});

test("the header and the out-of-date notice show the same date when generatedAt is on the next UTC day", () => {
  // Exported at 7 pm Pacific on Nov 20: generatedAt is already Nov 21 in UTC, but the snapshot's today is Nov 20.
  const snapshot = { ...fixture("demo-snapshot.json"), generatedAt: "2026-11-21T03:00:00Z", today: "2026-11-20" };
  const saved = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
  try {
    const html = renderToStaticMarkup(
      createElement(SnapshotScreen, { source: "own", staleAfter, snapshot, now: new Date(2026, 11, 5, 12) }),
    );
    expect(html).toContain('Snapshot <time dateTime="2026-11-20">Nov 20, 2026</time>');
    expect(html).toContain('This snapshot is from <time dateTime="2026-11-20">Nov 20, 2026</time>');
    expect(html).not.toContain("Nov 21");
  } finally {
    process.env.TZ = saved ?? "UTC";
  }
});

// The nav's buttons, each with whether it is marked current.
const navItems = (html: string) =>
  [...(html.match(/<nav aria-label="Screens">(.*?)<\/nav>/)?.[1] ?? "").matchAll(/<button type="button"( aria-current="page")?>([^<]*)<\/button>/g)]
    .map((m) => ({ name: m[2], current: m[1] !== undefined }));

test("the sidebar's nav lists every screen and marks the current one, which the header names", () => {
  const demo = fixture("demo-snapshot.json");
  const jobs = render({ source: "demo", staleAfter, snapshot: demo });
  expect(navItems(jobs)).toEqual([
    { name: "Overview", current: false },
    { name: "Job matches", current: true },
    { name: "Applications", current: false },
    { name: "Research", current: false },
    { name: "Reports", current: false },
    { name: "Runs", current: false },
  ]);
  expect(jobs).toContain("<h1>Job matches</h1>");
  expect(jobs).not.toContain('aria-current="false"');

  // A week past the snapshot's day, so the out-of-date notice shows on this screen too.
  const apps = renderToStaticMarkup(
    createElement(SnapshotScreen, { source: "demo", staleAfter: { days: 1, invalid: null }, snapshot: demo, screen: "applications", now: new Date(2026, 10, 27) }),
  );
  expect(navItems(apps)).toEqual([
    { name: "Overview", current: false },
    { name: "Job matches", current: false },
    { name: "Applications", current: true },
    { name: "Research", current: false },
    { name: "Reports", current: false },
    { name: "Runs", current: false },
  ]);
  expect(apps).toContain("<h1>Applications</h1>");
  expect(apps).toContain('Snapshot <time dateTime="2026-11-20">Nov 20, 2026</time>');
  expect(apps).toContain("Demo data");
  expect(apps).toContain("This snapshot is from");

  const research = render({ source: "demo", staleAfter, snapshot: demo }, "research");
  expect(navItems(research).filter((item) => item.current)).toEqual([{ name: "Research", current: true }]);
  expect(research).toContain("<h1>Research</h1>");

  const reports = render({ source: "demo", staleAfter, snapshot: demo }, "reports");
  expect(navItems(reports).filter((item) => item.current)).toEqual([{ name: "Reports", current: true }]);
  expect(reports).toContain("<h1>Reports</h1>");

  const overview = render({ source: "demo", staleAfter, snapshot: demo }, "overview");
  expect(navItems(overview).filter((item) => item.current)).toEqual([{ name: "Overview", current: true }]);
  expect(overview).toContain("<h1>Overview</h1>");
  expect(overview).toContain('<ul class="metrics">');

  const history = render({ source: "demo", staleAfter, snapshot: demo }, "runs");
  expect(navItems(history).filter((item) => item.current)).toEqual([{ name: "Runs", current: true }]);
  expect(history).toContain("<h1>Runs</h1>");
  expect(history).toContain("<h2>Last 20 runs, newest first</h2>");
});
