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

test("every pay verdict shows its words and colour, never its code", () => {
  const [first] = demo.jobs;
  const jobs = (Object.entries(PAY_VERDICTS) as [PayVerdict, { label: string; tone: string }][]).map(([verdict], i) => ({
    ...first!, id: `j${i}`, title: `Role ${i}`, pay: { ...first!.pay!, verdict },
  }));
  const html = render({ source: "demo", snapshot: { ...demo, jobs } });
  jobs.forEach((job, i) => {
    const { label, tone } = PAY_VERDICTS[job.pay.verdict];
    expect(card(html, `Role ${i}<`)).toContain(`<span class="paychip ${tone}">$185K–$230K · ${label}</span>`);
  });
  expect(showsRawCode(html)).toBe(false);
  expect(showsRawCode(html.replace("· Below floor", "· below_floor"))).toBe(true);
  expect(showsRawCode(html.replace("· Target", "· target "))).toBe(true);
});

test("the fit verdict and the language flag stay off the cards", () => {
  const [first] = demo.jobs;
  const job = { ...first!, verdict: "Strong Fit", languageFlag: { note: "Requires German" } };
  const html = render({ source: "demo", snapshot: { ...demo, jobs: [job] } });
  expect(html).not.toContain("Strong Fit");
  expect(html).not.toContain("Requires German");
});

test("markup in a snapshot shows as text", () => {
  const html = render({ source: "own", snapshot: fixture("hostile-snapshot.json") });
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<script");
  expect(html).not.toContain("<a ");
  expect(html).not.toContain('href="javascript:');
});
