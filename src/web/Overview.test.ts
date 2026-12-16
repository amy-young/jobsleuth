import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Snapshot } from "../shared/snapshot";
import { NO_FILTERS } from "./filterAndSortJobs";
import { JobMatches } from "./JobMatches";
import { Overview } from "./Overview";
import { TOP_MATCH_RULE } from "./topMatch";
import { fixture, staleAfter, verdictFor } from "./testHelpers";

const render = (snapshot: Snapshot) => renderToStaticMarkup(createElement(Overview, { snapshot }));
const demo = fixture("demo-snapshot.json");
const hostile = fixture("hostile-snapshot.json");
const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;");
const between = (html: string, from: string, to: string) => html.split(from).slice(1).map((part) => part.split(to)[0]!);

// A second snapshot built from the demo, with every number and name the overview shows changed: fewer jobs, other
// scores, companies and titles, another Drafted count and another number of research entries. None is tracked and every
// location fits, and each verdict follows its score, so the two Good or Strong matches (91 and 70) are Top matches.
const other: Snapshot = {
  ...demo,
  jobs: demo.jobs.slice(0, 4).map((j, i) => ({
    ...j,
    id: `other-${i}`,
    company: ["Zephyr Mills", "Copperline Foods", "Harbor & Pine", "Kestrel Works"][i]!,
    title: ["Data Steward", "Research Ops Lead", "Field Analyst", "Program Coordinator"][i]!,
    score: [55, 91, 70, 40][i]!,
    verdict: verdictFor([55, 91, 70, 40][i]!),
    tracked: null,
    locationVerdict: "PASS" as const,
  })),
  // They keep the demo's posting addresses, so none of the demo's applications comes with them.
  applications: [],
  stats: { ...demo.stats, buckets: { ...demo.stats.buckets, Drafted: 5 } },
  research: [...demo.research, demo.research[0]!],
};

/** Everything the screen says that comes from the snapshot, and the fixed text around it. */
function read(html: string) {
  const tiles = between(html, '<li class="metric">', "</li>").map((tile) => ({
    tone: tile.match(/class="tile (\w+)"/)![1],
    label: tile.match(/<\/svg><\/span>([^<]*)<\/span>/)![1],
    value: tile.match(/<strong>([^<]*)<\/strong>/)![1],
    caption: tile.match(/<span class="sub">([^<]*)<\/span>/)![1],
  }));
  const bars = between(html, '<li class="barrow">', "</li>").map((row) => ({
    label: row.match(/<span class="barlabel">(.*?)<\/span>/)![1],
    width: row.match(/style="width:(\d+)%"/)![1],
    score: row.match(/<b>([^<]*)<\/b>/)![1],
  }));
  const cards = between(html, '<button type="button" class="job"', "</button>").map((card) => ({
    company: card.match(/<span class="rank">#(\d+)<\/span> ([^<]*)<\/span>/)!.slice(1),
    title: card.match(/<span class="title">([^<]*)<\/span>/)![1],
  }));
  const viewAll = html.match(/<a class="link" href="#jobs">([^<]*)<\/a>/)![1];
  return { tiles, bars, cards, viewAll };
}

test("every number and name comes from the snapshot, and the fixed text stays the same", () => {
  const a = read(render(demo));
  expect(a.tiles).toEqual([
    { tone: "violet", label: "Scored matches", value: "6", caption: "Passed search criteria" },
    { tone: "mint", label: "Top fit score", value: "84", caption: "Northwind Analytics" },
    { tone: "amber", label: "Drafted applications", value: "2", caption: "Awaiting submission" },
    { tone: "blue", label: "Researched companies", value: "2", caption: "Benefits on file" },
  ]);
  expect(a.bars).toEqual([
    { label: "Northwind Analytics — AI Enablement Lead", width: "84", score: "84" },
    { label: "Larkspur Health AI — Deployment Strategist", width: "78", score: "78" },
    { label: "Bluefin Robotics — AI Operations Program Manager", width: "74", score: "74" },
  ]);
  // The tile and the bars are fit alone; the cards are the Top matches, here only Orchard Labs, with its own rank.
  expect(a.cards).toEqual([{ company: ["5", "Orchard Labs"], title: "Senior UX Researcher, AI Products" }]);
  expect(a.viewAll).toBe("View all 6");

  const b = read(render(other));
  expect(b.tiles).toEqual([
    { tone: "violet", label: "Scored matches", value: "4", caption: "Passed search criteria" },
    { tone: "mint", label: "Top fit score", value: "91", caption: "Copperline Foods" },
    { tone: "amber", label: "Drafted applications", value: "5", caption: "Awaiting submission" },
    { tone: "blue", label: "Researched companies", value: "3", caption: "Benefits on file" },
  ]);
  expect(b.bars).toEqual([
    { label: "Copperline Foods — Research Ops Lead", width: "91", score: "91" },
    { label: "Harbor &amp; Pine — Field Analyst", width: "70", score: "70" },
    { label: "Zephyr Mills — Data Steward", width: "55", score: "55" },
  ]);
  expect(b.cards).toEqual([
    { company: ["1", "Copperline Foods"], title: "Research Ops Lead" },
    { company: ["2", "Harbor &amp; Pine"], title: "Field Analyst" },
  ]);
  expect(b.viewAll).toBe("View all 4");

  for (const html of [render(demo), render(other)]) {
    expect(html).toStartWith('<p class="lead">Where your search stands, from this snapshot.</p>');
    expect(html).toContain("<h2>Top fit scores</h2>");
    expect(html).toContain("<h2>Top matches</h2>");
  }
});

// The demo with every job untracked and no applications, every location passing and no pay below the floor, so every job, each a Good or Strong match,
// qualifies; Larkspur's pay only meets the floor, so Bluefin (74, optimum) goes ahead of it (78) in Top match order.
const qualifying: Snapshot = {
  ...demo,
  applications: [],
  jobs: demo.jobs.map((j) => ({
    ...j,
    tracked: null,
    locationVerdict: "PASS" as const,
    pay: j.company === "Larkspur Health AI" ? { ...j.pay!, verdict: "floor" as const } : j.pay?.verdict.endsWith("below_floor") ? null : j.pay,
  })),
};

test("the top matches are the match list's cards, with their chips and the one details dialog", () => {
  const html = render(qualifying);
  expect(html.match(/<li><button type="button" class="job" aria-haspopup="dialog" aria-describedby="[^"]+">/g)?.length).toBe(3);
  expect(read(html).cards).toEqual([
    { company: ["1", "Northwind Analytics"], title: "AI Enablement Lead" },
    { company: ["3", "Bluefin Robotics"], title: "AI Operations Program Manager" },
    { company: ["2", "Larkspur Health AI"], title: "Deployment Strategist" },
  ]);
  expect(read(html).bars.map(({ score }) => score)).toEqual(["84", "78", "74"]);
  const top = between(html, '<button type="button" class="job"', "</button>")[0]!;
  for (const part of ['<span class="score">84 fit</span>', '<span class="place">', '</svg>Fits your location rules</span>',
    '<span class="paychip accent">$185K–$230K · Target</span>']) expect(top).toContain(part);
  expect(html).toMatch(/<\/ol>(<span id="[^"]+" hidden="">[^<]*<\/span>){2}<dialog aria-labelledby="detail-title"><\/dialog>/);
});

test("the top matches carry the match list's fit label, reason line and Top match tag for the same jobs", () => {
  const cards = (html: string) => between(html, '<button type="button" class="job"', "</button>").map((c) => c.replace(/aria-describedby="[^"]*"/, ""));
  const filters = { ...NO_FILTERS, topOnly: true };
  const list = renderToStaticMarkup(createElement(JobMatches, { source: "demo", staleAfter, snapshot: qualifying, filters, onFiltersChange: () => {} }));
  const overview = cards(render(qualifying));
  expect(overview.length).toBe(3);
  expect(overview).toEqual(cards(list).slice(0, 3));
  for (const part of ["fitlabel", 'class="reason"', 'class="toptag"']) expect(overview.some((c) => c.includes(part))).toBe(true);
});

test("View all goes to the match list, and the ask panel is only a link to the reports", () => {
  const html = render(demo);
  expect(html).toContain('<a class="link" href="#jobs">View all 6</a>');
  const ask = between(html, '<section class="box ask">', "</section>")[0]!;
  expect(ask).toContain("<h2>Ask your job search</h2>");
  expect(ask).toContain('<a class="link" href="#reports">Open Reports</a>');
  for (const tag of ["<input", "<form", "<button", "<textarea"]) expect(ask).not.toContain(tag);
});

test("with fewer than three Top matches, or none, the screen shows what there is and says so, with no empty list", () => {
  const none = render({ ...demo, jobs: [] });
  expect(none).toContain("No scored matches in this snapshot.");
  expect(none).toContain(esc(`No Top matches. ${TOP_MATCH_RULE}`));
  expect(none).toContain('<a class="link" href="#jobs">View all 0</a>');
  expect(none).not.toContain('class="bars"');
  expect(none).not.toContain('class="grid"');
  expect(none).toContain('<dialog aria-labelledby="detail-title"></dialog>');

  const two = render(other);
  expect(two).toContain("Only 2 jobs are Top matches in this snapshot.");
  expect(two.match(/class="barrow"/g)?.length).toBe(3);
  expect(two.match(/class="job"/g)?.length).toBe(2);
  expect(render(demo)).toContain("Only 1 job is a Top match in this snapshot.");
});

test("the hostile fixture's tiles, bars and cards show as text", () => {
  const html = render(hostile);
  for (const markup of ["<img src=x onerror=alert(1)>", "<script>alert(1)</script>", "<svg onload=alert(1)>",
    "<iframe src=javascript:alert(1)></iframe>"]) expect(html).toContain(esc(markup));
  for (const tag of ["<script", "<svg onload", "<iframe", "<img"]) expect(html).not.toContain(tag);
  expect(html).not.toMatch(/href="\s*javascript/i);
  expect([...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual(["#jobs", "#reports"]);
});
