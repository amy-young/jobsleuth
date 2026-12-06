import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Snapshot } from "../shared/snapshot";
import { Applications } from "./Applications";
import { dateLabel, NO_APPLICATIONS, stageText, trackerFitText } from "./applicationText";
import { formatSnapshotDate } from "./formatSnapshotDate";
import { fixture } from "./testHelpers";

const render = (snapshot: Snapshot) => renderToStaticMarkup(createElement(Applications, { snapshot }));
const demo = fixture("demo-snapshot.json");

// One application's markup: its list item, found by its id's position in snapshot order.
const entry = (html: string, index: number) => html.split('<li class="app">')[index + 1]!.split("</li>")[0]!;

test("every application shows its company, role, stage, tracker fit and dates, in snapshot order", () => {
  const html = render(demo);
  expect(demo.applications.length).toBeGreaterThan(0);
  demo.applications.forEach((app, i) => {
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

test("an empty applications list says there are none", () => {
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
