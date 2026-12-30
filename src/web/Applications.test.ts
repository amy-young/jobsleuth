import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { documentHref } from "../shared/documents";
import type { Snapshot } from "../shared/snapshot";
import { Applications, PostingLinkForm } from "./Applications";
import type { RunAnswer } from "../shared/run";
import { RunContext } from "./RunContext";
import {
  APPLICATION_MISSING,
  dateLabel,
  draftEntries,
  daysQuietText,
  draftAgeText,
  FOLLOWUP_DUE,
  followupsSentText,
  NO_APPLICATIONS,
  NO_DRAFTS,
  NO_FOLLOWUPS,
  stageText,
  staleText,
  reviewedFitText,
} from "./applicationText";
import {
  closingHeading,
  closingSourceText,
  closingWithinWindow,
  daysLeftText,
  noDeadlineText,
  noneClosingText,
} from "./closingWindow";
import { APP_SORTS, type AppFilters, filterAndSortApplications, NO_APP_FILTERS, noApplicationsMatchText } from "./filterAndSortApplications";
import { listFollowups } from "./followups";
import { formatSnapshotDate } from "./formatSnapshotDate";
import { safeLink } from "../shared/safeLink";
import { fixture, withClosing } from "./testHelpers";

const render = (snapshot: Snapshot, filters: Partial<AppFilters> = {}) =>
  renderToStaticMarkup(
    createElement(Applications, { snapshot, filters: { ...NO_APP_FILTERS, ...filters }, onFiltersChange: () => {} }),
  );
const demo = fixture("demo-snapshot.json");

// One application's markup: its list item, found by its position on screen.
const entry = (html: string, index: number) => html.split(/<li class="app"[^>]*>/)[index + 1]!.split("</li>")[0]!;
// The closing-soon items' markup, in the order they render.
const closings = (html: string) => html.split('<li class="closing-item">').slice(1).map((li) => li.split("</li>")[0]!);
// The "All applications" section's markup; the closing-soon section above it and the drafts below are left out.
const appsSection = (html: string) =>
  html.split('<section aria-labelledby="apps-heading">')[1]!.split("</section>")[0]!;
// The companies of the application cards, in order.
const shownCompanies = (html: string) =>
  [...appsSection(html).matchAll(/<span class="company">([^<]*)<\/span>/g)].map((m) => m[1]);
// One draft's markup, by its position in the snapshot's drafts.
const draftEntry = (html: string, index: number) =>
  html.split('<li class="app draft">')[index + 1]!.split("</li>")[0]!;
// The drafts section's markup.
const draftsSection = (html: string) => html.split('<section class="drafts"')[1]!.split("</section>")[0]!;
const orphan = { applicationId: "orphan0000001", ageDays: 12, deadlineDays: null, stale: true };

test("every application shows its company, role, stage, reviewed fit and dates, most recent first", () => {
  const html = render(demo);
  expect(demo.applications.length).toBeGreaterThan(0);
  filterAndSortApplications(demo.applications, NO_APP_FILTERS).forEach((app, i) => {
    const li = entry(html, i);
    expect(li).toContain(`<span class="company">${app.company.replace("&", "&amp;")}</span>`);
    expect(li).toContain(`<span class="title">${app.role}</span>`);
    expect(li).toContain(`<span class="pill">${stageText(app)}</span>`);
    expect(li).toContain(`<span class="reviewedfit">${reviewedFitText(app.fit)}</span>`);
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

test("the reviewed fit looks and reads unlike the match card's score chip", () => {
  const html = render(demo);
  expect(html).not.toContain('class="score');
  expect(html).not.toMatch(/>\d+ fit</);
});

test("the search and sort sit above the list, each inside its visible label, with the sorts in order", () => {
  const html = render(demo, { sort: "deadline" });
  expect(html.indexOf('<div class="controls">')).toBeLessThan(html.indexOf('<ul class="apps">'));
  expect(html).toMatch(/<label class="search"><span>Search<\/span><input type="search"[^>]*\/><\/label>/);
  expect(html).toMatch(/<label class="sort"><span>Sort by<\/span><select>.*<\/select><\/label>/);
  const options = [...html.matchAll(/<option value="(\w+)"( selected="")?>([^<]*)<\/option>/g)];
  expect(options.map((m) => [m[1], m[3]])).toEqual(APP_SORTS.map(({ key, label }) => [key, label]));
  expect(options.filter((m) => m[2]).map((m) => m[1])).toEqual(["deadline"]);
});

test("a search and a sort narrow and reorder the cards, and the search box shows the query", () => {
  const html = render(demo, { query: "ai", sort: "fit" });
  expect(html).toContain('value="ai"');
  expect(shownCompanies(html)).toEqual(["Northwind Analytics", "Larkspur Health AI", "Quillmark (Quillmark Studio)"]);
});

test("a search that matches nothing says so and offers to clear it, never a blank list", () => {
  const html = render(demo, { query: "zebra" });
  expect(html).toContain(`<div class="notice" role="status"><p>${noApplicationsMatchText({ ...NO_APP_FILTERS, query: "zebra" })}</p>`);
  expect(html).toContain('<button type="button" class="clear">Clear search</button>');
  expect(appsSection(html)).not.toContain('class="apps"');
});

test("an empty applications list says there are none, with no search or sort, below the closing-soon section", () => {
  const html = render({ ...demo, applications: [] });
  expect(html).toContain(`<p class="notice" role="status">${NO_APPLICATIONS}</p>`);
  expect(html).toContain('<section class="closing"');
  expect(appsSection(html)).not.toContain('class="apps"');
  expect(html).not.toContain('class="controls"');
});

test("the demo's deadlines within its closing window show soonest first, with days left and where each comes from", () => {
  const html = render(demo);
  expect(html).toContain(`<h2 id="closing-heading">${closingHeading(demo.thresholds.closingWindowDays)}</h2>`);
  const rows = closingWithinWindow(demo);
  expect(rows.map((row) => row.item.company)).toEqual(["Bluefin Robotics", "Quillmark (Quillmark Studio)", "Orchard Labs"]);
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
  expect(items[0]).toContain("Scored match, not applied");
});

test("the heading and the empty notice name the snapshot's own window", () => {
  const html = render(withClosing(demo, [], 7));
  expect(html).toContain(`<h2 id="closing-heading">${closingHeading(7)}</h2>`);
  expect(html).toContain(`<p class="notice" role="status">${noneClosingText(7).replace("'", "&#x27;")}</p>`);
  expect(html).toContain("within 7 days");
  expect(html).not.toContain("30 days");
  expect(html).not.toContain('class="closings"');
});

test("under the closing-soon list or its empty line, a muted sentence says what lists no deadline, and none shows when all do", () => {
  const note = (snapshot: Snapshot) => `<p class="closingnote">${noDeadlineText(snapshot)}</p>`;
  const listed = render(demo);
  expect(listed).toContain(`</ul>${note(demo)}</section>`);
  expect(noDeadlineText(demo)).toContain("3 of 4 open applications and 4 of 6 scored jobs");
  const empty = withClosing(demo, [], 7);
  expect(render(empty)).toContain(`</p>${note(empty)}</section>`);
  const allListed = {
    ...demo,
    jobs: demo.jobs.map((j) => ({ ...j, deadline: "2026-12-24" })),
    closingSoon: { ...demo.closingSoon, coverage: { ...demo.closingSoon.coverage, trackerWithDeadline: demo.closingSoon.coverage.trackerOpen } },
  };
  expect(render(allListed)).not.toContain("closingnote");
  expect(render(allListed)).not.toContain("No deadline is listed");
});

test("a 1-day window reads in the singular on the page", () => {
  const html = render(withClosing(demo, [], 1));
  expect(html).toContain('<h2 id="closing-heading">Closing within 1 day</h2>');
  expect(html).toContain("Nothing closes within 1 day of the snapshot&#x27;s date.");
});

test("each draft names its application and its age, and the one at exactly the snapshot's threshold is marked stale", () => {
  const html = render(demo);
  expect(html.indexOf('id="closing-heading"')).toBeLessThan(html.indexOf('id="apps-heading"'));
  expect(html.indexOf('id="apps-heading"')).toBeLessThan(html.indexOf('id="drafts-heading"'));
  const app = (id: string) => demo.applications.find((a) => a.id === id)!;
  const stale = demo.drafts.findIndex((d) => d.ageDays === demo.thresholds.draftStaleDays);
  const fresh = demo.drafts.findIndex((d) => d.ageDays === 5);
  expect(demo.drafts[stale]!.stale).toBe(true);
  expect(demo.drafts[fresh]!.stale).toBe(false);
  expect(demo.thresholds.draftStaleDays).toBe(7);

  const staleLi = draftEntry(html, stale);
  expect(staleLi).toContain(app(demo.drafts[stale]!.applicationId).company.replace("&", "&amp;"));
  expect(staleLi).toContain(app(demo.drafts[stale]!.applicationId).role);
  expect(staleLi).toContain("Drafted 7 days ago");
  expect(staleLi).toContain(`<span class="pill stale">${staleText(7)}</span>`);

  const freshLi = draftEntry(html, fresh);
  expect(freshLi).toContain(app(demo.drafts[fresh]!.applicationId).company);
  expect(freshLi).toContain(app(demo.drafts[fresh]!.applicationId).role);
  expect(freshLi).toContain("Drafted 5 days ago");
  expect(freshLi).not.toContain("Stale");
});

test("the stale mark's threshold comes from the snapshot", () => {
  const html = render({ ...demo, thresholds: { ...demo.thresholds, draftStaleDays: 3 } });
  expect(html).toContain(staleText(3));
  expect(html).not.toContain(staleText(7));
});

test("a draft whose application is not in the snapshot still shows, and says so", () => {
  for (const applications of [demo.applications, []]) {
    const section = draftsSection(render({ ...demo, applications, drafts: [orphan] }));
    expect(section).toContain(`<span class="title">${APPLICATION_MISSING}</span>`);
    expect(section).toContain(`<span class="appid">orphan0000001</span>`);
    expect(section).toContain(draftAgeText(12));
    expect(section).toContain(staleText(demo.thresholds.draftStaleDays));
  }
});

test("an empty drafts list says there are none", () => {
  const section = draftsSection(render({ ...demo, drafts: [] }));
  expect(section).toContain(`<p class="notice" role="status">${NO_DRAFTS}</p>`);
  expect(section).not.toContain("<li");
});

test("the applications search does not filter the drafts", () => {
  const section = draftsSection(render(demo, { query: "zebra" }));
  demo.drafts.forEach((_, i) => expect(draftEntry(section, i)).toContain(draftAgeText(demo.drafts[i]!.ageDays)));
});

// The follow-ups section's markup, and its list items in screen order.
const followupsSection = (html: string) => html.slice(html.indexOf('<section class="followups"'));
const followupItems = (html: string) =>
  followupsSection(html)
    .split('<li class="app followup">')
    .slice(1)
    .map((li) => li.split("</li>")[0]!);

test("every follow-up names its application, with its days quiet, follow-ups sent and action, the longest quiet first", () => {
  const html = render(demo);
  expect(html.indexOf('id="drafts-heading"')).toBeLessThan(html.indexOf('id="followups-title"'));
  const items = followupItems(html);
  expect(items).toHaveLength(demo.followups.length);
  const byQuiet = [...demo.followups].sort((a, b) => b.daysQuiet - a.daysQuiet);
  byQuiet.forEach((followup, i) => {
    const app = demo.applications.find((a) => a.id === followup.applicationId)!;
    const li = items[i]!;
    expect(li).toContain(`<span class="company">${app.company.replace("&", "&amp;")}</span>`);
    expect(li).toContain(`<span class="title">${app.role}</span>`);
    expect(li).toContain(daysQuietText(followup.daysQuiet));
    expect(li).toContain(followupsSentText(followup.followupsSent));
    expect(li).toContain(`<span class="action">${followup.action}</span>`);
    expect(li).not.toContain(FOLLOWUP_DUE);
  });
});

test("due follow-ups are marked in words and come first; an orphan shows its own fields and says its application is missing", () => {
  const [larkspur, northwind] = demo.followups;
  const orphanFollowup = { ...northwind!, applicationId: "orphan0000000", due: true, daysQuiet: 2, action: "chase recruiter" };
  const items = followupItems(
    render({ ...demo, followups: [{ ...larkspur!, daysQuiet: 40 }, orphanFollowup, { ...northwind!, due: true, daysQuiet: 5 }] }),
  );
  expect(items.map((li) => li.includes(FOLLOWUP_DUE))).toEqual([true, true, false]);
  expect(items[0]).toContain(daysQuietText(5));
  expect(items[1]).toContain(`<span class="title">${APPLICATION_MISSING}</span>`);
  expect(items[1]).toContain(orphanFollowup.applicationId);
  expect(items[1]).toContain(daysQuietText(orphanFollowup.daysQuiet));
  expect(items[1]).toContain(followupsSentText(orphanFollowup.followupsSent));
  expect(items[1]).toContain(orphanFollowup.action);
  expect(items[2]).toContain(daysQuietText(40));
});

// A fictional tracker closing item, within the demo's window, naming this applicationId.
const trackerClosing = (applicationId: string) => ({ ...demo.closingSoon.items[0]!, where: "tracker" as const, applicationId, days: 3 });

test("when two applications share an id, the draft, the follow-up and the closing item all name the first", () => {
  const app = demo.applications[0]!;
  const second = { ...app, company: "Second Harbor Labs", bucket: "Interview" as const, status: "onsite" };
  const snapshot = withClosing(
    {
      ...demo,
      applications: [app, second],
      drafts: [{ ...orphan, applicationId: app.id }],
      followups: [{ ...demo.followups[0]!, applicationId: app.id }],
    },
    [trackerClosing(app.id)],
  );
  expect(draftEntries(snapshot)[0]!.app).toBe(app);
  expect(listFollowups(snapshot.followups, snapshot.applications)[0]!.application).toBe(app);
  expect(closingWithinWindow(snapshot)[0]!.application).toBe(app);

  const html = render(snapshot);
  const company = app.company.replace("&", "&amp;");
  for (const section of [draftsSection(html), followupsSection(html)]) {
    expect(section).toContain(company);
    expect(section).not.toContain(second.company);
  }
  expect(closings(html)[0]).toContain(stageText(app));
});

test("an empty follow-ups list says there are none", () => {
  const html = render({ ...demo, followups: [] });
  expect(followupsSection(html)).toContain(`<p class="notice" role="status">${NO_FOLLOWUPS}</p>`);
  expect(followupItems(html)).toHaveLength(0);
});

test("the applications search does not filter the follow-ups", () => {
  expect(followupItems(render(demo, { query: "zebra" }))).toHaveLength(demo.followups.length);
});

test("markup in the applications, closing-soon, drafts and follow-ups text shows as text, and only http links are links", () => {
  const hostile = fixture("hostile-snapshot.json");
  const html = render(hostile);
  expect(draftsSection(html)).toContain("&lt;iframe src=javascript:alert(1)&gt;&lt;/iframe&gt;");
  expect(followupsSection(html)).toContain("&lt;iframe src=javascript:alert(1)&gt;&lt;/iframe&gt;");
  expect(followupsSection(html)).toContain("&lt;svg onload=alert(1)&gt;");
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
  // Besides the document links and the links to an application's job, each to JobSleuth's own address.
  const jobLinks = html.split('<a href="#jobs/job/').length - 1;
  expect(jobLinks).toBeGreaterThan(0);
  expect(html.split("<a ").length - 1 - docLinks(html).length - jobLinks).toBe(linked.length);
  expect(html).toContain("Posting link (not a web address):  JavaScript:alert(document.cookie)");
  expect(html).toContain("Posting link (not a web address): &lt;a href=&quot;javascript:alert(1)&quot;&gt;click&lt;/a&gt;");
});

test("markup in the search box and in a no-match notice shows as text", () => {
  const hostile = fixture("hostile-snapshot.json");
  for (const query of ["<svg onload", "<script>alert(1)</script> nothing"]) {
    const html = render(hostile, { query });
    expect(html).toContain(`value="${query.replaceAll("<", "&lt;").replaceAll(">", "&gt;")}"`);
    expect(html).not.toContain("<svg");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<iframe");
  }
  expect(render(hostile, { query: "<script>alert(1)</script> nothing" })).toContain("No applications for “&lt;script&gt;");
});

// The document links in one card's markup: href and text.
const docLinks = (html: string) =>
  [...html.matchAll(/<a class="link" href="([^"]*)" target="_blank" rel="noopener noreferrer">([^<]*)<\/a>/g)].map(([, href, text]) => ({ href, text }));

test("each application links to the CV and cover letter it lists, and nothing when it lists neither", () => {
  const html = render(demo);
  filterAndSortApplications(demo.applications, NO_APP_FILTERS).forEach((app, i) => {
    const links = [
      ...(app.cv ? [{ href: documentHref(app.id, "cv"), text: "Open CV" }] : []),
      ...(app.coverLetter ? [{ href: documentHref(app.id, "coverLetter"), text: "Open cover letter" }] : []),
    ];
    expect(docLinks(entry(html, i))).toEqual(links);
    expect(entry(html, i).includes('class="docs"')).toBe(links.length > 0);
  });
  expect(demo.applications.some((app) => !app.cv && !app.coverLetter)).toBe(true);
});

/** The screen in a page that has heard this from the server about runs. */
const withRuns = (answer: RunAnswer | null) =>
  renderToStaticMarkup(
    createElement(
      RunContext.Provider,
      { value: { answer, shown: null, start: async () => null, stop: async () => null, reply: async () => null, answerQuestion: async () => null, answerChange: async () => null, dismiss: () => {}, snapshotRefreshes: 0 } },
      createElement(Applications, { snapshot: demo, filters: NO_APP_FILTERS, onFiltersChange: () => {} }),
    ),
  );

test("Start with a posting link comes first: a labelled posting link box and Add a job, described by the line saying Review fit and draft follows, off with the one reason while a run can't start", () => {
  const on = withRuns({ unavailable: null, run: null });
  const hint = on.match(/<p class="sub" id="([^"]+)">JobSleuth adds the job to your job matches and scores it first\. Then you can review fit and draft it from there\.<\/p>/)![1];
  expect(on).toStartWith(
    `<section aria-labelledby="apply-heading"><h2 id="apply-heading">Start with a posting link</h2><form class="runbar"><label class="focus"><span>Posting link</span><input type="text" inputMode="url" autoComplete="off" spellcheck="false" value=""/></label><button type="submit" class="primary" aria-describedby="${hint}">Add a job</button><p class="sub" id="${hint}">`,
  );
  const off = withRuns({ unavailable: "Set JOB_SEARCH_DIR to your AI Job Search folder to use this.", run: null });
  const [, id, offHint] = off.match(/<button type="submit" class="primary" disabled="" aria-describedby="([^" ]+) ([^"]+)">Add a job<\/button>/)!;
  expect(off).toContain(`<span id="${id}">Set JOB_SEARCH_DIR to your AI Job Search folder to use this.</span>`);
  expect(off).toContain(`<p class="sub" id="${offHint}">`);
});

test("Start with a posting link starts Add a job, never Review fit and draft, with the link as postingLink writes it; a refused link, or a run that can't start, starts nothing", async () => {
  const started: unknown[][] = [];
  const done: (string | null)[] = [];
  const submit = (link: string, reason: string | null = null) =>
    PostingLinkForm({ id: "p", link, onLinkChange: () => {}, reason, refusal: null, start: async (...args) => (started.push(args), null), onDone: (refused) => done.push(refused) }).props.onSubmit({
      preventDefault() {},
    });
  await submit(" HTTPS://careers.example.com/fernhollow/jobs/4821 ");
  expect(started).toEqual([["add", { posting: "https://careers.example.com/fernhollow/jobs/4821" }]]);
  await submit("javascript:alert(1)");
  await submit("https://careers.example.com/a", "Score jobs is running.");
  expect(started).toHaveLength(1);
  expect(done).toEqual([null, "Only http and https links can be used."]);
});

test("an application whose posting is one of the job matches links to that job, with its fit, named by the job; one whose posting isn't has no link", () => {
  const snapshot = fixture("add-job-applied-snapshot.json");
  const html = appsSection(render(snapshot));
  expect(html).toContain(
    '<span class="appjob"><a href="#jobs/job/jadd5e1f0c0a1" aria-label="On your job matches · 81 fit: Data Programme Lead at Fernhollow Trust">On your job matches · 81 fit</a></span>',
  );
  const unscored = { ...snapshot, jobs: snapshot.jobs.map((job) => (job.id === "jadd5e1f0c0a1" ? { ...job, score: null } : job)) };
  expect(appsSection(render(unscored))).toContain(">On your job matches · Not scored</a>");
  const fernhollow = (html: string) => html.split('aria-label="Fernhollow Trust — Data Programme Lead">')[1]!.split("</li>")[0]!;
  expect(fernhollow(html)).toContain('class="appjob"');
  expect(fernhollow(appsSection(render({ ...snapshot, jobs: snapshot.jobs.filter((job) => job.id !== "jadd5e1f0c0a1") })))).not.toContain('class="appjob"');
});

test("opened at an application, its card stays whatever the search, focusable and named by its company and role", () => {
  const draft = demo.applications.find(({ bucket }) => bucket === "Drafted")!;
  const html = renderToStaticMarkup(
    createElement(Applications, { snapshot: demo, filters: { ...NO_APP_FILTERS, query: "zebra" }, onFiltersChange: () => {}, target: draft.id }),
  );
  expect(shownCompanies(html)).toEqual([draft.company]);
  expect(appsSection(html)).toContain(`<li class="app" tabindex="-1" aria-label="${draft.company} — ${draft.role}">`);
  expect(appsSection(html)).not.toContain("Clear search");
});
