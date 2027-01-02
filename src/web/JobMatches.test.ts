import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PostingCheck } from "../shared/postingCheck";
import type { PastRun } from "../shared/run";
import { isMatch, type Job, type LoadedSnapshot, type PayVerdict } from "../shared/snapshot";
import { ADDED_BY_ME, FOLDER_STATUS } from "./chips";
import { FIT_HINT, TOP_MATCH } from "./fit";
import { type MatchFilters, NO_FILTERS, WORK_STYLE_NOTE } from "./filterAndSortJobs";
import { HiddenList, JobMatches, NoMatches, type RunLookup, scoredRun, ShowRow } from "./JobMatches";
import { focusTarget, rememberJob, scoreFromCard, UndoNotice, WhyForm } from "./MatchCards";
import { PAY_VERDICTS } from "./pay";
import { PostingCheckView } from "./PostingCheck";
import { RunContext, type RunState } from "./RunContext";
import { TOP_MATCH_HINT } from "./topMatch";
import { fixture, showsRawCode, staleAfter } from "./testHelpers";

const render = (loaded: LoadedSnapshot) =>
  renderToStaticMarkup(createElement(JobMatches, { ...loaded, filters: NO_FILTERS, onFiltersChange: () => {} }));
const demo = fixture("demo-snapshot.json");
const arranged = fixture("work-arrangement-snapshot.json");
// The location chip's icons: a check mark when the location fits, an alert circle when it is flagged.
const FITS_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>';
const FLAG_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle>';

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
  const buttons = html.match(/<li><button type="button" class="job" aria-haspopup="dialog" aria-describedby="[^"]+">/g) ?? [];
  expect(buttons.length).toBe(demo.jobs.length);
  expect(html).not.toContain('<li class="job"');
  // Not for me is the card's sibling, never inside it: each card's button closes before it (after Review draft, on a draft's card).
  const notForMe = html.match(/<\/button><p class="notforme">(<button[^>]*>Review draft<\/button>)?<button type="button" class="secondary" aria-label="Not for me: [^"]+">Not for me<\/button><\/p><\/li>/g) ?? [];
  expect(notForMe.length).toBe(demo.jobs.length);
  expect(html).toMatch(/<\/ol>(<span id="[^"]+" hidden="">[^<]*<\/span>){2}<dialog aria-labelledby="detail-title"><\/dialog><p class="sr-only" role="status"><\/p>$/);
});

// One card's list item, from its card button to the end of its Not for me row.
const item = (html: string, title: string) => {
  const at = html.indexOf(title);
  return html.slice(html.lastIndexOf("<li>", at), html.indexOf("</li>", at));
};

test("a match that is one of the applications shows its stage after the title, and a draft's has Review draft beside Not for me", () => {
  const html = render({ source: "demo", staleAfter, snapshot: demo });
  // The demo's Quillmark match and draft share a posting address (one with a trailing slash) but not a company name.
  const quillmark = item(html, "Product Marketing Manager, AI");
  expect(quillmark).toContain('<span class="title">Product Marketing Manager, AI</span><span class="appstage">Your application · Drafted</span>');
  expect(quillmark).toContain(
    '<p class="notforme"><button type="button" class="secondary" aria-label="Review draft: Quillmark (Quillmark Studio) — Product Marketing Manager, AI">Review draft</button>' +
      '<button type="button" class="secondary" aria-label="Not for me: Quillmark — Product Marketing Manager, AI">',
  );
  // An Active application: its stage, no Review draft.
  const northwind = item(html, "AI Enablement Lead");
  expect(northwind).toContain('<span class="appstage">Your application · Active · applied</span>');
  expect(northwind).not.toContain("Review draft");
  // Bluefin's posting is no application's.
  expect(item(html, "AI Operations Program Manager")).not.toContain("appstage");
  expect(html.match(/>Review draft</g)?.length).toBe(1);
});

test("a match the exporter tracks by role but whose address no application holds shows no stage and no Review draft", () => {
  const jobs = demo.jobs.map((j) => (j.company === "Quillmark" ? { ...j, tracked: "role" as const, url: "https://jobs.example.com/quillmark/another-role" } : j));
  const quillmark = item(render({ source: "demo", staleAfter, snapshot: { ...demo, jobs } }), "Product Marketing Manager, AI");
  expect(quillmark).not.toContain("appstage");
  expect(quillmark).not.toContain("Review draft");
});

test("each match is a card with its rank, company, score chip, title and pay chip", () => {
  const html = render({ source: "demo", staleAfter, snapshot: demo });
  expect(html).not.toContain('class="track"');
  expect(html).toContain('</div><ol class="grid">');
  const top = card(html, "AI Enablement Lead");
  for (const part of ["#1", "Northwind Analytics", '<span class="score">84 fit</span>', '<span class="title">AI Enablement Lead</span>',
    '<span class="paychip accent">$185K–$230K · Target</span>']) expect(top).toContain(part);
  expect(card(html, "AI Operations Program Manager")).toContain('<span class="paychip good">');
  expect(card(html, "Consumer Insights Manager")).toContain("#6");
  expect(card(html, "Consumer Insights Manager")).toContain('<span class="paychip warn">$110K–$150K · Total comp, below floor</span>');
  expect(card(html, "Senior UX Researcher, AI Products")).toContain('<span class="paychip plain">No pay listed</span>');
});

test("each card shows its location with the pin icon and a location chip in plain English, with an icon", () => {
  const html = render({ source: "demo", staleAfter, snapshot: demo });
  const top = card(html, "AI Enablement Lead");
  expect(top).toContain('<span class="place"><span><svg class="ico"');
  expect(top).toContain(`</svg>United States</span><span class="flag good">${FITS_ICON}Fits your location rules</span></span>`);
  const flagged = demo.jobs.find((job) => job.locationFlag?.category === "office days unstated")!;
  expect(card(html, flagged.title)).toContain(`<span class="flag check">${FLAG_ICON}`);
  expect(card(html, flagged.title)).toContain("</svg>Office days unstated</span>");
  expect(html).not.toContain("Location OK");
});

test("a card's chip leads with the work arrangement and office days when the snapshot states them", () => {
  const html = render({ source: "own", staleAfter, snapshot: arranged });
  expect(card(html, "AI Enablement Lead")).toContain(`<span class="flag good">${FITS_ICON}Remote · fits your location rules</span>`);
  expect(card(html, "Product Marketing Manager, AI")).toContain(`${FITS_ICON}Hybrid · 3 office days · fits your location rules</span>`);
  expect(card(html, "Senior UX Researcher, AI Products")).toContain(`${FITS_ICON}Fits your location rules</span>`);
  expect(card(html, "AI Operations Program Manager")).toContain('<span class="flag check">');
  expect(card(html, "AI Operations Program Manager")).toContain("</svg>Hybrid · office days unstated</span>");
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
  // Not checked has no icon: its words and grey say it, and no fit or flag is claimed.
  expect(card(html, "Unchecked")).toContain('<span class="flag none">Location not checked</span>');
  const nowhere = card(html, "Nowhere");
  for (const part of ['<span class="title">Nowhere</span>', '<span class="paychip accent">', "</svg>Location not listed</span>",
    `<span class="flag good">${FITS_ICON}Fits your location rules</span>`]) expect(nowhere).toContain(part);
});

test("a match with no score says Not scored", () => {
  const [first] = demo.jobs;
  const html = render({ source: "demo", staleAfter, snapshot: { ...demo, jobs: [{ ...first!, score: null }] } });
  expect(html).toContain('<span class="score none">Not scored</span>');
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

test("the fit verdict shows only as its label, and the language flag and location reasons stay off the cards", () => {
  const [first] = demo.jobs;
  const job = { ...first!, verdict: "Strong Fit", languageFlag: { note: "Requires German" } };
  const html = render({ source: "demo", staleAfter, snapshot: { ...demo, jobs: [job] } });
  expect(html).not.toContain("Strong Fit");
  expect(html).toContain("Strong match");
  expect(html).not.toContain("Requires German");
  const reasons = demo.jobs.flatMap((j) => (j.locationFlag?.reason ? [j.locationFlag.reason] : []));
  expect(reasons.length).toBeGreaterThan(0);
  const all = render({ source: "demo", staleAfter, snapshot: demo });
  for (const reason of reasons) expect(all).not.toContain(reason);
});

const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("'", "&#x27;");
const label = (icon: string, text: string, tone: string) => `<span class="fitlabel ${tone}"><span aria-hidden="true">${icon}</span> ${text}</span>`;
const reason = (text: string) => `<span class="reason">${esc(text)}</span>`;

test("each demo card shows its fit label and, under the title, the first strength its verdict calls for", () => {
  const html = render({ source: "demo", staleAfter, snapshot: demo });
  const byTitle = (title: string) => demo.jobs.find((j) => j.title === title)!;
  for (const [title, icon, text, tone] of [
    ["AI Enablement Lead", "★", "Strong match", "accent"],
    ["Deployment Strategist", "★", "Strong match", "accent"],
    ["AI Operations Program Manager", "✓", "Good match", "accent"],
    ["Product Marketing Manager, AI", "✓", "Good match", "accent"],
    ["Senior UX Researcher, AI Products", "✓", "Good match", "accent"],
    ["Consumer Insights Manager", "✓", "Good match", "accent"],
  ] as const) {
    const job = byTitle(title);
    // Every demo job is a Good or Strong match, so the line is its first strength; fit.test.ts covers the gap line.
    const want = job.strengths[0]!;
    const c = card(html, title);
    expect({ title, label: c.includes(label(icon, text, tone)), reason: c.includes(reason(want)) }).toEqual({ title, label: true, reason: true });
  }
  for (const raw of ["Strong Fit", "Good Fit", "Moderate Fit", "Weak Fit"]) expect(html).not.toContain(raw);
});

test("a card's parts read in order: rank, company, label, score, Top match, title, reason", () => {
  const top = card(render({ source: "demo", staleAfter, snapshot: demo }), "Senior UX Researcher, AI Products");
  const at = ['<span class="rank">#5</span>', "Orchard Labs", "Good match", '<span class="score">', `>${TOP_MATCH}<`,
    '<span class="title">', '<span class="reason">'].map((part) => top.indexOf(part));
  expect(at.every((p) => p >= 0)).toBe(true);
  expect(at).toEqual([...at].sort((a, b) => a - b));
  expect(top).toContain(`<span class="scorehint" aria-hidden="true">${esc(FIT_HINT)}</span>`);
});

const tags = (html: string) => (html.match(/<span class="toptag">Top match<span class="tophint" aria-hidden="true">/g) ?? []).length;

test("Top match tags the jobs topMatches picks, with its hint over the card and as the card's second description", () => {
  const html = render({ source: "demo", staleAfter, snapshot: demo });
  // Only Orchard Labs qualifies: the higher fits are tracked as this role, flagged, or paid below the floor.
  expect(tags(html)).toBe(1);
  for (const job of demo.jobs) expect({ title: job.title, top: card(html, job.title).includes("toptag") }).toEqual({ title: job.title, top: job.company === "Orchard Labs" });
  expect(card(html, "Senior UX Researcher, AI Products")).toContain(`<span class="tophint" aria-hidden="true">${TOP_MATCH_HINT}</span></span>`);
  const [, fitId, topId] = html.match(/aria-describedby="([^" ]+) ([^" ]+)"/)!;
  expect(html).toContain(`<span id="${topId}" hidden="">${TOP_MATCH_HINT}</span>`);
  expect(html).toContain(`<span id="${fitId}" hidden="">${esc(FIT_HINT)}</span>`);
});

test("every card is described by the one hidden copy of the score's hint, which names no percentage", () => {
  const html = render({ source: "demo", staleAfter, snapshot: demo });
  const ids = [...html.matchAll(/class="job" aria-haspopup="dialog" aria-describedby="([^" ]+)[^"]*"/g)].map((m) => m[1]);
  expect(ids.length).toBe(demo.jobs.length);
  expect(new Set(ids).size).toBe(1);
  const hint = [...html.matchAll(/<span id="([^"]+)" hidden="">([^<]*)<\/span>/g)];
  expect(hint.map((m) => m[2])).toEqual([esc(FIT_HINT), TOP_MATCH_HINT]);
  expect(hint[0]![1]).toBe(ids[0]!);
  expect(html).not.toContain("%<");
  expect(FIT_HINT).not.toContain("%");
});

test("markup in a fit reason shows as text on the card", () => {
  const hostile = fixture("hostile-snapshot.json");
  const jobs = hostile.jobs.map((j, i) => ({ ...j, verdict: i % 2 ? "Weak Fit" : "Strong Fit" }));
  const html = render({ source: "own", staleAfter, snapshot: { ...hostile, jobs } });
  const reasons = [...html.matchAll(/<span class="reason">([^<]*)<\/span>/g)].map((m) => m[1]!);
  expect(reasons.length).toBe(jobs.length);
  expect(reasons.some((r) => r.includes("&lt;svg onload=alert(1)&gt;"))).toBe(true);
  expect(reasons.some((r) => r.startsWith("To close the gap: ") && r.includes("&lt;script&gt;"))).toBe(true);
  for (const tag of ["<svg onload", "<script", "<iframe", "<b ", "<a "]) expect(html).not.toContain(tag);
});

test("markup in a snapshot shows as text", () => {
  const html = render({ source: "own", staleAfter, snapshot: fixture("hostile-snapshot.json") });
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(html).toContain("Bellevue, WA &lt;script&gt;alert(1)&lt;/script&gt;");
  expect(html).toContain("Seattle, WA &lt;svg onload=alert(1)&gt;");
  expect(html).toContain("Heavy travel &lt;b onmouseover=alert(1)&gt;bold&lt;/b&gt;");
  // An application's stage on its match's card, from the tracker's status.
  expect(html).toContain('<span class="appstage">Your application · Interview · interview &lt;iframe src=javascript:alert(1)&gt;&lt;/iframe&gt;</span>');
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

test("a search box, a Work style choice and a sort open the screen after Check for closed jobs, above the cards, each in its visible label", () => {
  const html = render({ source: "demo", staleAfter, snapshot: demo });
  // Find jobs and Rank are in the header, not here.
  expect(html).toStartWith('<div class="closedcheck">');
  expect(html).toContain('</p></div><div class="controls">');
  expect(html.indexOf('<div class="controls">')).toBeLessThan(html.indexOf('<ol class="grid">'));
  expect(html).toContain('<label class="search"><span>Filter this list</span><input type="search" placeholder="Job title, company or location" autoComplete="off" value=""/></label>');
  expect(html).toContain('<fieldset class="workstyle" aria-describedby="workstyle-note"><legend>Work style</legend>' +
    '<label><input type="radio" name="workstyle" checked="" value="any"/>Any <span class="count">(6)</span></label>' +
    '<label><input type="radio" name="workstyle" value="fits"/>Fits my location rules <span class="count">(4)</span></label>' +
    '<label><input type="radio" name="workstyle" value="remote"/>Remote <span class="count">(0)</span></label>' +
    '<label><input type="radio" name="workstyle" value="hybrid"/>Hybrid <span class="count">(0)</span></label>' +
    '<label><input type="radio" name="workstyle" value="onsite"/>In office <span class="count">(0)</span></label></fieldset>');
  expect(html).not.toContain('type="checkbox"');
  expect(html).toContain('<label class="sort"><span>Sort by</span><select>');
  expect(html).toContain('<option value="fit" selected="">Fit</option><option value="pay">Pay</option><option value="newest">Newest</option>');
});

test("when no job states its arrangement, missing or unstated, the note says where it comes from; with one, there is no note", () => {
  const unstated = { ...demo, jobs: demo.jobs.map((j) => ({ ...j, workArrangement: "unstated" as const })) };
  for (const snapshot of [demo, unstated]) {
    const html = render({ source: "demo", staleAfter, snapshot });
    expect(html).toContain('<fieldset class="workstyle" aria-describedby="workstyle-note">');
    expect(html).toContain(`<p id="workstyle-note" class="sub">${WORK_STYLE_NOTE}</p><div class="show"`);
  }
  const own = render({ source: "own", staleAfter, snapshot: arranged });
  expect(own).not.toContain("workstyle-note");
  expect(own).toContain('<fieldset class="workstyle"><legend>');
  expect(own).toContain('value="remote"/>Remote <span class="count">(1)</span>');
  expect(own).toContain('value="hybrid"/>Hybrid <span class="count">(2)</span>');
  expect(own).toContain('value="onsite"/>In office <span class="count">(2)</span>');
});

test("Fits my location rules shows its note under the row, tied to the Work style choice", () => {
  const html = withFilters({ workStyle: "fits" }, arranged);
  expect(html).toContain('<fieldset class="workstyle" aria-describedby="workstyle-note">');
  expect(html).toContain('<p id="workstyle-note" class="sub">Jobs that pass your location, office-day and travel rules.</p><div class="show"');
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

test("a search and a work style narrow the cards together, which keep their fit ranks, and the counts follow the search", () => {
  const html = withFilters({ query: "seattle", workStyle: "fits" });
  expect(order(html)).toEqual(["Product Marketing Manager, AI", "Consumer Insights Manager"]);
  expect(card(html, "Consumer Insights Manager")).toContain('<span class="rank">#6</span>');
  expect(html).toContain('<input type="radio" name="workstyle" checked="" value="fits"/>Fits my location rules <span class="count">(2)</span>');
  expect(html).toContain('value="any"/>Any <span class="count">(3)</span>');
});

test("a search with no results says so, names the search and offers Clear filters, with no empty grid, and the dialog stays", () => {
  const html = withFilters({ query: "zebra" });
  expect(html).toContain(
    '<div class="notice" role="status"><p>No matches for “zebra”.</p><button type="button" class="clear">Clear filters</button></div>',
  );
  expect(html).not.toContain("<ol");
  expect(html).toEndWith('<dialog aria-labelledby="detail-title"></dialog><p class="sr-only" role="status"></p>');
  const empty = withFilters({}, { ...demo, jobs: [] });
  expect(empty).toContain('<p class="notice" role="status">No matches in this snapshot.</p>');
  expect(empty).not.toContain('class="clear"');
});

test("Clear filters shows when the work style empties the list, which says so in words", () => {
  const html = withFilters({ query: "seattle", workStyle: "remote" }, arranged);
  expect(html).toContain("<p>No matches for “seattle” that are remote.</p>");
  expect(html).toContain('<button type="button" class="clear">Clear filters</button>');
});

test("with no job stating its arrangement, choosing Remote says where work style comes from, once, in the notice with Clear filters", () => {
  const unstated = { ...demo, jobs: demo.jobs.map((j) => ({ ...j, workArrangement: "unstated" as const })) };
  for (const snapshot of [demo, unstated]) {
    const html = withFilters({ workStyle: "remote" }, snapshot);
    expect(html).toContain(`<div class="notice" role="status"><p>${WORK_STYLE_NOTE}</p><button type="button" class="clear">Clear filters</button></div>`);
    expect(html.split(WORK_STYLE_NOTE).length).toBe(2);
    expect(html).not.toContain("workstyle-note");
    expect(html).not.toContain("No matches that are remote");
  }
});

test("Clear filters on the matches screen empties the search, sets the work style back to Any and Show to All, and keeps the sort", () => {
  for (const show of [{ newToday: false, topOnly: false }, { newToday: true, topOnly: true }]) {
    const changes: MatchFilters[] = [];
    const notice = NoMatches({
      filters: { query: "zebra", workStyle: "onsite", ...show, sort: "pay" },
      arranged: true,
      onFiltersChange: (next) => changes.push(next),
      searchRef: { current: null },
    });
    notice.props.onClear();
    expect(changes).toEqual([{ query: "", workStyle: "any", newToday: false, topOnly: false, sort: "pay" }]);
  }
});

const SHOW_ROW = (all: string, newToday: string, top: string, pressed = [true, false, false]) =>
  '<div class="show" role="group" aria-label="Show">' +
  `<button type="button" aria-pressed="${pressed[0]}">All <span class="count">${all}</span></button>` +
  `<button type="button" aria-pressed="${pressed[1]}">New today <span class="count">${newToday}</span></button>` +
  `<button type="button" aria-pressed="${pressed[2]}">Top matches <span class="count">${top}</span></button></div></div>`;

test("a Show row of All, New today and Top matches closes the controls, each with its count, All pressed by default", () => {
  expect(render({ source: "demo", staleAfter, snapshot: demo })).toContain(SHOW_ROW("6", "0", "1"));
  const today = { ...demo, jobs: demo.jobs.map((j, i) => (i < 2 ? { ...j, rankDate: demo.today } : j)) };
  expect(withFilters({ newToday: true }, today)).toContain(SHOW_ROW("6", "2", "1", [false, true, false]));
  expect(order(withFilters({ newToday: true }, today))).toEqual(["AI Enablement Lead", "Deployment Strategist"]);
  expect(withFilters({ newToday: true, topOnly: true, query: "seattle" }, today)).toContain(SHOW_ROW("3", "1", "0", [false, true, true]));
});

test("the Show buttons toggle New today and Top matches, and All turns both off", () => {
  const press = (filters: Partial<MatchFilters>, label: string) => {
    const changes: MatchFilters[] = [];
    const row = ShowRow({ filters: { ...NO_FILTERS, ...filters }, counts: { all: 6, newToday: 0, topOnly: 3 }, onFiltersChange: (next) => changes.push(next) });
    const buttons = row.props.children as { props: { children: unknown[]; onClick: () => void } }[];
    buttons.find((b) => b.props.children[0] === `${label} `)!.props.onClick();
    return changes[0];
  };
  expect(press({}, "New today")).toEqual({ ...NO_FILTERS, newToday: true });
  expect(press({ newToday: true }, "New today")).toEqual(NO_FILTERS);
  expect(press({ newToday: true, query: "ai" }, "Top matches")).toEqual({ ...NO_FILTERS, query: "ai", newToday: true, topOnly: true });
  expect(press({ newToday: true, topOnly: true, sort: "pay" }, "All")).toEqual({ ...NO_FILTERS, sort: "pay" });
});

test("New today with nothing new today says so, with Clear filters", () => {
  const html = withFilters({ newToday: true });
  expect(html).toContain('<div class="notice" role="status"><p>No matches new today.</p><button type="button" class="clear">Clear filters</button></div>');
  expect(html).not.toContain("<ol");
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

const hiddenAt = "2026-12-14T16:30:00.000Z";
const hiding = (...jobs: typeof demo.jobs) => jobs.map((job) => ({ job, reason: "marked_closed" as const, hiddenAt }));

test("with nothing hidden there is no Hidden jobs link", () => {
  const html = render({ source: "demo", staleAfter, snapshot: demo, hidden: [] });
  expect(html).not.toContain("Hidden jobs");
  expect(render({ source: "demo", staleAfter, snapshot: demo })).not.toContain("Hidden jobs");
});

test("with jobs hidden, Hidden jobs (N) under the cards opens the list of them, with why, when and Put back", () => {
  const [first, second] = [demo.jobs[2]!, demo.jobs[4]!];
  const html = render({ source: "demo", staleAfter, snapshot: demo, hidden: hiding(first, second) });
  expect(html).toMatch(
    /<\/dialog><p class="sr-only" role="status"><\/p><div class="hiddenjobs"><button type="button" class="toggle" aria-expanded="false" aria-controls="([^"]+)">Hidden jobs \(2\)<\/button><section id="\1" hidden=""><h2>Hidden jobs<\/h2><ul><li>/,
  );
  const entry = html.slice(html.indexOf("<li>", html.indexOf("hiddenjobs")), html.indexOf("</li>", html.indexOf("hiddenjobs")));
  expect(entry).toContain(`<span class="name">${first.company} — ${first.title}</span>`);
  expect(entry).toContain(`You marked it closed · <time dateTime="${hiddenAt}">Hidden `);
  expect(entry).toContain('<button type="button" class="secondary">Put back</button>');
  expect(html.match(/>Put back</g)?.length).toBe(2);
});

test("a job Check for closed jobs hid says the posting says it has closed, and when it was checked", () => {
  const html = renderToStaticMarkup(createElement(HiddenList, { hidden: [{ job: demo.jobs[0]!, reason: "posting_closed", hiddenAt }], onPutBack: () => {} }));
  expect(html).toContain(`The posting says it has closed · <time dateTime="${hiddenAt}">Checked `);
  expect(html).toContain(">Put back</button>");
});

test("a job marked Not for me shows so in Hidden jobs, with every reason checked then the owner's words, when said", () => {
  const [first, second] = demo.jobs;
  const html = renderToStaticMarkup(
    createElement(HiddenList, {
      hidden: [
        { job: first!, reason: "not_for_me", hiddenAt, why: { choices: ["office_days", "pay_low", "location"], words: "Five days in the office." } },
        { job: second!, reason: "not_for_me", hiddenAt },
      ],
      onPutBack: () => {},
    }),
  );
  const [said, plain] = html.split("</li>");
  expect(said).toContain("You marked it Not for me · <time");
  expect(said).toContain('<span class="said">Too many office days, Pay too low, Location or office days: “Five days in the office.”</span><button type="button" class="secondary">Put back</button>');
  expect(plain).toContain("You marked it Not for me · <time");
  expect(plain).not.toContain('class="said"');
});

test("What didn't work? is check all that apply: the seven choices, none checked, the owner's words, Done and Skip", () => {
  const html = renderToStaticMarkup(createElement(WhyForm, { problem: null, onDone: () => {}, onSkip: () => {} }));
  expect(html).toStartWith('<form class="whyform"><fieldset><legend>What didn&#x27;t work? Check all that apply.</legend>');
  const choices = [...html.matchAll(/<label><input type="checkbox" name="choices" value="(\w+)"\/> ([^<]+)<\/label>/g)].map((m) => [m[1], m[2]]);
  expect(choices).toEqual([
    ["company", "The company"],
    ["office_days", "Too many office days"],
    ["location_travel", "Location or travel"],
    ["pay_low", "Pay too low"],
    ["role_kind", "Wrong kind of role"],
    ["seniority", "Too senior or too junior"],
    ["other", "Something else"],
  ]);
  expect(html.match(/<input /g)).toHaveLength(7);
  expect(html).not.toContain("checked");
  expect(html).toContain('<label class="words">Tell Claude more, in your own words<textarea name="words" rows="3" maxLength="1000"></textarea></label>');
  expect(html).toContain('<button type="submit" class="primary">Done</button><button type="button" class="secondary">Skip</button></p></form>');
  const refused = renderToStaticMarkup(createElement(WhyForm, { problem: "Nope.", onDone: () => {}, onSkip: () => {} }));
  expect(refused).toContain('<span role="alert">Nope.</span></p></form>');
});

test("once what didn't work is saved, the Undo notice says so, and offers Ask Claude what to remember, off with why while a run can't start", async () => {
  const job = demo.jobs[0]!;
  const notice = (saved: boolean, off: string | null = null) =>
    renderToStaticMarkup(createElement(UndoNotice, { job, problem: null, saved, onUndo: () => {}, remember: { off, onRemember: () => {} } }));
  expect(notice(true)).toContain('Undo</button><span> Saved what didn&#x27;t work.</span><span class="remember"><button type="button" class="secondary">Ask Claude what to remember</button></span></p>');
  expect(notice(false)).not.toContain("Saved");
  expect(notice(false)).not.toContain("Ask Claude");
  const off = notice(true, "Score jobs is running.");
  const describedBy = off.match(/<button type="button" class="secondary" disabled="" aria-describedby="([^"]+)">Ask Claude what to remember<\/button>/)![1];
  expect(off).toContain(`<span id="${describedBy}">Score jobs is running.</span>`);
  // Pressing it starts a Remember run for the job, named by its id alone.
  const started: unknown[] = [];
  expect(await rememberJob(job, async (...args) => (started.push(args), null))).toBeNull();
  expect(started).toEqual([["remember", { job: job.id }]]);
});

test("hidden jobs' and the Undo notice's markup shows as text", () => {
  const hostile = fixture("hostile-snapshot.json");
  const words = hostile.jobs[0]!.title;
  const hidden = hiding(...hostile.jobs).map((entry) => ({ ...entry, reason: "not_for_me" as const, why: { choices: ["other" as const], words } }));
  const html = renderToStaticMarkup(createElement(HiddenList, { hidden, onPutBack: () => {} }));
  const notice = renderToStaticMarkup(createElement(UndoNotice, { job: hostile.jobs[0]!, problem: null, saved: true, onUndo: () => {} }));
  const form = renderToStaticMarkup(createElement(WhyForm, { problem: words, onDone: () => {}, onSkip: () => {} }));
  expect(html).toContain("Something else: “&lt;img");
  for (const markup of [html, notice, form]) {
    expect(markup).not.toContain("<script");
    expect(markup).not.toContain("<img");
    expect(markup).toContain("&lt;");
  }
  expect(notice).toContain('<button type="button" class="clear">Undo</button>');
});

test("a notice heads the screen when some postings still need the hidden-text check, counted over every job; none otherwise", () => {
  const checked = fixture("posting-check-snapshot.json");
  const several = render({ source: "own", staleAfter, snapshot: checked });
  expect(several).toStartWith('<div class="notice unchecked" role="note" aria-labelledby="');
  expect(several).toContain("<strong>2 job postings still need a check</strong>");
  expect(several).toContain("the check didn&#x27;t run on these 2. Their scores are probably fine.</p><div class=\"uncheckedactions\">");
  // A search that hides every job leaves the count as it is.
  expect(renderToStaticMarkup(createElement(JobMatches, { source: "own", staleAfter, snapshot: checked, filters: { ...NO_FILTERS, query: "zzzz" }, onFiltersChange: () => {} }))).toContain(
    "2 job postings still need a check",
  );
  // An older snapshot, with no postingCheck, stays quiet.
  expect(render({ source: "demo", staleAfter, snapshot: demo })).not.toContain("unchecked");
});

test("each card says how old its posting is against the snapshot's today, under the location line", () => {
  const [first] = demo.jobs;
  const snapshot = { ...demo, jobs: [{ ...first!, postedDate: "2026-10-09" }, ...demo.jobs.slice(1)] };
  const html = render({ source: "demo", staleAfter, snapshot });
  expect(card(html, first!.title)).toMatch(/<\/span><\/span><span class="posted">Posted 6 weeks ago<\/span><span class="paychip/);
});

test("a job the owner added shows Added by me in its card's top row; one Find jobs found, or without addedBy, shows nothing", () => {
  const html = render({ source: "own", staleAfter, snapshot: fixture("added-by-snapshot.json") });
  expect(html.split(ADDED_BY_ME).length - 1).toBe(1);
  expect(card(html, "AI Operations Program Manager")).toContain(`<span class="addedby">${ADDED_BY_ME}</span></span><span class="title">`);
});

test("added jobs a rule ruled out show the rule's label, and one not scored shows Not scored with Score jobs; all keep Added by me", () => {
  const added = fixture("added-jobs-snapshot.json");
  const html = render({ source: "own", staleAfter, snapshot: added });
  const byLocation = card(html, "Learning Programs Manager");
  expect(byLocation).toContain(`<span class="flag check">${FLAG_ICON}<path d="M12 7.5v5.5M12 16.5v.01"></path></svg>In office · onsite only</span>`);
  // The language note is the snapshot's text, shown as text.
  const byLanguage = card(html, "Developer Education Lead");
  expect(byLanguage).toContain(`<span class="flag check">${FLAG_ICON}<path d="M12 7.5v5.5M12 16.5v.01"></path></svg>Needs fluent Japanese &lt;b&gt;daily&lt;/b&gt;</span>`);
  expect(byLanguage).not.toContain("<b>");
  const notScored = card(html, "AI Adoption Specialist");
  expect(notScored).toContain('<span class="score none">Not scored</span>');
  for (const shown of [byLocation, byLanguage, notScored]) expect(shown).toContain(`<span class="addedby">${ADDED_BY_ME}</span>`);
  // Score jobs, worded by how many wait, before Not for me on the unscored card alone; off until a run can start, with
  // the reason beside it, which describes it.
  const off = item(html, "AI Adoption Specialist").match(/<p class="notforme"><span><button type="button" class="secondary" disabled="" aria-describedby="([^"]+)">Score 3 jobs<\/button><span id="([^"]+)">Checking…<\/span><\/span><button type="button" class="secondary" aria-label="Not for me/);
  expect(off?.[1]).toBeDefined();
  expect(off?.[2]).toBe(off?.[1]);
  const value: RunState = { answer: { unavailable: null, run: null }, shown: null, start: async () => null, stop: async () => null, reply: async () => null, answerQuestion: async () => null, answerChange: async () => null, dismiss: () => {}, snapshotRefreshes: 0 };
  const ready = renderToStaticMarkup(createElement(RunContext.Provider, { value }, createElement(JobMatches, { source: "own", staleAfter, snapshot: added, filters: NO_FILTERS, onFiltersChange: () => {} })));
  expect(item(ready, "AI Adoption Specialist")).toContain('<span><button type="button" class="secondary">Score 3 jobs</button></span>');
  expect(html.split(">Score 3 jobs<").length - 1).toBe(1);
  // No other card reads the language rule, and a matched job's card offers no Score jobs.
  expect(html.split("Needs fluent Japanese").length - 1).toBe(1);
  expect(item(html, "AI Enablement Lead")).not.toContain("Score");
  // Top matches leave all three out; Fits my location rules keeps the one that passed location, ruled out by language.
  const under = (filters: MatchFilters) => renderToStaticMarkup(createElement(JobMatches, { source: "own", staleAfter, snapshot: added, filters, onFiltersChange: () => {} }));
  const titles = ["Learning Programs Manager", "Developer Education Lead", "AI Adoption Specialist"];
  const shownIn = (page: string) => titles.filter((title) => page.includes(`<span class="title">${title}</span>`));
  expect(shownIn(html)).toEqual(titles);
  expect(shownIn(under({ ...NO_FILTERS, topOnly: true }))).toEqual([]);
  expect(shownIn(under({ ...NO_FILTERS, workStyle: "fits" }))).toEqual(["Developer Education Lead"]);
});

// The rank on the card holding this title.
const rankOf = (html: string, title: string) => Number(card(html, title).match(/<span class="rank">#(\d+)<\/span>/)?.[1]);

test("an added job a rule ruled out shows its score as given but no fit label or reason line, and ranks after every scored match", () => {
  const added = fixture("added-jobs-snapshot.json");
  const html = render({ source: "own", staleAfter, snapshot: added });
  const matches = added.jobs.filter(isMatch).length;
  expect(matches).toBe(6);
  for (const [title, score] of [["Learning Programs Manager", 72], ["Developer Education Lead", 67]] as const) {
    const shown = card(html, title);
    expect(shown).not.toContain('class="fitlabel');
    expect(shown).not.toContain('class="reason"');
    expect(shown).toContain(`<span class="score">${score} fit</span>`);
    expect(rankOf(html, title)).toBeGreaterThan(matches);
  }
  // The ranks up to that count are the scored matches'.
  const first = order(html).slice(0, matches);
  expect(first.every((title) => added.jobs.some((job) => job.title === title && isMatch(job)))).toBe(true);
  const ruled = fixture("add-ruled-out-snapshot.json");
  const page = render({ source: "own", staleAfter, snapshot: ruled });
  expect(card(page, "Data Programme Lead")).not.toContain('class="fitlabel');
  expect(rankOf(page, "Data Programme Lead")).toBeGreaterThan(ruled.jobs.filter(isMatch).length);
});

test("skipped and expired folder jobs are cards tagged for what they are", () => {
  const html = render({ source: "own", staleAfter, snapshot: fixture("added-jobs-snapshot.json") });
  expect(card(html, "AI Workflow Analyst")).toContain(`<span class="addedby">${FOLDER_STATUS.skipped}</span>`);
  expect(card(html, "AI Solutions Consultant")).toContain(`<span class="addedby">${FOLDER_STATUS.expired}</span>`);
});

test("Score jobs on a card starts the Score jobs run, naming no job or link", async () => {
  const started: unknown[][] = [];
  expect(await scoreFromCard(async (...args) => (started.push(args), null))).toBeNull();
  expect(started).toEqual([["rank"]]);
});

/** Check them now with the notice, as the page shows it from what it is given. */
const view = (jobs: Job[], check: PostingCheck | null, reason: string | null = null) =>
  renderToStaticMarkup(createElement(PostingCheckView, { jobs, check, reason, problem: null, onCheck: () => {}, onOpen: () => {}, onClose: () => {} }));
const checkedFixture = fixture("posting-check-snapshot.json");
const notRun = checkedFixture.jobs.filter((j) => j.postingCheck === "not_run");
const cleared = checkedFixture.jobs.map((j) => (j.postingCheck === "not_run" ? { ...j, postingCheck: "clean" as const } : j));
const check = (over: Partial<PostingCheck>): PostingCheck => ({ id: "c1", status: "done", total: 2, at: 2, clear: 2, flagged: [], unloaded: [], ...over });

test("Check them now sits under the notice, on when nothing is going, and off with the reason during a run", () => {
  const on = view(checkedFixture.jobs, null);
  expect(on).toContain('<div class="uncheckedactions"><p class="checknow"><button type="button" class="secondary">Check them now</button></p>');
  expect(on).toMatch(/<div id="[^"]+" class="checkstatus" role="status"><\/div><\/div><\/div>$/);
  const during = view(checkedFixture.jobs, null, "Score jobs is running.");
  const reasonId = during.match(/<button type="button" class="secondary" disabled="" aria-describedby="([^"]+)">Check them now<\/button>/)?.[1];
  expect(reasonId).toBeDefined();
  expect(during).toContain(`<span id="${reasonId}">Score jobs is running.</span>`);
  // Job matches shows it in the notice, before Check for closed jobs; an older snapshot has nothing to check.
  expect(render({ source: "own", staleAfter, snapshot: checkedFixture })).toContain('Check them now</button></p><div id="');
  expect(view(demo.jobs, null)).toBe("");
});

test("while it works, the status line says how far it has got, and the button stays focusable but off, described by it", () => {
  const html = view(checkedFixture.jobs, check({ status: "checking", total: 10, at: 3, clear: 2 }));
  const statusId = html.match(/<div id="([^"]+)" class="checkstatus" role="status"><p>Checking 3 of 10…<\/p><\/div>/)?.[1];
  expect(statusId).toBeDefined();
  expect(html).toContain(`<button type="button" class="secondary" aria-disabled="true" aria-describedby="${statusId}">Check them now</button></p>`);
  expect(html).not.toContain(" disabled");
});

test("a check that cleared every posting says so, and its ending stays, with no count, until it is closed", () => {
  const html = view(cleared, check({ total: 10, clear: 10 }));
  expect(html).toStartWith('<div class="notice unchecked" role="note"><div class="uncheckedactions"><div id="');
  expect(html).toContain('role="status"><p>All 10 are clear.</p><p><button type="button" class="secondary">Close</button></p></div></div></div>');
  expect(html).not.toContain("still need");
  expect(html).not.toContain("Check them now");
  // Closed: the notice goes.
  expect(view(cleared, null)).toBe("");
});

test("a flagged job is named as a button that opens its details, one that didn't load by name, and both combine", () => {
  const [flagged, unloaded] = notRun.map(({ id, company, title }) => ({ id, company, title }));
  const gone = { id: "j-gone", company: "Gone Co", title: "Gone role" };
  const html = view(checkedFixture.jobs, check({ total: 10, clear: 7, flagged: [flagged!], unloaded: [unloaded!, gone] }));
  expect(html).toContain(
    `<p>7 are clear. 1 is worth a closer look:</p><ul class="checked"><li><button type="button" class="clear" aria-haspopup="dialog">${flagged!.company} — ${flagged!.title}</button></li></ul>`,
  );
  expect(html).toContain(
    `<p>2 couldn&#x27;t be checked because the posting didn&#x27;t load. Read them yourself before you apply.</p><ul class="checked"><li><span>${unloaded!.company} — ${unloaded!.title}</span></li><li><span>Gone Co — Gone role</span></li></ul>`,
  );
  // A flagged job hidden since is named as text.
  expect(view(checkedFixture.jobs, check({ clear: 1, flagged: [gone] }))).toContain('<ul class="checked"><li><span>Gone Co — Gone role</span></li></ul>');
});

test("the names a check ends with are text, whatever the snapshot put in them", () => {
  const hostile = { id: "j-h", company: '<img src=x onerror="alert(1)">', title: "<script>alert(1)</script>" };
  const html = view(checkedFixture.jobs, check({ clear: 0, flagged: [hostile], unloaded: [{ ...hostile, id: "j-h2" }] }));
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<script");
  expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; — &lt;script&gt;alert(1)&lt;/script&gt;");
});

const scoredRunFixture = (jobs: string[]): PastRun => ({
  id: "r1", type: "rank", focus: null, status: "finished", startedAt: "2026-11-20T10:00:00.000Z", endedAt: "2026-11-20T10:03:00.000Z", summary: null, problem: null, documents: null, refused: [], suggestions: [], change: null,
  changes: { kind: "scored", jobs, ruledOut: 0, nothingWaiting: false }, waited: 0, asked: false,
});
const fromRun = (snapshot: LoadedSnapshot["snapshot"], lookup: RunLookup) =>
  renderToStaticMarkup(createElement(JobMatches, { source: "demo", staleAfter, snapshot, filters: { ...NO_FILTERS, query: "zzz" }, onFiltersChange: () => {}, fromRun: lookup }));
/** The ranks of the cards shown, in order. */
const cardRanks = (html: string) => [...html.matchAll(/<li><button type="button" class="job"[^>]*>.*?<span class="rank">#(\d+)<\/span>/g)].map((m) => Number(m[1]));

test("opened from a Score jobs run, Job matches shows exactly the jobs it scored that are still there, in fit order with their ranks, which run they are from, and the way back", () => {
  const ids = demo.jobs.map(({ id }) => id);
  // The search kept for the session would hide every job; the run's jobs show whatever it says.
  const html = fromRun(demo, { run: scoredRunFixture([ids[3]!, ids[0]!, "jgone"]) });
  // The first and fourth by fit, each keeping the rank it has among all jobs.
  expect(cardRanks(html)).toEqual([1, 4]);
  expect(html).toMatch(/<div class="fromrun"><p>The 3 jobs scored by Score jobs on \w+day, November 20, 2026 at [^.]+\. 1 of them isn&#x27;t in your job matches now\.<\/p><a class="link" href="#jobs">Show all jobs<\/a><\/div>/);
  expect(html).not.toContain('class="controls"');
  expect(html).not.toContain("Clear filters");
});

test("opened from a run that isn't in Activity any more, or while it is read, Job matches says so and shows no cards", () => {
  for (const [lookup, said] of [
    ["loading", "<p>Loading…</p>"],
    [{ run: null }, `<p class="notice">That run isn&#x27;t in Activity any more.</p><a class="link" href="#jobs">Show all jobs</a>`],
    [{ problem: "JobSleuth isn't answering." }, `<p class="notice" role="alert">The run history couldn&#x27;t be read. JobSleuth isn&#x27;t answering.</p><a class="link" href="#jobs">Show all jobs</a>`],
  ] as const) {
    const html = fromRun(demo, lookup);
    expect(html).toContain(said);
    expect(cardRanks(html)).toEqual([]);
  }
});

test("opened from a run, markup in its jobs shows as text", () => {
  const hostile = fixture("hostile-snapshot.json");
  const html = fromRun(hostile, { run: scoredRunFixture(hostile.jobs.map(({ id }) => id)) });
  expect(cardRanks(html)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(html).not.toMatch(/<(img|script|iframe)\b/);
});

test("the run a route names is shown only when it scored jobs", () => {
  const ids = demo.jobs.map(({ id }) => id);
  const named = scoredRunFixture([ids[0]!]);
  const found: PastRun = { ...named, id: "r2", type: "scrape", changes: { kind: "found", count: 3 } };
  expect(scoredRun(named)).toBe(named);
  expect(scoredRun(null)).toBeNull();
  expect(scoredRun(found)).toBeNull();
});
