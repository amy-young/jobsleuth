import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Snapshot, SnapshotAnswer } from "../shared/snapshot";
import { SnapshotScreen } from "./App";
import { formatSnapshotDate } from "./formatSnapshotDate";

const fixture = (name: string) => JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures", name), "utf8")) as Snapshot;
const render = (answer: SnapshotAnswer) => renderToStaticMarkup(createElement(SnapshotScreen, answer));

test("the job matches show in the JobSleuth frame: mark, name, toggle, screen name, snapshot date, demo label", () => {
  const html = render({ source: "demo", snapshot: fixture("demo-snapshot.json") });
  expect(html).toContain('class="mark"');
  expect(html).toContain("JobSleuth");
  expect(html).toContain('<button id="theme" type="button" aria-pressed="false">');
  expect(html).toContain("<h1>Job matches</h1>");
  expect(html).toContain('<time dateTime="2026-11-20T00:00:00Z">Nov 20, 2026</time>');
  expect(html).toContain("Demo data");
  expect(html).toContain("Northwind Analytics");
});

test("an own snapshot shows no demo label, and its markup shows as text", () => {
  const html = render({ source: "own", snapshot: fixture("hostile-snapshot.json") });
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

test("the snapshot date is short and in UTC, and shown as given when it is not a date", () => {
  expect(formatSnapshotDate("2026-11-20T23:30:00Z")).toBe("Nov 20, 2026");
  expect(formatSnapshotDate("not a date")).toBe("not a date");
});
