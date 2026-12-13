import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Snapshot } from "../shared/snapshot";
import { ExternalLink } from "./chips";
import {
  ageText,
  ALERT_REASONS,
  comparedCompanies,
  missingAlerts,
  NO_RESEARCH,
  NOT_RESEARCHED,
  openApplicationsText,
  researchAgeText,
  STALE_PILL,
  UNREADABLE_PILL,
} from "./researchText";
import { Research } from "./Research";
import { safeLink } from "../shared/safeLink";
import { fixture } from "./testHelpers";

const render = (snapshot: Snapshot) => renderToStaticMarkup(createElement(Research, { snapshot }));
const demo = fixture("demo-snapshot.json");
const hostile = fixture("hostile-snapshot.json");
const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;");
const count = (html: string, part: string) => html.split(part).length - 1;
// The cards' markup, in the order they render.
const cards = (html: string) => html.split('<details class="research">').slice(1).map((d) => d.split("</details>")[0]!);
const notice = (html: string) => html.split('<section class="notice"')[1]?.split("</section>")[0];
// Every URL on the screen: research sources, then benefit items.
const urls = (s: Snapshot) => [
  ...s.research.flatMap((c) => c.sources.flatMap((src) => src.urls)),
  ...comparedCompanies(s.research).flatMap((c) => Object.values(c.benefits.items).flatMap((i) => (i.url ? [i.url] : []))),
];

test("the research gaps notice lists every alert with its reason, age and open applications", () => {
  const html = render(demo);
  const gaps = notice(html)!;
  expect(gaps).toContain("Research gaps");
  expect(count(gaps, "<li>")).toBe(demo.researchAlerts.length);
  for (const alert of demo.researchAlerts) {
    const age = alert.ageDays === null ? "" : ` · ${ageText(alert.ageDays)}`;
    const apps = openApplicationsText(alert.openApplicationIds, demo.applications);
    expect(gaps).toContain(`<li>${esc(alert.company)}: ${ALERT_REASONS[alert.reason]}${age} · ${esc(apps)}</li>`);
  }
  // The demo's one stale and two missing alerts, counted from what the notice shows.
  expect(count(gaps, ALERT_REASONS.stale)).toBe(demo.researchAlerts.filter((a) => a.reason === "stale").length);
  expect(count(gaps, ALERT_REASONS.missing)).toBe(missingAlerts(demo.researchAlerts).length);
  expect([count(gaps, ALERT_REASONS.stale), count(gaps, ALERT_REASONS.missing)]).toEqual([1, 2]);
});

test("no research alerts means no notice", () => {
  expect(notice(render({ ...demo, researchAlerts: [] }))).toBeUndefined();
});

test("one card per researched company, with its age, sources, links and network note", () => {
  const html = render(demo);
  const shown = cards(html);
  expect(shown.length).toBe(demo.research.length + missingAlerts(demo.researchAlerts).length);
  demo.research.forEach((c, i) => {
    const card = shown[i]!;
    expect(card).toContain(`<summary>${esc(c.company)} <span class="pills">`);
    expect(card).toContain(researchAgeText(c.fetchedDate, c.ageDays));
    for (const source of c.sources) {
      expect(card).toContain(`<h3>${esc(source.name)}</h3>`);
      if (source.notes !== "") expect(card).toContain(`<p>${esc(source.notes)}</p>`);
      for (const url of source.urls) expect(card).toContain(renderToStaticMarkup(createElement(ExternalLink, { url })));
    }
    if (c.networkNote === "") expect(card).not.toContain("Network:");
    else expect(card).toContain(`<p>Network: ${esc(c.networkNote)}</p>`);
  });
  const sourceUrls = demo.research.flatMap((c) => c.sources.flatMap((s) => s.urls));
  expect(sourceUrls.length).toBeGreaterThan(0);
  for (const url of sourceUrls) expect(html).toContain(`<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`);
});

test("the Stale and Unreadable pills follow the snapshot's own verdicts", () => {
  const html = render(demo);
  expect(count(html, `<span class="pill stale">${STALE_PILL}</span>`)).toBe(demo.research.filter((c) => c.stale).length);
  expect(html).not.toContain(UNREADABLE_PILL);
  const unreadable = render({ ...demo, research: demo.research.map((c) => ({ ...c, unreadable: true, stale: false })) });
  expect(count(unreadable, `<span class="pill unreadable">${UNREADABLE_PILL}</span>`)).toBe(demo.research.length);
  expect(unreadable).not.toContain(`<span class="pill stale">`);
});

test("each company the alerts say is missing gets a Not researched card with its open applications", () => {
  const shown = cards(render(demo)).slice(demo.research.length);
  const missing = missingAlerts(demo.researchAlerts);
  expect(shown.length).toBe(missing.length);
  missing.forEach((alert, i) => {
    expect(shown[i]).toContain(`<summary>${esc(alert.company)} <span class="pills"><span class="pill">${NOT_RESEARCHED}</span>`);
    expect(shown[i]).toContain(esc(openApplicationsText(alert.openApplicationIds, demo.applications)));
  });
});

test("the screen ends with the benefits comparison, and a snapshot with no research says so", () => {
  expect(render(demo)).toContain('<div class="tablewrap"');
  const empty = render({ ...demo, research: [], researchAlerts: [] });
  expect(empty).toContain(NO_RESEARCH);
  expect(empty).not.toContain('<details class="research">');
});

test("the hostile fixture's research and benefits show as text, and its non-web URLs are not links", () => {
  const html = render(hostile);
  for (const markup of ["<script>alert(1)</script>", "<svg onload=alert(1)>", "<iframe src=javascript:alert(1)></iframe>", "<b onmouseover=alert(1)>bold</b>", '<a href="javascript:alert(1)">click</a>']) {
    expect(html).toContain(esc(markup));
  }
  for (const tag of ["<script", "<svg", "<iframe", "<img", "<b "]) expect(html).not.toContain(tag);
  expect(html).not.toContain('href="javascript');
  expect(html).not.toMatch(/href="\s*javascript/i);
  const all = urls(hostile);
  const linked = all.filter((url) => safeLink(url) !== null);
  expect(linked.length).toBeLessThan(all.length);
  expect(count(html, "<a ")).toBe(linked.length);
  for (const url of all.filter((u) => safeLink(u) === null)) expect(html).toContain(`${esc(url)}`);
  expect(html).toContain(`${esc(" JavaScript:alert(document.cookie)")} (not a web address)`);
  expect(html).toContain("Posting (not a web address: javascript:alert(1))");
  // Every company, alert and benefit value is there as escaped text.
  for (const c of hostile.research) expect(html).toContain(esc(c.company));
  for (const a of hostile.researchAlerts) expect(html).toContain(esc(a.company));
  for (const c of comparedCompanies(hostile.research)) {
    for (const item of Object.values(c.benefits.items)) if (item.value.trim() !== "") expect(html).toContain(esc(item.value));
    expect(html).toContain(esc(c.benefits.region!));
    expect(html).toContain(esc(c.benefits.notes));
    for (const ask of c.benefits.askRecruiter) expect(html).toContain(esc(ask));
  }
});
