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
