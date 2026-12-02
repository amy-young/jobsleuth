import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { LoadedSnapshot, Snapshot } from "../shared/snapshot";
import { JobMatches } from "./JobMatches";

const fixture = (name: string) => JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures", name), "utf8")) as Snapshot;
const render = (loaded: LoadedSnapshot) => renderToStaticMarkup(createElement(JobMatches, loaded));
const demo = fixture("demo-snapshot.json");

test("demo data says so and lists the jobs by fit, highest first, whatever the snapshot order", () => {
  // The demo file is already in fit order; reversed, the screen has to do the ranking.
  const html = render({ source: "demo", snapshot: { ...demo, jobs: [...demo.jobs].reverse() } });
  expect(html).toContain("Demo data");
  const positions = ["AI Enablement Lead", "Deployment Strategist", "AI Operations Program Manager",
    "Product Marketing Manager, AI", "Senior UX Researcher, AI Products", "Consumer Insights Manager"].map((t) => html.indexOf(t));
  expect(positions.every((p) => p >= 0)).toBe(true);
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
});

test("each job shows title, company, fit score and the pay verdict as given", () => {
  const html = render({ source: "demo", snapshot: demo });
  expect(html).toContain("Northwind Analytics");
  expect(html).toContain("Fit: 84");
  expect(html).toContain("Pay: total_comp_below_floor");
  expect(html).toContain("Pay: not listed");
});

test("an own snapshot shows no demo label, and its markup shows as text", () => {
  const html = render({ source: "own", snapshot: fixture("hostile-snapshot.json") });
  expect(html).not.toContain("Demo data");
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<script");
  expect(html).not.toContain("<a ");
  expect(html).not.toContain('href="javascript:');
});
