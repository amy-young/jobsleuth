import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Closing, Snapshot } from "../shared/snapshot";
import { Applications } from "./Applications";
import { dateLabel, NO_APPLICATIONS, stageText, trackerFitText } from "./applicationText";
import {
  closingHeading,
  closingSourceText,
  closingWithinWindow,
  daysLeftText,
  MISSING_APPLICATION,
  noneClosingText,
} from "./closingWindow";
import { formatSnapshotDate } from "./formatSnapshotDate";
import { safeLink } from "./safeLink";
import { fixture, orphan, withClosing } from "./testHelpers";

const render = (snapshot: Snapshot) => renderToStaticMarkup(createElement(Applications, { snapshot }));
const demo = fixture("demo-snapshot.json");

// One application's markup: its list item, found by its id's position in snapshot order.
const entry = (html: string, index: number) => html.split('<li class="app">')[index + 1]!.split("</li>")[0]!;
// The closing-soon items' markup, in the order they render.
const closings = (html: string) => html.split('<li class="closing-item">').slice(1).map((li) => li.split("</li>")[0]!);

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
  expect(entry(html, 0)).not.toContain("<time");
});

test("the tracker fit looks and reads unlike the match card's score chip", () => {
  const html = render(demo);
  expect(html).not.toContain('class="score');
  expect(html).not.toMatch(/>\d+ fit</);
});

test("an empty applications list says there are none, below the closing-soon section", () => {
  const html = render({ ...demo, applications: [] });
  expect(html).toContain(`<p class="notice" role="status">${NO_APPLICATIONS}</p>`);
  expect(html).toContain('<section class="closing"');
  expect(html).not.toContain('class="apps"');
});

test("the demo's deadlines within its closing window show soonest first, with days left and where each comes from", () => {
  const html = render(demo);
  expect(html).toContain(`<h2 id="closing-heading">${closingHeading(demo.thresholds.closingWindowDays)}</h2>`);
  const rows = closingWithinWindow(demo);
  expect(rows.map((row) => row.item.company)).toEqual(["Bluefin Robotics", "Quillmark", "Orchard Labs"]);
  const items = closings(html);
  expect(items.length).toBe(rows.length);
  rows.forEach(({ item }, i) => {
    const li = items[i]!;
    expect(li).toContain(`<span class="company">${item.company}</span>`);
    expect(li).toContain(`<span class="title">${item.title}</span>`);
    expect(li).toContain(`Deadline <time dateTime="${item.deadline}">${formatSnapshotDate(item.deadline)}</time>`);
    expect(li).toContain(`<span class="daysleft">${daysLeftText(item.days)}</span>`);
    expect(li).toContain(`<span class="source">${closingSourceText(rows[i]!)}</span>`);
    expect(li).toContain(`<a href="${item.url}" target="_blank" rel="noopener noreferrer">View posting</a>`);
  });
  expect(items[1]).toContain(stageText(rows[1]!.application!));
  expect(items[0]).toContain("Ranked match, not applied");
});

test("only items within the snapshot's window show, and an orphan tracker item says its application is missing", () => {
  const [bluefin, quillmark, orchard] = demo.closingSoon.items as [Closing, Closing, Closing];
  const items = closings(render(withClosing(demo, [orchard, quillmark, orphan, bluefin], quillmark.days)));
  expect(items.map((li) => li.split('<span class="company">')[1]!.split("</span>")[0])).toEqual([
    bluefin.company,
    orphan.company,
    quillmark.company,
  ]);
  const shown = items[1]!;
  expect(shown).toContain(`<span class="title">${orphan.title}</span>`);
  expect(shown).toContain(`<time dateTime="${orphan.deadline}">${formatSnapshotDate(orphan.deadline)}</time>`);
  expect(shown).toContain(`<span class="source">${MISSING_APPLICATION}</span>`);
  expect(shown).toContain("No posting link");
});

test("when nothing is within the window the section says so, naming the snapshot's window", () => {
  const snapshot = withClosing(demo, []);
  const html = render(snapshot);
  const text = noneClosingText(snapshot.thresholds.closingWindowDays).replace("'", "&#x27;");
  expect(html).toContain(`<p class="notice" role="status">${text}</p>`);
  expect(html).not.toContain('class="closings"');
});

test("markup in the applications and closing-soon text shows as text, and only http links are links", () => {
  const hostile = fixture("hostile-snapshot.json");
  const html = render(hostile);
  expect(html).toContain("&lt;svg onload=alert(1)&gt;");
  expect(html).toContain("&lt;iframe src=javascript:alert(1)&gt;&lt;/iframe&gt;");
  expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  expect(html).not.toContain("<svg");
  expect(html).not.toContain("<script");
  expect(html).not.toContain("<iframe");
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<b ");
  const linked = closingWithinWindow(hostile).filter(({ item }) => safeLink(item.url) !== null);
  expect(linked.length).toBe(1);
  expect(html.split("<a ").length - 1).toBe(linked.length);
  expect(html).toContain("Posting link (not a web address):  JavaScript:alert(document.cookie)");
  expect(html).toContain("Posting link (not a web address): &lt;a href=&quot;javascript:alert(1)&quot;&gt;click&lt;/a&gt;");
});
