import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Snapshot } from "../shared/snapshot";
import { closingHeading, closingWithinWindow, daysLeftText } from "./closingWindow";
import { filterAndSortJobs, NO_FILTERS } from "./filterAndSortJobs";
import { payChip, targetsText } from "./pay";
import { noReportText, REPORTS, type ReportKey, type ReportsBox, reportFor } from "./reportText";
import { Reports } from "./Reports";
import { comparedCompanies, NOT_FOUND } from "./researchText";
import { safeLink } from "../shared/safeLink";
import { keywordSearch, searchHeading } from "./keywordSearch";
import { absentWord, fixture, sharedWord, showsRawCode } from "./testHelpers";

const demo = fixture("demo-snapshot.json");
const hostile = fixture("hostile-snapshot.json");
const render = (snapshot: Snapshot, query: string) =>
  renderToStaticMarkup(createElement(Reports, { snapshot, box: { query }, onBoxChange: () => {} }));
const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;");
const nameOf = (key: ReportKey) => REPORTS.find((r) => r.key === key)!.name;
// The class of the section each report renders, so a test can tell they are not shown together.
const SECTION: Record<ReportKey, string> = { benefits: "benefits", pay: "payranking", deadlines: "closing" };
// The markup after the chips: the report itself.
const body = (html: string) => html.split("</div>").slice(2).join("</div>");

/** What each report shows for a snapshot, worked out from the snapshot through the same owners the screen uses. */
function expectReport(html: string, key: ReportKey, s: Snapshot) {
  const shown = body(html);
  switch (key) {
    case "benefits": {
      expect(shown).toContain('<section class="benefits"');
      const companies = comparedCompanies(s.research);
      expect(companies.length).toBeGreaterThan(0);
      for (const c of companies) expect(shown).toContain(`<th scope="col">${esc(c.company)}</th>`);
      const empty = companies.some((c) => Object.values(c.benefits.items).some((i) => i.value.trim() === ""));
      if (empty) expect(shown).toContain(NOT_FOUND);
      break;
    }
    case "pay": {
      expect(shown).toContain(esc(targetsText(s.targets)));
      const ranked = filterAndSortJobs(s.jobs, { ...NO_FILTERS, sort: "pay" });
      expect(ranked.length).toBeGreaterThan(0);
      let at = 0;
      for (const { job } of ranked) {
        const chip = payChip(job.pay, s.targets);
        const card = `<span class="company">${esc(job.company)}</span><span class="title">${esc(job.title)}</span>`;
        const next = shown.indexOf(card, at);
        expect(next).toBeGreaterThanOrEqual(at);
        const chipText = chip.label ? `${chip.text} · ${chip.label}` : chip.text;
        expect(shown.slice(next)).toContain(`<span class="paychip ${chip.tone}">${esc(chipText)}</span>`);
        at = next + card.length;
      }
      expect(showsRawCode(html)).toBe(false);
      break;
    }
    case "deadlines": {
      expect(shown).toContain(closingHeading(s.thresholds.closingWindowDays));
      const rows = closingWithinWindow(s);
      expect(rows.length).toBeGreaterThan(0);
      for (const { item } of rows) {
        expect(shown).toContain(`<span class="company">${esc(item.company)}</span>`);
        expect(shown).toContain(daysLeftText(item.days));
      }
      break;
    }
    default:
      key satisfies never;
  }
  for (const other of REPORTS.filter((r) => r.key !== key)) expect(shown).not.toContain(`<section class="${SECTION[other.key]}"`);
}

for (const [label, snapshot] of [["demo", demo], ["hostile", hostile]] as const) {
  test(`with the ${label} fixture, each chip's report name in the box shows that report and presses only its chip`, () => {
    for (const r of REPORTS) {
      const html = render(snapshot, r.name);
      expectReport(html, r.key, snapshot);
      expect(html).toContain(`<button type="button" class="chip" aria-pressed="true">${esc(r.name)}</button>`);
      expect(html.split('aria-pressed="true"').length - 1).toBe(1);
    }
  });
}

// The screen called as a plain function (its own markup has no hooks), with every box it hands on recorded.
function handlers() {
  const boxes: ReportsBox[] = [];
  const tree = Reports({ snapshot: demo, box: { query: "" }, onBoxChange: (next) => boxes.push(next) });
  const [controls, suggestions] = tree.props.children;
  const input = controls.props.children.props.children[1];
  return { boxes, input, chips: suggestions.props.children as { props: { onClick(): void } }[] };
}

test("pressing a chip puts a question in the box that shows that chip's report", () => {
  const { boxes, chips } = handlers();
  chips.forEach((chip) => chip.props.onClick());
  expect(boxes.map((b) => reportFor(b.query))).toEqual(REPORTS.map((r) => r.key));
});

test("typing in the box hands the typed text on as the box", () => {
  const { boxes, input } = handlers();
  input.props.onChange({ target: { value: "When is it due?" } });
  expect(boxes).toEqual([{ query: "When is it due?" }]);
});

test("an unmatched question or an empty box says so and lists every report, and presses no chip", () => {
  for (const query of ["", `Which ${absentWord(demo)} replied?`]) {
    const html = render(demo, query);
    const shown = body(html);
    expect(shown).toContain(esc(noReportText(query)));
    for (const r of REPORTS) expect(shown).toContain(`<li>${esc(r.name)}: ask about ${r.keywords.join(", ")}</li>`);
    expect(html).not.toContain('aria-pressed="true"');
    expect(html).not.toContain('class="benefits"');
    expect(html).not.toContain('class="search-results"');
  }
});

/** The search's results as the screen must show them: worked out by keywordSearch, each string escaped. */
function expectResults(html: string, s: Snapshot, query: string) {
  const shown = body(html);
  const groups = keywordSearch(s, query);
  expect(groups.length).toBeGreaterThan(0);
  expect(shown).toContain(`<section class="search-results"`);
  expect(shown).toContain(esc(searchHeading(query)));
  expect(shown).not.toContain("Available reports:");
  expect(html).not.toContain('aria-pressed="true"');
  let at = 0;
  for (const g of groups) {
    at = shown.indexOf(`>${esc(g.heading)}</h3>`, at);
    expect(at).toBeGreaterThan(-1);
    for (const hit of g.hits) {
      at = shown.indexOf(`<span class="title">${esc(hit.label)}</span>`, at);
      expect(at).toBeGreaterThan(-1);
      for (const f of hit.fields) expect(shown.slice(at)).toContain(`<li>${esc(f.label)}: ${esc(f.text)}</li>`);
    }
  }
}

test("with the demo fixture, a question naming no report but found in the data shows the results under each kind", () => {
  const query = sharedWord(demo).toUpperCase();
  expect(reportFor(query)).toBeNull();
  const html = render(demo, query);
  expectResults(html, demo, query);
  for (const heading of ["Research", "Job matches", "Applications"]) expect(html).toContain(`>${heading}</h3>`);
});

test("a question found nowhere says the snapshot was searched, and lists every report", () => {
  const query = absentWord(demo);
  const shown = body(render(demo, query));
  expect(shown).toContain(`Nothing in your snapshot matches “${query}”.`);
  for (const r of REPORTS) expect(shown).toContain(`<li>${esc(r.name)}: ask about ${r.keywords.join(", ")}</li>`);
});

test("a report keyword the search would also find still opens its report", () => {
  for (const r of REPORTS)
    for (const keyword of r.keywords.filter((k) => keywordSearch(demo, k).length > 0)) {
      expect(reportFor(keyword)).toBe(r.key);
      const html = render(demo, keyword);
      expectReport(html, r.key, demo);
      expect(html).not.toContain('class="search-results"');
    }
  expect(REPORTS.some((r) => r.keywords.some((k) => keywordSearch(demo, k).length > 0))).toBe(true);
});

test("markup in the hostile fixture found by a search shows as text, with no links", () => {
  const query = "<svg";
  expect(reportFor(query)).toBeNull();
  const html = render(hostile, query);
  expectResults(html, hostile, query);
  for (const tag of ["<script", "<svg", "<iframe", "<img", "<b "]) expect(html).not.toContain(tag);
  expect(html).not.toContain("<a ");
  expect(html).not.toContain(`href="`);
});

test("markup typed into the box shows as text in the box and in the no-match line", () => {
  const typed = "<img src=x onerror=alert(1)>";
  const html = render(demo, typed);
  expect(html).toContain(`value="${esc(typed)}"`);
  expect(html).toContain(esc(noReportText(typed)));
  expect(html).not.toContain("<img");
});

test("the hostile fixture shows as text under every report, and every link is one safeLink allows", () => {
  const urls = [
    ...hostile.jobs.map((j) => j.url),
    ...hostile.closingSoon.items.map((i) => i.url),
    ...comparedCompanies(hostile.research).flatMap((c) => Object.values(c.benefits.items).map((i) => i.url)),
  ];
  const allowed = new Set(urls.map((u) => safeLink(u)).filter((h) => h !== null).map(esc));
  for (const r of REPORTS) {
    const html = render(hostile, r.name);
    for (const tag of ["<script", "<svg", "<iframe", "<img", "<b "]) expect(html).not.toContain(tag);
    expect(html).not.toMatch(/href="\s*javascript/i);
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!);
    for (const href of hrefs) expect(allowed.has(href)).toBe(true);
  }
  expect(render(hostile, nameOf("deadlines"))).toContain(esc(hostile.closingSoon.items[0]!.company));
});
