import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SnapshotAnswer } from "../shared/snapshot";
import { SnapshotScreen } from "./App";
import { formatSnapshotDate } from "./formatSnapshotDate";
import { fixture, staleAfter } from "./testHelpers";

// A fixed "now" on the demo snapshot's own day, so these tests never depend on the real clock.
const render = (answer: SnapshotAnswer) =>
  renderToStaticMarkup(createElement(SnapshotScreen, { ...answer, now: new Date(2026, 10, 20) }));

test("the job matches show in the JobSleuth frame: mark, name, toggle, screen name, snapshot date, demo label", () => {
  const html = render({ source: "demo", staleAfter, snapshot: fixture("demo-snapshot.json") });
  expect(html).toContain('class="mark"');
  expect(html).toContain("JobSleuth");
  expect(html).toContain('<button id="theme" type="button" aria-pressed="false">');
  expect(html).toContain("<h1>Job matches</h1>");
  expect(html).toContain('<time dateTime="2026-11-20T00:00:00Z">Nov 20, 2026</time>');
  expect(html).toContain("Demo data");
  expect(html).toContain("Northwind Analytics");
});

test("an own snapshot shows no demo label, and markup in its date shows as text", () => {
  // The list's own hostile check is in JobMatches.test.ts; this covers what the frame renders.
  const html = render({ source: "own", staleAfter, snapshot: { ...fixture("demo-snapshot.json"), generatedAt: "<img src=x onerror=alert(1)>" } });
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

test("the snapshot date is short and in UTC whatever the local zone, and shown as given when it is not a date", () => {
  // bun test runs in UTC; west of it, midnight UTC is still the day before locally.
  const saved = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
  try {
    expect(formatSnapshotDate("2026-11-20T00:00:00Z")).toBe("Nov 20, 2026");
  } finally {
    process.env.TZ = saved ?? "UTC";
  }
  expect(formatSnapshotDate("not a date")).toBe("not a date");
});
