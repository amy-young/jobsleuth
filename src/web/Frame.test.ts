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

// The header: everything between <header> and </header>.
const header = (html: string) => html.match(/<header>(.*?)<\/header>/)?.[1] ?? "";
const demoPill = '<span class="statuspill demo"><span>Demo data</span></span>';

test("the job matches show in the JobSleuth frame: mark, name, toggle, and a header with the screen name, its summary, the Demo data pill and the run buttons", () => {
  const html = render({ source: "demo", staleAfter, snapshot: fixture("demo-snapshot.json") });
  expect(html).toContain('class="mark"');
  expect(html).toContain("JobSleuth");
  expect(html).toContain('<button id="theme" type="button" aria-pressed="false">');
  expect(html).toContain("Northwind Analytics");
  const head = header(html);
  expect(head).toStartWith(
    '<div class="headtitle"><h1>Job matches</h1><p class="headsummary"><span>6 scored</span><span> · <strong>0 new today</strong></span><span> · 3 close within 30 days</span><span> · 4 list no deadline</span></p></div>',
  );
  // Name, pill, Find jobs, Score jobs: the order they are read and tabbed through. The demo has one job found but not
  // yet scored and one posting to try again, and fewer than one run scores, so nothing beside it.
  expect(head).toMatch(
    new RegExp(`<div class="headactions">${demoPill}<div class="runbuttons"><button [^>]*>Find jobs</button><button [^>]*>Add a job</button><button [^>]*>Score 2 jobs</button><span [^>]*>Checking…</span></div>`),
  );
  // The run panel and the screen come after the header.
  expect(html.indexOf("</header>")).toBeLessThan(html.indexOf('<div id="view">'));
});

test("an own snapshot's pill says it is up to date, with its export time, or how old it is, each with its icon", () => {
  const demo = fixture("demo-snapshot.json");
  // The export time is local: pin the zone, since another test file may have left one set.
  const saved = process.env.TZ;
  process.env.TZ = "UTC";
  let fresh: string;
  try {
    fresh = header(render({ source: "own", staleAfter, snapshot: { ...demo, generatedAt: "2026-11-20T16:30:00Z" } }));
  } finally {
    process.env.TZ = saved ?? "UTC";
  }
  expect(fresh).toMatch(/<span class="statuspill good"><svg [^>]*aria-hidden="true">.*?<\/svg><span>Up to date · <time dateTime="2026-11-20T16:30:00Z">Nov 20, 4:30 PM<\/time><\/span><\/span>/);
  const stale = header(renderToStaticMarkup(createElement(SnapshotScreen, { source: "own", staleAfter, snapshot: demo, now: new Date(2026, 11, 12) })));
  expect(stale).toMatch(/<span class="statuspill warn"><svg [^>]*aria-hidden="true">.*?<\/svg><span>22 days old · <time dateTime="2026-11-20">Nov 20<\/time><\/span><\/span>/);
  for (const head of [fresh, stale]) expect(head).not.toContain("Demo data");
});

test("markup in an own snapshot's dates shows as text in the header", () => {
  // The list's own hostile check is in JobMatches.test.ts; this covers what the frame renders.
  const hostile = "<img src=x onerror=alert(1)>";
  // An export time that is not a time falls back to the snapshot's today, which is shown as given when it is not a date.
  const html = render({ source: "own", staleAfter, snapshot: { ...fixture("demo-snapshot.json"), today: hostile, generatedAt: hostile } });
  expect(header(html)).toContain(`<span>Up to date · <time dateTime="${hostile.replaceAll("<", "&lt;").replaceAll(">", "&gt;")}">&lt;img src=x onerror=alert(1)&gt;</time>`);
  expect(html).not.toContain("<img");
  const own = render({ source: "own", staleAfter, snapshot: fixture("hostile-snapshot.json") });
  expect(header(own)).toContain("<h1>Job matches</h1>");
  expect(own).not.toContain("<img");
  expect(own).not.toContain("<script");
});

test("a problem shows in the frame with no screen header, and the run buttons above it", () => {
  const html = render({ problem: "Snapshot file not found.", path: "/home/someone/snapshot.json" });
  expect(html).toContain("JobSleuth");
  expect(html).not.toContain("<header>");
  // No usable snapshot, so no count: the button is named by its text alone.
  expect(html).toMatch(/<div id="view"><div class="runbuttons"><button [^>]*>Find jobs<\/button><button [^>]*>Add a job<\/button><button type="button" class="secondary" disabled="" aria-describedby="[^"]*">Score jobs<\/button><span/);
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

test("the header's pill and the out-of-date notice show the same day when generatedAt is on the next UTC day", () => {
  // Exported at 7 pm Pacific on Nov 20: generatedAt is already Nov 21 in UTC, but the snapshot's today is Nov 20.
  const snapshot = { ...fixture("demo-snapshot.json"), generatedAt: "2026-11-21T03:00:00Z", today: "2026-11-20" };
  const saved = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
  try {
    const html = renderToStaticMarkup(
      createElement(SnapshotScreen, { source: "own", staleAfter, snapshot, now: new Date(2026, 11, 5, 12) }),
    );
    expect(html).toContain('15 days old · <time dateTime="2026-11-20">Nov 20</time>');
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
    { name: "Activity", current: false },
    { name: "My profile", current: false },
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
    { name: "Activity", current: false },
    { name: "My profile", current: false },
  ]);
  expect(apps).toContain("<h1>Applications</h1>");
  expect(header(apps)).toContain(demoPill);
  expect(apps).not.toContain("headsummary");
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
  expect(navItems(history).filter((item) => item.current)).toEqual([{ name: "Activity", current: true }]);
  expect(history).toContain("<h1>Activity</h1>");
  expect(history).toContain(`<p class="muted">Newest first</p>`);
});
