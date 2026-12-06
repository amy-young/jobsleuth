import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Snapshot } from "../shared/snapshot";
import { Applications } from "./Applications";
import { dateLabel, NO_APPLICATIONS, stageText, trackerFitText } from "./applicationText";
import { APP_SORTS, type AppFilters, filterAndSortApplications, NO_APP_FILTERS, noApplicationsMatchText } from "./filterAndSortApplications";
import { formatSnapshotDate } from "./formatSnapshotDate";
import { fixture } from "./testHelpers";

const render = (snapshot: Snapshot, filters: Partial<AppFilters> = {}) =>
  renderToStaticMarkup(
    createElement(Applications, { snapshot, filters: { ...NO_APP_FILTERS, ...filters }, onFiltersChange: () => {} }),
  );
const demo = fixture("demo-snapshot.json");

// One application's markup: its list item, found by its position on screen.
const entry = (html: string, index: number) => html.split('<li class="app">')[index + 1]!.split("</li>")[0]!;
const shownCompanies = (html: string) => [...html.matchAll(/<span class="company">([^<]*)<\/span>/g)].map((m) => m[1]);

test("every application shows its company, role, stage, tracker fit and dates, most recent first", () => {
  const html = render(demo);
  expect(demo.applications.length).toBeGreaterThan(0);
  filterAndSortApplications(demo.applications, NO_APP_FILTERS).forEach((app, i) => {
    const li = entry(html, i);
    expect(li).toContain(`<span class="company">${app.company.replace("&", "&amp;")}</span>`);
    expect(li).toContain(`<span class="title">${app.role}</span>`);
    expect(li).toContain(`<span class="pill">${stageText(app)}</span>`);
    expect(li).toContain(`<span class="trackerfit">${trackerFitText(app.fit)}</span>`);
    expect(li).toContain(`${dateLabel(app)} <time dateTime="${app.date}">${formatSnapshotDate(app.date!)}</time>`);
    if (app.deadline === null) expect(li).not.toContain("Deadline");
    else expect(li).toContain(`Deadline <time dateTime="${app.deadline}">${formatSnapshotDate(app.deadline)}</time>`);
  });
  expect(demo.applications.some((app) => app.deadline !== null)).toBe(true);
});

test("an application with no date says so", () => {
  const html = render({ ...demo, applications: [{ ...demo.applications[0]!, date: null }] });
  expect(html).toContain(`${dateLabel(demo.applications[0]!)}, no date`);
  expect(html).not.toContain("<time");
});

test("the tracker fit looks and reads unlike the match card's score chip", () => {
  const html = render(demo);
  expect(html).not.toContain('class="score');
  expect(html).not.toMatch(/>\d+ fit</);
});

test("the search and sort sit above the list, each inside its visible label, with the sorts in order", () => {
  const html = render(demo, { sort: "deadline" });
  expect(html.indexOf('<div class="controls">')).toBeLessThan(html.indexOf('<ul class="apps">'));
  expect(html).toMatch(/<label class="search"><span>Search<\/span><input type="search"[^>]*\/><\/label>/);
  expect(html).toMatch(/<label class="sort"><span>Sort by<\/span><select>.*<\/select><\/label>/);
  const options = [...html.matchAll(/<option value="(\w+)"( selected="")?>([^<]*)<\/option>/g)];
  expect(options.map((m) => [m[1], m[3]])).toEqual(APP_SORTS.map(({ key, label }) => [key, label]));
  expect(options.filter((m) => m[2]).map((m) => m[1])).toEqual(["deadline"]);
});

test("a search and a sort narrow and reorder the cards, and the search box shows the query", () => {
  const html = render(demo, { query: "ai", sort: "fit" });
  expect(html).toContain('value="ai"');
  expect(shownCompanies(html)).toEqual(["Northwind Analytics", "Larkspur Health AI", "Quillmark"]);
});

test("a search that matches nothing says so and offers to clear it, never a blank list", () => {
  const html = render(demo, { query: "zebra" });
  expect(html).toContain(`<div class="notice" role="status"><p>${noApplicationsMatchText({ ...NO_APP_FILTERS, query: "zebra" })}</p>`);
  expect(html).toContain('<button type="button" class="clear">Clear search</button>');
  expect(html).not.toContain('class="apps"');
});

test("an empty applications list says there are none, with no search or sort", () => {
  const html = render({ ...demo, applications: [] });
  expect(html).toBe(`<p class="notice" role="status">${NO_APPLICATIONS}</p>`);
});

test("markup in an application's text shows as text", () => {
  const html = render(fixture("hostile-snapshot.json"));
  expect(html).toContain("&lt;svg onload=alert(1)&gt;");
  expect(html).toContain("&lt;iframe src=javascript:alert(1)&gt;&lt;/iframe&gt;");
  expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  expect(html).not.toContain("<svg");
  expect(html).not.toContain("<script");
  expect(html).not.toContain("<iframe");
  expect(html).not.toContain("<a ");
});

test("markup in the search box and in a no-match notice shows as text", () => {
  const hostile = fixture("hostile-snapshot.json");
  for (const query of ["<svg onload", "<script>alert(1)</script> nothing"]) {
    const html = render(hostile, { query });
    expect(html).toContain(`value="${query.replaceAll("<", "&lt;").replaceAll(">", "&gt;")}"`);
    expect(html).not.toContain("<svg");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<iframe");
  }
  expect(render(hostile, { query: "<script>alert(1)</script> nothing" })).toContain("No applications for “&lt;script&gt;");
});
