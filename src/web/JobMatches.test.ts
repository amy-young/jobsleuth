import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { LoadedSnapshot, PayVerdict } from "../shared/snapshot";
import { clearMatchFilters, type MatchFilters, NO_FILTERS } from "./filterAndSortJobs";
import { focusTarget, JobMatches } from "./JobMatches";
import { PAY_VERDICTS } from "./pay";
import { fixture, showsRawCode, staleAfter } from "./testHelpers";

const render = (loaded: LoadedSnapshot) =>
  renderToStaticMarkup(createElement(JobMatches, { ...loaded, filters: NO_FILTERS, onFiltersChange: () => {} }));
const demo = fixture("demo-snapshot.json");

test("lists the jobs by fit, highest first, whatever the snapshot order", () => {
  // The demo file is already in fit order; reversed, the screen has to do the ranking.
  const html = render({ source: "demo", staleAfter, snapshot: { ...demo, jobs: [...demo.jobs].reverse() } });
  const positions = ["AI Enablement Lead", "Deployment Strategist", "AI Operations Program Manager",
    "Product Marketing Manager, AI", "Senior UX Researcher, AI Products", "Consumer Insights Manager"].map((t) => html.indexOf(t));
  expect(positions.every((p) => p >= 0)).toBe(true);
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
});

// One card's markup: from the start of the card holding this title to its end.
const card = (html: string, title: string) => {
  const at = html.indexOf(title);
  return html.slice(html.lastIndexOf('<button type="button" class="job"', at), html.indexOf("</button>", at));
};

test("every card is a button that opens a dialog, and the one dialog is empty until a card opens it", () => {
  const html = render({ source: "demo", staleAfter, snapshot: demo });
  const buttons = html.match(/<li><button type="button" class="job" aria-haspopup="dialog">/g) ?? [];
  expect(buttons.length).toBe(demo.jobs.length);
  expect(html).not.toContain('<li class="job"');
  expect(html).toContain('</ol><dialog aria-labelledby="detail-title"></dialog>');
  expect(html).toEndWith("</dialog>");
});

test("each match is a card with its rank, company, score chip, title, fit bar and pay chip", () => {
  const html = render({ source: "demo", staleAfter, snapshot: demo });
  expect(html).toContain('</div><ol class="grid">');
  const top = card(html, "AI Enablement Lead");
  for (const part of ["#1", "Northwind Analytics", '<span class="score">84 fit</span>', '<span class="title">AI Enablement Lead</span>',
    'style="width:84%"', '<span class="paychip accent">$185K–$230K · Target</span>']) expect(top).toContain(part);
  expect(card(html, "AI Operations Program Manager")).toContain('<span class="paychip good">');
  expect(card(html, "Consumer Insights Manager")).toContain("#6");
  expect(card(html, "Consumer Insights Manager")).toContain('<span class="paychip warn">$110K–$150K · Total comp, below floor</span>');
  expect(card(html, "Senior UX Researcher, AI Products")).toContain('<span class="paychip plain">No pay listed</span>');
});

test("each card shows its location with the pin icon and a location chip in plain English", () => {
  const html = render({ source: "demo", staleAfter, snapshot: demo });
  const top = card(html, "AI Enablement Lead");
  expect(top).toContain('<span class="place"><span><svg class="ico"');
  expect(top).toContain('</svg>United States</span><span class="flag good">Location OK</span></span>');
  const flagged = demo.jobs.find((job) => job.locationFlag?.category === "office days unstated")!;
  expect(card(html, flagged.title)).toContain('<span class="flag check">Office days unstated</span>');
});

test("every flagged location is a blue check chip, whatever its category", () => {
  const html = render({ source: "demo", staleAfter, snapshot: demo });
  const flagged = demo.jobs.filter((job) => job.locationVerdict === "FLAG");
  expect(flagged.length).toBeGreaterThanOrEqual(2);
  for (const job of flagged) expect(card(html, job.title)).toContain('<span class="flag check">');
  for (const payTone of ["warn", "plain"]) expect(html).not.toContain(`class="flag ${payTone}"`);
});

test("an unchecked location is grey, and a job with no location still renders a full card", () => {
  const [first] = demo.jobs;
  const jobs = [{ ...first!, id: "a", title: "Unchecked", locationVerdict: null, locationFlag: null },
    { ...first!, id: "b", title: "Nowhere", location: null }];
  const html = render({ source: "demo", staleAfter, snapshot: { ...demo, jobs } });
  expect(card(html, "Unchecked")).toContain('<span class="flag none">Location not checked</span>');
  const nowhere = card(html, "Nowhere");
  for (const part of ['<span class="title">Nowhere</span>', '<span class="paychip accent">', "</svg>Location not listed</span>",
    '<span class="flag good">Location OK</span>']) expect(nowhere).toContain(part);
});

test("a match with no score says Not scored and has an empty fit bar", () => {
  const [first] = demo.jobs;
  const html = render({ source: "demo", staleAfter, snapshot: { ...demo, jobs: [{ ...first!, score: null }] } });
  expect(html).toContain('<span class="score none">Not scored</span>');
  expect(html).toContain('style="width:0%"');
  expect(html).not.toContain(" fit<");
});

test("no pay verdict reaches the screen as its raw code", () => {
  const [first] = demo.jobs;
  const jobs = (Object.keys(PAY_VERDICTS) as PayVerdict[]).map((verdict, i) => ({ ...first!, id: `j${i}`, pay: { ...first!.pay!, verdict } }));
  const html = render({ source: "demo", staleAfter, snapshot: { ...demo, jobs } });
  expect(showsRawCode(html)).toBe(false);
  expect(showsRawCode(html.replace("· Below floor", "· below_floor"))).toBe(true);
  expect(showsRawCode(html.replace("· Target", "· target "))).toBe(true);
});

test("no location verdict or raw category reaches the screen", () => {
  const [first] = demo.jobs;
  const jobs = [{ ...first!, id: "a", locationVerdict: "FLAG" as const, locationFlag: { category: "onsite_4_plus_days", reason: null } },
    { ...first!, id: "b", locationVerdict: "PASS" as const }];
  const html = render({ source: "demo", staleAfter, snapshot: { ...demo, jobs } });
  expect(html).toContain("Onsite 4 plus days");
  expect(html).not.toContain("onsite_4_plus_days");
  expect(html).not.toContain(">PASS<");
  expect(html).not.toContain(">FLAG<");
});

test("the fit verdict and the language flag stay off the cards", () => {
  const [first] = demo.jobs;
  const job = { ...first!, verdict: "Strong Fit", languageFlag: { note: "Requires German" } };
  const html = render({ source: "demo", staleAfter, snapshot: { ...demo, jobs: [job] } });
  expect(html).not.toContain("Strong Fit");
  expect(html).not.toContain("Requires German");
  const reasons = demo.jobs.flatMap((j) => (j.locationFlag?.reason ? [j.locationFlag.reason] : []));
  expect(reasons.length).toBeGreaterThan(0);
  const all = render({ source: "demo", staleAfter, snapshot: demo });
  for (const reason of reasons) expect(all).not.toContain(reason);
});

test("markup in a snapshot shows as text", () => {
  const html = render({ source: "own", staleAfter, snapshot: fixture("hostile-snapshot.json") });
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(html).toContain("Bellevue, WA &lt;script&gt;alert(1)&lt;/script&gt;");
  expect(html).toContain("Seattle, WA &lt;svg onload=alert(1)&gt;");
  expect(html).toContain("Heavy travel &lt;b onmouseover=alert(1)&gt;bold&lt;/b&gt;");
  expect(html).not.toContain("<svg onload");
  expect(html).not.toContain("<b ");
  expect(html).not.toContain("<iframe");
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<script");
  expect(html).not.toContain("<a ");
  expect(html).not.toContain('href="javascript:');
});

const withFilters = (filters: Partial<MatchFilters>, snapshot = demo) =>
  renderToStaticMarkup(createElement(JobMatches, { source: "demo", staleAfter, snapshot, filters: { ...NO_FILTERS, ...filters }, onFiltersChange: () => {} }));
const order = (html: string) => [...html.matchAll(/<span class="title">([^<]*)<\/span>/g)].map((m) => m[1]);

test("a search box, a Location OK only toggle and a sort sit above the cards, each in its visible label", () => {
  const html = render({ source: "demo", staleAfter, snapshot: demo });
  expect(html).toStartWith('<div class="controls">');
  expect(html.indexOf('<div class="controls">')).toBeLessThan(html.indexOf('<ol class="grid">'));
  expect(html).toContain('<label class="search"><span>Search</span><input type="search" autoComplete="off" value=""/></label>');
  expect(html).toContain('<label class="toggle"><input type="checkbox"/>Location OK only</label>');
  expect(html).toContain('<label class="sort"><span>Sort by</span><select>');
  expect(html).toContain('<option value="fit" selected="">Fit</option><option value="pay">Pay</option><option value="newest">Newest</option>');
});

test("each card keeps its fit rank under the pay and newest sorts", () => {
  const byPay = withFilters({ sort: "pay" });
  expect(order(byPay)[0]).toBe("AI Operations Program Manager");
  expect(card(byPay, "AI Operations Program Manager")).toContain('<span class="rank">#3</span>');
  expect(card(byPay, "Senior UX Researcher, AI Products")).toContain('<span class="rank">#5</span>');
  const newest = withFilters({ sort: "newest" });
  expect(order(newest)[0]).toBe("Senior UX Researcher, AI Products");
  expect(card(newest, "Senior UX Researcher, AI Products")).toContain('<span class="rank">#5</span>');
  expect(card(newest, "AI Enablement Lead")).toContain('<span class="rank">#1</span>');
});

test("a search narrows the cards, which keep their fit ranks", () => {
  const html = withFilters({ query: "seattle", locationOkOnly: true });
  expect(order(html)).toEqual(["Product Marketing Manager, AI", "Consumer Insights Manager"]);
  expect(card(html, "Consumer Insights Manager")).toContain('<span class="rank">#6</span>');
  expect(html).toContain('<input type="checkbox" checked=""/>');
});

test("a search with no results says so, names the search and offers Clear filters, with no empty grid, and the dialog stays", () => {
  const html = withFilters({ query: "zebra" });
  expect(html).toContain(
    '<div class="notice" role="status"><p>No matches for “zebra”.</p><button type="button" class="clear">Clear filters</button></div>',
  );
  expect(html).not.toContain("<ol");
  expect(html).toEndWith('<dialog aria-labelledby="detail-title"></dialog>');
  const empty = withFilters({}, { ...demo, jobs: [] });
  expect(empty).toContain('<p class="notice" role="status">No matches in this snapshot.</p>');
  expect(empty).not.toContain('class="clear"');
});

test("Clear filters after an empty search brings back the full list in the same sort", () => {
  const filters: MatchFilters = { ...NO_FILTERS, query: "zebra", sort: "pay" };
  expect(withFilters(filters)).toContain('<button type="button" class="clear">Clear filters</button>');
  const cleared = withFilters(clearMatchFilters(filters));
  expect(order(cleared)).toEqual(order(withFilters({ sort: "pay" })));
  expect(order(cleared).length).toBe(demo.jobs.length);
  expect(cleared).toContain('<option value="pay" selected="">Pay</option>');
  expect(cleared).not.toContain('class="notice"');
});

test("Clear filters after Location OK only hides every job turns the toggle off and brings them back", () => {
  const snapshot = { ...demo, jobs: demo.jobs.filter((job) => job.locationVerdict === "FLAG") };
  expect(snapshot.jobs.length).toBeGreaterThan(0);
  const filters: MatchFilters = { ...NO_FILTERS, locationOkOnly: true };
  const html = withFilters(filters, snapshot);
  expect(html).toContain("<p>No matches with Location OK only.</p>");
  expect(html).toContain('<button type="button" class="clear">Clear filters</button>');
  const cleared = withFilters(clearMatchFilters(filters), snapshot);
  expect(order(cleared).sort()).toEqual(snapshot.jobs.map((job) => job.title).sort());
  expect(cleared).toContain('<input type="checkbox"/>');
});

test("markup typed into the search box finds hostile text as text", () => {
  const html = withFilters({ query: "<img src=x onerror=alert(1)>" }, fixture("hostile-snapshot.json"));
  expect(order(html)).toEqual(["&lt;img src=x onerror=alert(1)&gt;"]);
  expect(html).toContain('value="&lt;img src=x onerror=alert(1)&gt;"');
  expect(withFilters({ query: "<script>" }, fixture("hostile-snapshot.json"))).not.toContain("<script");
  expect(withFilters({ query: "<b>zz" })).toContain("No matches for “&lt;b&gt;zz”.");
});

test("closing the dialog focuses the card for the job it showed, wherever that card now is, else the search box", () => {
  const cards = new Map([["j1", "card one"], ["j2", "card two"]]);
  expect(focusTarget(cards, "j2", "search")).toBe("card two");
  expect(focusTarget(cards, "gone", "search")).toBe("search");
  expect(focusTarget(cards, null, "search")).toBe("search");
  expect(focusTarget(new Map<string, string>(), "j1", null)).toBeNull();
});
