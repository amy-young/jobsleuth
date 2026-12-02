import { expect, test } from "bun:test";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadSnapshot } from "../server/snapshot";
import { JobMatches } from "./JobMatches";

const render = (loaded: ReturnType<typeof loadSnapshot>) => renderToStaticMarkup(createElement(JobMatches, loaded));
const demo = loadSnapshot();
const hostile = loadSnapshot(join(import.meta.dir, "../../fixtures/hostile-snapshot.json"));

test("demo data says so and lists the jobs by fit, highest first", () => {
  const html = render(demo);
  expect(html).toContain("Demo data");
  const positions = ["AI Enablement Lead", "Deployment Strategist", "AI Operations Program Manager",
    "Product Marketing Manager, AI", "Senior UX Researcher, AI Products", "Consumer Insights Manager"].map((t) => html.indexOf(t));
  expect(positions.every((p) => p >= 0)).toBe(true);
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
});

test("each job shows title, company, fit score and the pay verdict as given", () => {
  const html = render(demo);
  expect(html).toContain("Northwind Analytics");
  expect(html).toContain("Fit: 84");
  expect(html).toContain("Pay: total_comp_below_floor");
  expect(html).toContain("Pay: not listed");
});

test("an own snapshot shows no demo label, and its markup shows as text", () => {
  const html = render(hostile);
  expect(html).not.toContain("Demo data");
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<script");
  expect(html).not.toContain("<a ");
  expect(html).not.toContain('href="javascript:');
});
