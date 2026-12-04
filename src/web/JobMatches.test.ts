import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { LoadedSnapshot, PayVerdict, Snapshot } from "../shared/snapshot";
import { JobMatches } from "./JobMatches";
import { PAY_VERDICTS } from "./pay";

const fixture = (name: string) => JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures", name), "utf8")) as Snapshot;
const render = (loaded: LoadedSnapshot) => renderToStaticMarkup(createElement(JobMatches, loaded));
const demo = fixture("demo-snapshot.json");

test("lists the jobs by fit, highest first, whatever the snapshot order", () => {
  // The demo file is already in fit order; reversed, the screen has to do the ranking.
  const html = render({ source: "demo", snapshot: { ...demo, jobs: [...demo.jobs].reverse() } });
  const positions = ["AI Enablement Lead", "Deployment Strategist", "AI Operations Program Manager",
    "Product Marketing Manager, AI", "Senior UX Researcher, AI Products", "Consumer Insights Manager"].map((t) => html.indexOf(t));
  expect(positions.every((p) => p >= 0)).toBe(true);
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
});

// One card's markup: from the start of the card holding this title to its end.
const card = (html: string, title: string) => {
  const at = html.indexOf(title);
  return html.slice(html.lastIndexOf('<li class="job">', at), html.indexOf("</li>", at));
};

test("each match is a card with its rank, company, score chip, title, fit bar and pay chip", () => {
  const html = render({ source: "demo", snapshot: demo });
  expect(html).toStartWith('<ol class="grid">');
  const top = card(html, "AI Enablement Lead");
  for (const part of ["#1", "Northwind Analytics", '<span class="score">84 fit</span>', "<h3>AI Enablement Lead</h3>",
    'style="width:84%"', '<span class="paychip accent">$185K–$230K · Target</span>']) expect(top).toContain(part);
  expect(card(html, "AI Operations Program Manager")).toContain('<span class="paychip good">');
  expect(card(html, "Consumer Insights Manager")).toContain("#6");
  expect(card(html, "Consumer Insights Manager")).toContain('<span class="paychip bad">$110K–$150K · Total comp, below floor</span>');
  expect(card(html, "Senior UX Researcher, AI Products")).toContain('<span class="paychip none">No pay listed</span>');
});

test("each card shows its location with the pin icon and a location chip in plain English", () => {
  const html = render({ source: "demo", snapshot: demo });
  const top = card(html, "AI Enablement Lead");
  expect(top).toContain('<div class="place"><span><svg class="ico"');
  expect(top).toContain('</svg>United States</span><span class="flag good">Location OK</span></div>');
  const flagged = demo.jobs.find((job) => job.locationFlag?.category === "office days unstated")!;
  expect(card(html, flagged.title)).toContain('<span class="flag check">Office days unstated</span>');
});

test("every flagged location is a blue check chip, whatever its category, and red is left to below-floor pay", () => {
  const html = render({ source: "demo", snapshot: demo });
  const flagged = demo.jobs.filter((job) => job.locationVerdict === "FLAG");
  expect(flagged.length).toBeGreaterThanOrEqual(2);
  for (const job of flagged) expect(card(html, job.title)).toContain('<span class="flag check">');
  expect(html).not.toContain('class="flag bad"');
  expect(card(html, "Consumer Insights Manager")).toContain('<span class="paychip bad">');
});

test("an unchecked location is grey, and a job with no location still renders a full card", () => {
  const [first] = demo.jobs;
  const jobs = [{ ...first!, id: "a", title: "Unchecked", locationVerdict: null, locationFlag: null },
    { ...first!, id: "b", title: "Nowhere", location: null }];
  const html = render({ source: "demo", snapshot: { ...demo, jobs } });
  expect(card(html, "Unchecked")).toContain('<span class="flag none">Location not checked</span>');
  const nowhere = card(html, "Nowhere");
  for (const part of ["<h3>Nowhere</h3>", '<span class="paychip accent">', "</svg>Location not listed</span>",
    '<span class="flag good">Location OK</span>']) expect(nowhere).toContain(part);
});

test("a match with no score says Not scored and has an empty fit bar", () => {
  const [first] = demo.jobs;
  const html = render({ source: "demo", snapshot: { ...demo, jobs: [{ ...first!, score: null }] } });
  expect(html).toContain('<span class="score none">Not scored</span>');
  expect(html).toContain('style="width:0%"');
  expect(html).not.toContain(" fit<");
});

// A raw verdict code is on screen when it is text in the markup, or anywhere at all when it has an underscore.
const showsRawCode = (html: string) =>
  Object.keys(PAY_VERDICTS).some((code) => html.includes(`>${code}<`) || html.includes(` ${code} `) || (code.includes("_") && html.includes(code)));

test("no pay verdict reaches the screen as its raw code", () => {
  const [first] = demo.jobs;
  const jobs = (Object.keys(PAY_VERDICTS) as PayVerdict[]).map((verdict, i) => ({ ...first!, id: `j${i}`, pay: { ...first!.pay!, verdict } }));
  const html = render({ source: "demo", snapshot: { ...demo, jobs } });
  expect(showsRawCode(html)).toBe(false);
  expect(showsRawCode(html.replace("· Below floor", "· below_floor"))).toBe(true);
  expect(showsRawCode(html.replace("· Target", "· target "))).toBe(true);
});

test("no location verdict or raw category reaches the screen", () => {
  const [first] = demo.jobs;
  const jobs = [{ ...first!, id: "a", locationVerdict: "FLAG" as const, locationFlag: { category: "onsite_4_plus_days", reason: null } },
    { ...first!, id: "b", locationVerdict: "PASS" as const }];
  const html = render({ source: "demo", snapshot: { ...demo, jobs } });
  expect(html).toContain("Onsite 4 plus days");
  expect(html).not.toContain("onsite_4_plus_days");
  expect(html).not.toContain(">PASS<");
  expect(html).not.toContain(">FLAG<");
});

test("the fit verdict and the language flag stay off the cards", () => {
  const [first] = demo.jobs;
  const job = { ...first!, verdict: "Strong Fit", languageFlag: { note: "Requires German" } };
  const html = render({ source: "demo", snapshot: { ...demo, jobs: [job] } });
  expect(html).not.toContain("Strong Fit");
  expect(html).not.toContain("Requires German");
  const reasons = demo.jobs.flatMap((j) => (j.locationFlag?.reason ? [j.locationFlag.reason] : []));
  expect(reasons.length).toBeGreaterThan(0);
  const all = render({ source: "demo", snapshot: demo });
  for (const reason of reasons) expect(all).not.toContain(reason);
});

test("markup in a snapshot shows as text", () => {
  const html = render({ source: "own", snapshot: fixture("hostile-snapshot.json") });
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
