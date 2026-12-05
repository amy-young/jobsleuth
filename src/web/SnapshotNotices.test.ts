import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { LoadedSnapshot, StaleAfter } from "../shared/snapshot";
import { SnapshotScreen } from "./App";
import { fixture, staleAfter } from "./testHelpers";

// The demo snapshot's today is 2026-11-20. "now" is fixed, built as a local date, never the real clock.
const demo = fixture("demo-snapshot.json");
const render = (now: Date, threshold: StaleAfter = staleAfter, loaded: Partial<LoadedSnapshot> = {}) =>
  renderToStaticMarkup(createElement(SnapshotScreen, { source: "demo", snapshot: demo, staleAfter: threshold, ...loaded, now }));
const december = (day: number) => new Date(2026, 11, day, 12);
const STALE = "The data may be out of date.";
const INVALID = "which is not a whole number of days of 1 or more";

test("13 and exactly 14 days old show no notice", () => {
  expect(render(december(3))).not.toContain(STALE);
  expect(render(december(4))).not.toContain(STALE);
});

test("15 days old says the data may be out of date, with the snapshot's date, under the header", () => {
  // generatedAt on another day: the age and the date come from today, never from generatedAt.
  const html = render(december(5), staleAfter, { snapshot: { ...demo, generatedAt: "2026-11-25T03:00:00Z" } });
  expect(html).toContain(
    `This snapshot is from <time dateTime="2026-11-20">Nov 20, 2026</time> (15 days ago). ${STALE}`,
  );
  expect(html.indexOf(STALE)).toBeGreaterThan(html.indexOf("</header>"));
  expect(html.indexOf(STALE)).toBeLessThan(html.indexOf("Northwind Analytics"));
});

test("the threshold comes from the answer: 7 days shows the notice at 8", () => {
  const seven = { days: 7, invalid: null };
  expect(render(new Date(2026, 10, 27, 12), seven)).not.toContain(STALE);
  expect(render(new Date(2026, 10, 28, 12), seven)).toContain("(8 days ago)");
});

test("an invalid value is named whether or not the data is stale", () => {
  const abc = { days: 14, invalid: "abc" };
  for (const now of [new Date(2026, 10, 21, 12), december(5)]) {
    expect(render(now, abc)).toContain(`<code>STALE_AFTER_DAYS</code> is “abc”, ${INVALID}, so 14 is used.`);
  }
  expect(render(december(5))).not.toContain(INVALID);
});

test("an invalid value holding markup shows as text", () => {
  const html = render(december(5), { days: 14, invalid: "<img src=x onerror=alert(1)>" });
  expect(html).toContain("“&lt;img src=x onerror=alert(1)&gt;”");
  expect(html).not.toContain("<img");
});

test("the hostile snapshot, stale, still renders as text", () => {
  const html = render(december(5), staleAfter, { source: "own", snapshot: fixture("hostile-snapshot.json") });
  expect(html).toContain(STALE);
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<script");
});
