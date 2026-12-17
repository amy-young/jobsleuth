import { afterAll, beforeAll, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runDocumentHref } from "../shared/documents";
import type { PastRun, Run } from "../shared/run";
import type { Snapshot } from "../shared/snapshot";
import { createApp } from "../server/app";
import { openDb, recentRuns } from "../server/db";
import { createRuns } from "../server/runs";
import { createWork } from "../server/work";
import { ended, JOB_SEARCH, setEnv, STAND_IN, until } from "../server/runTestHelpers";
import { fetchHistory } from "./runClient";
import { RunPanelView } from "./RunPanel";
import { RunHistoryView } from "./RunHistory";
import { DraftResult } from "./DraftResult";
import { reviewDraftLabel } from "./applicationText";
import { fixture } from "./testHelpers";
import { historyEmptyText, historyHeading, missingDocumentText, NOT_SUBMITTED, NOT_SUBMITTED_SHORT, REPORT_HEADING, SHOW_STEPS, TECHNICAL_DETAILS } from "./runText";

/** As React writes an attribute. */
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/'/g, "&#x27;").replace(/"/g, "&quot;");

// Times are local: run in a zone far from UTC, so a start shown in UTC would be wrong.
const savedTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Pacific/Auckland";
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

const past = (change: Partial<PastRun> = {}): PastRun => ({
  id: "r1", type: "rank", focus: null, status: "finished", startedAt: "2026-11-20T10:00:00.000Z", endedAt: "2026-11-20T10:03:05.000Z", summary: null, problem: null, documents: null, refused: [], suggestions: [], ...change,
});
const view = (runs: PastRun[] | null, problem: string | null = null, snapshot: Snapshot | null = null, live: Run | null = null) =>
  renderToStaticMarkup(createElement(RunHistoryView, { runs, problem, snapshot, live }));
const live = (change: Partial<Run> = {}): Run => ({
  id: "now", type: "scrape", status: "running", startedAt: "2026-11-21T01:00:00.000Z", endedAt: null, step: "Searching", focus: null, drafting: null, asks: [], refused: [], question: null, summary: null, problem: null, refresh: null, documents: null, suggestions: [], ...change,
});
/** Each row of the markup, its <li> whole. */
const rows = (html: string) => [...html.matchAll(/<li class="box pastrun[^"]*">.*?<\/li>(?=<li class="box pastrun|<\/ol>)/g)].map((m) => m[0]);
/** A row's button and what follows it. */
const toggle = (row: string) => row.match(/<button type="button" class="rowtoggle"[^>]*>(.*?)<\/button>/)![0];
const demo = fixture("demo-snapshot.json");

test("with no runs saved, Activity says so plainly", () => {
  const html = view([]);
  expect(html).toContain(`<p class="muted">${historyHeading}</p>`);
  expect(html).toContain(`<p class="notice">${historyEmptyText}</p>`);
  expect(historyEmptyText).toBe("No runs yet. Runs you start with Find jobs, Score jobs or Review fit and draft show here.");
  expect(html).not.toContain("<ol");
  expect(html).not.toContain("<h2");
});

test("runs are grouped under the owner's local day, with the full date and year, across local midnight, newest first", () => {
  // Both start on November 20 in UTC; in Auckland one is after midnight, the next day.
  const html = view([past({ id: "late", startedAt: "2026-11-20T11:30:00.000Z", endedAt: "2026-11-20T11:33:00.000Z" }), past({ id: "early", startedAt: "2026-11-20T10:30:00.000Z", endedAt: "2026-11-20T10:30:42.000Z" }), past({ id: "older", startedAt: "2026-11-19T10:30:00.000Z", endedAt: null, status: "interrupted" })]);
  expect([...html.matchAll(/<h2>(.*?)<\/h2>/g)].map((m) => m[1])).toEqual(["Saturday, November 21, 2026", "Friday, November 20, 2026", "Thursday, November 19, 2026"]);
  expect([...html.matchAll(/<span class="rowtime">(.*?)<\/span>/g)].map((m) => m[1])).toEqual(["12:30 AM · 3m 00s", "11:30 PM · 42s", "11:30 PM"]);
  expect(html.match(/<ol class="pastruns">/g)).toHaveLength(3);
});

test("each row is one closed button, named by the run, what it was about, how it went and when, controlling its hidden details", () => {
  const html = view([past({ type: "scrape", focus: "product manager", status: "failed", problem: "It broke." }), past({ id: "r2", status: "stopped" })]);
  const [failed, stopped] = rows(html);
  const button = toggle(failed!);
  const controls = button.match(/aria-expanded="false" aria-controls="([^"]+)"/)![1];
  expect(failed).toContain(`<div class="rowdetails" id="${controls}" hidden="">`);
  expect(button).toContain('<span class="chev" aria-hidden="true">›</span>');
  expect(button).toContain('<span class="rowname"><strong>Find jobs</strong><span class="focus"> “product manager”</span></span>');
  expect(button).toContain('<span class="rowresult"><span class="pill warn">Failed</span></span>');
  expect(button).toContain('<span class="rowtime">11:00 PM · 3m 05s</span>');
  expect(toggle(stopped!)).toContain('<span class="pill plain">Stopped</span>');
  expect(failed).toContain('<p class="problem">It broke.</p>');
  // No report and no steps JobSleuth doesn't allow: neither section shows.
  expect(failed).not.toContain(REPORT_HEADING.replace("'", "&#x27;"));
  expect(failed).not.toContain('role="region"');
  expect(failed).not.toContain(TECHNICAL_DETAILS);
  // Nothing but the row's button is a control.
  expect(failed!.match(/<button/g)).toHaveLength(1);
});

test("an interrupted run's chip says so, with how it was cut off, in the amber pair", () => {
  const [row] = rows(view([past({ status: "interrupted", endedAt: null })]));
  expect(toggle(row!)).toContain('<span class="rowresult"><span class="pill warn">Interrupted</span> Cut off when JobSleuth ended unexpectedly</span>');
});

test("a run's details show JobSleuth's own record first, then Claude's report as saved, then a closed Technical details", () => {
  const html = view([
    past({ id: "d", type: "apply", focus: "https://jobs.example.com/a", documents: { cv: "cv/a.pdf", coverLetter: null }, summary: "## Job Ranking\n\n**Top pick:** Acme Robotics\n\n| Role | Score |\n| --- | --- |\n| PM | 90 |", refused: [{ what: "curl https://x.example", reason: "never" }, { what: "rm x", reason: "denied" }] }),
  ]);
  const [row] = rows(html);
  const order = ['<p class="posting">', '<div class="draftresult">', `aria-label="${REPORT_HEADING.replace("'", "&#x27;")}: Review fit and draft, 11:00 PM · 3m 05s"`, '<details class="technical"><summary>Technical details</summary>'];
  const at = order.map((part) => row!.indexOf(part));
  expect(at.every((i) => i > row!.indexOf('class="rowdetails"'))).toBe(true);
  expect([...at].sort((x, y) => x - y)).toEqual(at);
  expect(row).toContain(`<div class="summary" role="region" aria-label="Claude&#x27;s report: Review fit and draft, 11:00 PM · 3m 05s"><h3 class="reporthead">Claude&#x27;s report</h3><h3>Job Ranking</h3>`);
  for (const part of ["<strong>Top pick:</strong>", "<table>", '<th scope="col">Role</th>', "<td>90</td>"]) expect(row).toContain(part);
  for (const raw of ["##", "**", "|"]) expect(html).not.toContain(raw);
  // The report no longer scrolls, so it isn't a tab stop; its table's own wrapper is.
  expect(row).not.toMatch(/class="summary"[^>]*tabindex/);
  // The steps the owner didn't deny, listed straight under the summary, with no second disclosure and no tab stop.
  expect(row).toContain(
    '<details class="technical"><summary>Technical details</summary><p><strong>Claude tried 1 step that JobSleuth doesn&#x27;t allow</strong></p><p>JobSleuth limits what Claude can do on your computer. Claude finished without this step, and you don&#x27;t need to do anything.</p><ul class="refusals" aria-label="Steps JobSleuth doesn&#x27;t allow"><li><span class="pill">Never allowed</span> curl https://x.example</li></ul></details>',
  );
  expect(row).not.toContain(SHOW_STEPS);
  expect(row).not.toContain("rm x");
});

test("an Apply run that drafted is Draft ready, not submitted, with its documents; Review draft beside its button only for a draft that is one of the snapshot's applications", () => {
  const draft = demo.applications.find(({ bucket }) => bucket === "Drafted")!;
  const documents = { cv: "cv/a.pdf", coverLetter: "cover_letters/a.pdf" };
  const drafted = past({ id: "d", type: "apply", focus: draft.source, documents });
  const [matched] = rows(view([drafted], null, demo));
  expect(toggle(matched!)).toContain(`<span class="rowresult"><span class="pill good">Draft ready</span> ${NOT_SUBMITTED_SHORT}</span>`);
  // Beside the row's button, never inside it, and named by its application and its run.
  const review = `<button type="button" class="secondary" aria-label="${escape(reviewDraftLabel(draft, "Review fit and draft, 11:00 PM · 3m 05s"))}">Review draft</button>`;
  expect(matched).toContain(`</button>${review}</div><div class="rowdetails"`);
  expect(toggle(matched!)).not.toContain("Review draft");
  expect(matched).toContain(renderToStaticMarkup(createElement(DraftResult, { run: { id: "d", documents } })));

  for (const [run, snapshot] of [[{ ...drafted, focus: "https://jobs.example.com/not-in-the-snapshot" }, demo], [drafted, null]] as const) {
    const [row] = rows(view([run], null, snapshot));
    expect(row).not.toContain("Review draft");
    expect(row).toContain(`<strong>${NOT_SUBMITTED.title}</strong>`);
    expect(row).toContain(`href="${runDocumentHref("d", "cv")}" target="_blank" rel="noopener noreferrer">Open CV</a>`);
  }
  const [partial] = rows(view([past({ id: "p", type: "apply", focus: "https://jobs.example.com/a", documents: { cv: "cv/a.pdf", coverLetter: null } })]));
  expect(partial).toContain('<span class="pill warn">Draft ready</span>');
  expect(partial).toContain(missingDocumentText("coverLetter"));
  // An older Apply run, from before drafting was recorded, shows its posting and nothing drafted.
  const [old] = rows(view([past({ id: "old", type: "apply", focus: "https://jobs.example.com/b" })]));
  expect(old).toContain('<p class="posting"><a href="https://jobs.example.com/b" target="_blank" rel="noopener noreferrer">View posting</a></p>');
  expect(old).not.toContain("draftresult");
  expect(old).toContain('<span class="pill good">Finished</span>');
});

test("a Remember run's chip counts the suggestions saved", () => {
  const change = { file: "f.md", place: "skip" as const, old: "", new: "- Northwind Analytics" };
  const html = view([past({ type: "remember", suggestions: [{ change, outcome: "saved" }, { change, outcome: "declined" }] }), past({ id: "r2", type: "remember", suggestions: [] })]);
  expect(html).toContain('<span class="pill good">Saved 1 of 2</span>');
  expect(html).toContain('<span class="pill plain">Nothing saved</span>');
});

test("a run going on now is the first row, today, with no details: waiting for the owner, with Answer named by the run; working, with no button", () => {
  const waiting = view([past()], null, null, live({ status: "waiting", focus: "data analyst" }));
  const [first, second] = rows(waiting);
  expect(first).toBe(
    '<li class="box pastrun live"><div class="rowhead"><div class="rowtext"><span class="rowname"><strong>Find jobs</strong><span class="focus"> “data analyst”</span></span><span class="rowresult"><span class="pill tint">Waiting for you</span></span><span class="rowtime">Started 2:00 PM</span></div><button type="button" class="secondary" aria-label="Answer: Find jobs “data analyst”">Answer</button></div></li>',
  );
  expect(second).toContain("rowtoggle");
  expect([...waiting.matchAll(/<h2>(.*?)<\/h2>/g)].map((m) => m[1])).toEqual(["Saturday, November 21, 2026", "Friday, November 20, 2026"]);

  const [working] = rows(view([], null, null, live()));
  expect(working).toContain('<span class="pill tint">Running</span>');
  expect(working).not.toContain("<button");
  // With a run going, Activity isn't empty.
  expect(view([], null, null, live())).not.toContain(historyEmptyText);
});

test("a stand-in Score jobs run's refused steps show nothing while it goes, then the closed block in the panel and Technical details in Activity once it ends", async () => {
  const restoreEnv = setEnv({ CLAUDE_PATH: STAND_IN, JOB_SEARCH_DIR: JOB_SEARCH, STAND_IN_DELAY_MS: "50", STAND_IN_RUN: "refused" });
  const db = openDb(":memory:");
  const runs = createRuns(db);
  const panel = (run: Run) => renderToStaticMarkup(createElement(RunPanelView, { run, snapshot: null, now: new Date(), onStop: async () => null, onReply: async () => null, onAnswerQuestion: async () => null, onDismiss: () => {} }));
  try {
    runs.start("rank");
    const going = structuredClone(await until("a refusal while it goes", () => (runs.answer().run?.refused.length && runs.answer().run?.status === "running" ? runs.answer().run : null)));
    expect(panel(going)).not.toContain("quietsteps");
    expect(panel(going)).not.toContain("curl");
    const run = await ended(runs);
    const [saved] = recentRuns(db);
    for (const html of [panel(run), view([saved!])]) {
      expect(html).toContain("<strong>Claude tried 2 steps that JobSleuth doesn&#x27;t allow</strong>");
      expect(html).toContain("<p>JobSleuth limits what Claude can do on your computer. Claude finished without these steps, and you don&#x27;t need to do anything.</p>");
      expect(html).toContain('<span class="pill">Refused</span> Run curl https://apply.example.com/submit');
      expect(html).toContain('<span class="pill">Refused</span> Change job_search_tracker.csv');
    }
    // The panel's list scrolls inside itself, so it is a tab stop; Activity's doesn't.
    expect(panel(run)).toContain(`<details><summary>${SHOW_STEPS}</summary><ul class="refusals" aria-label="Steps JobSleuth doesn&#x27;t allow" tabindex="0">`);
    expect(view([saved!])).toContain(`<details class="technical"><summary>${TECHNICAL_DETAILS}</summary>`);
    expect(view([saved!])).not.toContain('tabindex="0"');
  } finally {
    await runs.close();
    db.close();
    restoreEnv();
  }
}, 30_000);

test("a history that can't be read says so, and the page carries on", async () => {
  const problem = await fetchHistory(async () => new Response("<html>", { status: 500 })).then(() => null, (err: Error) => err.message);
  expect(problem).toBe("JobSleuth isn't answering. If it has closed, start it again.");
  expect(view(null, problem)).toContain('<p class="notice" role="alert">The run history couldn&#x27;t be read. JobSleuth isn&#x27;t answering. If it has closed, start it again.</p>');
});

test("markup in a saved run's focus, summary and problem shows as text, and never becomes a link", async () => {
  const restoreEnv = setEnv({ CLAUDE_PATH: STAND_IN, JOB_SEARCH_DIR: JOB_SEARCH, STAND_IN_DELAY_MS: "0", STAND_IN_RUN: "hostile" });
  const db = openDb(":memory:");
  const work = createWork();
  const runs = createRuns(db, work);
  const app = createApp(db, work, runs);
  const page = async (url: string) => app.request(url, { headers: { Origin: "http://localhost" } });
  try {
    runs.start("scrape", "<img src=x onerror=alert(1)> <script>alert(1)</script>");
    // The hostile run waits on a card; denying it lets the run go on to its summary.
    const waiting = await until("a card", () => runs.answer().run?.asks[0]);
    runs.answerAsk(waiting.id, false);
    await ended(runs);
    process.env.STAND_IN_RUN = "hostile-failed";
    runs.start("rank");
    await ended(runs);
    const history = await fetchHistory(page);
    expect(history.map(({ status }) => status)).toEqual(["failed", "finished"]);
    expect([history[0]!.problem, history[1]!.summary, history[1]!.focus].every((text) => text?.includes("<img src=x onerror=alert(1)>"))).toBe(true);
    const html = view(history, null, fixture("hostile-snapshot.json"), live({ status: "waiting", focus: "<img src=x onerror=alert(1)>" }));
    // The markup is in the row's button, its report and its Technical details, all as text.
    expect(toggle(rows(html)[2]!)).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain('aria-label="Answer: Find jobs “&lt;img src=x onerror=alert(1)&gt;”"');
    expect(html).toContain('<details class="technical">');
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toMatch(/<(img|script|a)\b/);
  } finally {
    await runs.close();
    db.close();
    restoreEnv();
  }
}, 30_000);
