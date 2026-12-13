import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Company } from "../shared/snapshot";
import { BenefitsComparison } from "./BenefitsComparison";
import { formatSnapshotDate } from "./formatSnapshotDate";
import { BASIS_LABELS, BENEFIT_ROWS, comparedCompanies, NO_BENEFITS, NOT_FOUND } from "./researchText";
import { safeLink } from "../shared/safeLink";
import { fixture } from "./testHelpers";

const render = (research: Company[]) => renderToStaticMarkup(createElement(BenefitsComparison, { research }));
const demo = fixture("demo-snapshot.json");
// React's escaping of text, so expected strings can be built from the fixture.
const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;");
const count = (html: string, part: string) => html.split(part).length - 1;
const items = (research: Company[]) => comparedCompanies(research).flatMap((c) => Object.values(c.benefits.items));
// The demo with its first company's benefits taken away: the table follows the data, not a fixed list.
const fewer: Company[] = [{ ...demo.research[0]!, benefits: null }, ...demo.research.slice(1)];

test("one column per company with benefits and one row per benefit item, inside a focusable scrolling box", () => {
  for (const research of [demo.research, fewer]) {
    const html = render(research);
    const companies = comparedCompanies(research);
    expect(companies.length).toBeGreaterThan(0);
    expect(count(html, '<th scope="col">')).toBe(companies.length);
    for (const c of companies) expect(html).toContain(`<th scope="col">${esc(c.company)}</th>`);
    expect(count(html, '<th scope="row">')).toBe(BENEFIT_ROWS.length);
    for (const { label } of BENEFIT_ROWS) expect(html).toContain(`<th scope="row">${label}</th>`);
    expect(count(html.split("<tbody>")[1]!, "<td>")).toBe(BENEFIT_ROWS.length * companies.length);
    expect(html).toMatch(/<div class="tablewrap" tabindex="0" role="region" aria-labelledby="[^"]+"><table>/);
  }
  expect(render(fewer)).not.toContain(esc(demo.research[0]!.company));
});

test("an empty value says Not found, and every value names its basis", () => {
  for (const research of [demo.research, fewer]) {
    const html = render(research);
    const empty = items(research).filter((item) => item.value.trim() === "").length;
    expect(count(html, NOT_FOUND)).toBe(empty);
    expect(count(html, '<span class="bsrc">')).toBe(items(research).length);
    for (const item of items(research)) {
      if (item.value.trim() !== "") expect(html).toContain(`<td>${esc(item.value)}<span class="bsrc">`);
    }
  }
  // The demo's two empty values.
  expect(count(render(demo.research), NOT_FOUND)).toBe(2);
});

test("a basis with a web address is a link to it; one without is plain text", () => {
  const html = render(demo.research);
  const linked = items(demo.research).filter((item) => safeLink(item.url) !== null);
  expect(linked.length).toBeGreaterThan(0);
  expect(count(html, "<a ")).toBe(linked.length);
  for (const item of linked) {
    expect(html).toContain(`<a href="${item.url}" target="_blank" rel="noopener noreferrer">${BASIS_LABELS[item.basis]}</a>`);
  }
  for (const item of items(demo.research).filter((i) => i.url === null)) {
    expect(html).toContain(`<span class="bsrc">${BASIS_LABELS[item.basis]}</span>`);
  }
});

test("each company's date checked, region, notes and questions for the recruiter are shown with its benefits", () => {
  const html = render(demo.research);
  const rows = html.split('<div class="benefitrows">')[1]!;
  for (const c of comparedCompanies(demo.research)) {
    const b = c.benefits;
    expect(rows).toContain(`<summary>${esc(c.company)}</summary>`);
    expect(rows).toContain(`<time dateTime="${b.checkedDate}">${formatSnapshotDate(b.checkedDate!)}</time>`);
    expect(rows).toContain(`Region: ${esc(b.region!)}`);
    if (b.notes !== "") expect(rows).toContain(`Notes: ${esc(b.notes)}`);
    for (const ask of b.askRecruiter) expect(rows).toContain(`<li>${esc(ask)}</li>`);
  }
});

test("missing details say so, and no benefits at all says so instead of an empty table", () => {
  const c = comparedCompanies(demo.research)[0]!;
  const bare = { ...c, benefits: { ...c.benefits, checkedDate: null, region: null, notes: "", askRecruiter: [] } };
  const html = render([bare]);
  expect(html).toContain("Checked Not in the snapshot");
  expect(html).toContain("Region: Not in the snapshot");
  expect(html).not.toContain("Notes:");
  expect(html).toContain("<h4>Ask the recruiter</h4><p>None listed</p>");
  const none = render(demo.research.map((r) => ({ ...r, benefits: null })));
  expect(none).toContain(NO_BENEFITS);
  expect(none).not.toContain("<table");
});

test("the comparison has no sort or other control", () => {
  const html = render(demo.research);
  for (const tag of ["<select", "<button", "<input"]) expect(html).not.toContain(tag);
});
