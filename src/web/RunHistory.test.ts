import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runDocumentHref } from "../shared/documents";
import type { PastRun, Run, RunAnswer } from "../shared/run";
import { RunContext } from "./RunContext";
import type { Job, Snapshot } from "../shared/snapshot";
import { createApp } from "../server/app";
import { openDb, recentRuns } from "../server/db";
import { createRuns } from "../server/runs";
import { createWork } from "../server/work";
import { ended, JOB_SEARCH, setEnv, STAND_IN, until } from "../server/runTestHelpers";
import { fetchHistory } from "./runClient";
import { type ActivityFilters, NO_ACTIVITY_FILTERS } from "./activity";
import { RunPanelView } from "./RunPanel";
import { RunHistoryView, ScoredJobs } from "./RunHistory";
import { routeFromHash, runJobsHref } from "./screens";
import { DraftResult } from "./DraftResult";
import { reviewDraftLabel } from "./applicationText";
import { fixture } from "./testHelpers";
import { historyEmptyText, historyHeading, missingDocumentText, nextStep, NOT_SUBMITTED, NOT_SUBMITTED_SHORT, REPORT_HEADING, runOutcome, SCORED_HEADING, scoredJobText, SHOW_STEPS, TECHNICAL_DETAILS } from "./runText";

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
  id: "r1", type: "rank", focus: null, status: "finished", startedAt: "2026-11-20T10:00:00.000Z", endedAt: "2026-11-20T10:03:05.000Z", summary: null, problem: null, documents: null, refused: [], suggestions: [], change: null, changes: null, waited: 0, asked: false, ...change,
});
const view = (runs: PastRun[] | null, problem: string | null = null, snapshot: Snapshot | null = null, live: Run | null = null) =>
  renderToStaticMarkup(createElement(RunHistoryView, { runs, problem, snapshot, live }));
const useRunDefault = { shown: null, start: async () => null, stop: async () => null, reply: async () => null, answerQuestion: async () => null, answerChange: async () => null, dismiss: () => {}, snapshotRefreshes: 0 };
/** Activity with Check them now as usePostingCheck gives it. */
const createElementView = (runs: PastRun[], snapshot: Snapshot, checks: Parameters<typeof RunHistoryView>[0]["checks"]) =>
  renderToStaticMarkup(createElement(RunHistoryView, { runs, problem: null, snapshot, checks }));
const live = (change: Partial<Run> = {}): Run => ({
  id: "now", type: "scrape", status: "running", startedAt: "2026-11-21T01:00:00.000Z", endedAt: null, step: "Searching", focus: null, drafting: null, asks: [], refused: [], question: null, summary: null, problem: null, refresh: null, documents: null, suggestions: [], change: null, changes: null, waited: { ms: 0, since: null }, ...change,
});
/** Each row of the markup, its <li> whole. */
const rows = (html: string) => [...html.matchAll(/<li class="box pastrun[^"]*"[^>]*>.*?<\/li>(?=<li class="box pastrun|<\/ol>)/g)].map((m) => m[0]);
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
  expect([...html.matchAll(/<span class="rowtime">(.*?)<\/span>/g)].map((m) => m[1])).toEqual(["12:30 AM · 3 min", "11:30 PM · 42 s", "11:30 PM"]);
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
  expect(button).toContain('<span class="rowtime">11:00 PM · 3 min 5 s</span>');
  expect(toggle(stopped!)).toContain('<span class="pill plain">Stopped</span>');
  expect(failed).toContain('<p class="problem">It broke.</p>');
  // No report and no steps JobSleuth doesn't allow: neither section shows.
  expect(failed).not.toContain(REPORT_HEADING.replace("'", "&#x27;"));
  expect(failed).not.toContain('role="region"');
  expect(failed).not.toContain(TECHNICAL_DETAILS);
  // Nothing but the row's button is a control.
  expect(failed!.match(/<button/g)).toHaveLength(1);
});

test("a run's details show JobSleuth's own record first, then Claude's report as saved, then a closed Technical details", () => {
  const html = view([
    past({ id: "d", type: "apply", focus: "https://jobs.example.com/a", documents: { cv: "cv/a.pdf", coverLetter: null }, summary: "## Job Ranking\n\n**Top pick:** Acme Robotics\n\n| Role | Score |\n| --- | --- |\n| PM | 90 |", refused: [{ what: "curl https://x.example", reason: "never" }, { what: "rm x", reason: "denied" }] }),
  ]);
  const [row] = rows(html);
  const order = ['<p class="posting">', '<div class="draftresult">', `aria-label="${REPORT_HEADING.replace("'", "&#x27;")}: Review fit and draft, 11:00 PM · 3 min 5 s"`, '<details class="technical"><summary>Technical details</summary>'];
  const at = order.map((part) => row!.indexOf(part));
  expect(at.every((i) => i > row!.indexOf('class="rowdetails"'))).toBe(true);
  expect([...at].sort((x, y) => x - y)).toEqual(at);
  expect(row).toContain(`<div class="summary" role="region" aria-label="Claude&#x27;s report: Review fit and draft, 11:00 PM · 3 min 5 s"><h3 class="reporthead">Claude&#x27;s report</h3><h3>Job Ranking</h3>`);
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
  const review = `<button type="button" class="secondary" aria-label="${escape(reviewDraftLabel(draft, "Review fit and draft, 11:00 PM · 3 min 5 s"))}">Review draft</button>`;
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

describe("Show, Type and older activity", () => {
  /** Activity as loaded: these runs, whether there are more, and the server's counts, under these choices. */
  const chosen = (runs: PastRun[], filters: ActivityFilters = NO_ACTIVITY_FILTERS, change: { more?: boolean; counts?: { all: number; attention: number }; live?: Run | null } = {}) =>
    renderToStaticMarkup(
      createElement(RunHistoryView, { runs, problem: null, snapshot: null, filters, more: change.more ?? false, counts: change.counts ?? { all: runs.length, attention: 0 }, lastFinished: {}, live: change.live ?? null }),
    );
  /** r1 the newest, each a minute older than the one before. */
  const many = (n: number) => Array.from({ length: n }, (_, i) => past({ id: `r${i + 1}`, startedAt: new Date(Date.UTC(2026, 9, 2, 12, 30) + (n - i) * 60_000).toISOString() }));

  test("over the rows, All and Needs attention with their counts, as Job matches' Show row, and Type with the saved choice", () => {
    const html = chosen(many(3), { show: "attention", type: "remember" }, { counts: { all: 45, attention: 2 } });
    expect(html).toContain(
      '<div class="show" role="group" aria-label="Show"><button type="button" aria-pressed="false">All <span class="count">45</span></button><button type="button" aria-pressed="true">Needs attention <span class="count">2</span></button></div>',
    );
    expect(html).toContain('<label class="sort"><span>Type</span><select>');
    expect([...html.matchAll(/<option value="([a-z]+)"( selected="")?>(.*?)<\/option>/g)].map((m) => `${m[3]}${m[2] ? " (chosen)" : ""}`)).toEqual([
      "Any",
      "Find jobs",
      "Score jobs",
      "Review fit and draft",
      "Remember (chosen)",
      "Change my profile",
      "Add a job",
    ]);
  });

  test("a run going on now that waits for the owner counts toward Needs attention, and shows under it", () => {
    const html = chosen([], { show: "attention", type: "any" }, { counts: { all: 3, attention: 0 }, live: live({ status: "waiting" }) });
    expect(html).toContain('All <span class="count">4</span>');
    expect(html).toContain('Needs attention <span class="count">1</span>');
    expect(rows(html)).toHaveLength(1);
    expect(html).not.toContain("Nothing needs your attention.");
  });

  test("Show older activity while there are more; once everything is shown, how far back the history goes; nothing under no rows", () => {
    const first = chosen(many(20), NO_ACTIVITY_FILTERS, { more: true, counts: { all: 21, attention: 0 } });
    expect(first).toContain('<div class="historyolder"><button type="button" class="secondary">Show older activity</button></div>');
    expect(first).not.toContain("historyend");
    const all = chosen(many(20));
    expect(all).not.toContain("Show older activity");
    expect(all).toContain('<p class="historyend" tabindex="-1">That&#x27;s everything, back to October 3, 2026.</p>');
    const none = chosen([]);
    expect(none).not.toContain("historyend");
    expect(none).not.toContain("Show older activity");
    expect(none).toContain(historyEmptyText);
  });

  test("rows carry their run's id, so focus can go to the first one Show older activity adds", () => {
    expect(rows(chosen(many(2)))[1]).toContain('<li class="box pastrun" data-run="r2">');
  });

  test("a choice that leaves nothing says why, with Show all runs", () => {
    for (const [filters, text] of [
      [{ show: "attention", type: "any" }, "Nothing needs your attention."],
      [{ show: "all", type: "remember" }, "No Remember runs yet."],
      [{ show: "attention", type: "scrape" }, "No Find jobs runs need your attention."],
    ] as const) {
      const html = chosen([], filters, { counts: { all: 0, attention: 0 } });
      expect(html).toContain(`<div class="notice" role="status"><p>${escape(text)}</p><button type="button" class="clear">Show all runs</button></div>`);
      expect(html).not.toContain(historyEmptyText);
    }
  });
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
  const problem = await fetchHistory({}, async () => new Response("<html>", { status: 500 })).then(() => null, (err: Error) => err.message);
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
    const { runs: history } = await fetchHistory({}, page);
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

describe("what a Score jobs or Find jobs run did", () => {
  const scored = (jobs: string[], more: Partial<{ ruledOut: number; nothingWaiting: boolean }> = {}) => ({ kind: "scored" as const, jobs, ruledOut: 0, nothingWaiting: false, ...more });
  const ids = demo.jobs.map(({ id }) => id);
  const at = (html: string) => rows(html)[0]!;

  test("a run that scored jobs says how many, with See the N jobs beside its button, and lists them in its details, best first, each opening its details", () => {
    // Saved in the order the run scored them; the list is best first by the score now. One is gone since.
    const html = view([past({ changes: scored([ids[3]!, ids[0]!, "jgone"], { ruledOut: 2 }) })], null, demo);
    const row = at(html);
    expect(toggle(row)).toContain('<span class="rowresult"><span class="pill good">3 scored</span> 2 ruled out by your rules</span>');
    expect(row).toContain(`</button><a class="secondary" href="${runJobsHref("r1")}" aria-label="See the 3 jobs: Score jobs, 11:00 PM · 3 min 5 s">See the 3 jobs</a></div>`);
    const [first, second] = [demo.jobs[0]!, demo.jobs[3]!];
    const item = (job: Job) => `<li><button type="button" class="clear" aria-haspopup="dialog">${escape(scoredJobText(job))}</button></li>`;
    expect(html).toContain(`<section class="scoredjobs"><h3>${SCORED_HEADING}</h3><ol>${item(first)}${item(second)}</ol><p>1 of them isn&#x27;t in your job matches now.</p></section>`);
    expect(scoredJobText(first)).toBe(`84 · ${first.title} · ${first.company} · ${first.location}`);
    // In the details, after what JobSleuth knows itself, before Claude's report.
    const withReport = view([past({ changes: scored([ids[0]!]), problem: "x", summary: "Ranked." })], null, demo);
    expect(withReport.indexOf('<p class="problem">')).toBeLessThan(withReport.indexOf("scoredjobs"));
    expect(withReport.indexOf("scoredjobs")).toBeLessThan(withReport.indexOf('class="summary"'));
  });

  test("pressing a job a run scored opens that job's details, focus coming back to the job pressed", () => {
    type El = { props: { children: unknown; onClick?: (e: { currentTarget: unknown }) => void } };
    const opened: [string, unknown][] = [];
    const section = ScoredJobs({ run: past({ changes: scored([ids[3]!, ids[0]!]) }), jobs: demo.jobs, onOpen: (job, from) => opened.push([job.id, from]) }) as El;
    const [, list] = section.props.children as El[];
    const buttons = (list!.props.children as El[]).map((li) => li.props.children as El);
    const from = { name: "the button pressed" };
    buttons[1]!.props.onClick!({ currentTarget: from });
    expect(opened).toEqual([[ids[3]!, from]]);
  });

  test("a run that scored jobs some of which still need the hidden-text check offers the one Check them now, checking every job that needs it", () => {
    const checks = fixture("posting-check-snapshot.json");
    const unchecked = checks.jobs.filter(({ postingCheck }) => postingCheck === "not_run").map(({ id }) => id);
    const run = past({ changes: scored([unchecked[0]!, checks.jobs[0]!.id]) });
    const row = at(view([run], null, checks));
    expect(toggle(row)).toContain('<span class="rowresult"><span class="pill warn">1 check missed</span> 2 scored</span>');
    expect(row).toMatch(/<\/button><div class="rowcheck"><p class="checknow"><button type="button" class="secondary">Check them now<\/button><\/p><div id="[^"]+" role="status"><\/div><\/div><\/div>/);
    expect(row).not.toContain("See the");
    // The row's Check them now is given every visible job that needs it, not only this run's (nextStep's jobs).
    const step = nextStep(run, checks);
    expect(step?.kind === "checkNow" && step.jobs.map(({ id }) => id)).toEqual(unchecked);
    // Off while a run goes, with the reason; while a check goes, the status line says how far it is.
    const off = at(createElementView([run], checks, { check: null, reason: "Score jobs is running.", problem: null, start: () => {} }));
    expect(off).toMatch(/<button type="button" class="secondary" disabled="" aria-describedby="([^"]+)">Check them now<\/button><span id="\1">Score jobs is running.<\/span>/);
    const going = at(createElementView([run], checks, { check: { id: "c", status: "checking", at: 1, total: 2, flagged: [], unloaded: [], clear: 0 } as never, reason: null, problem: null, start: () => {} }));
    expect(going).toContain('aria-disabled="true"');
    expect(going).toContain("<p>Checking 1 of 2…</p>");
    // Once they are checked, the same run says how many it scored, with See the N jobs.
    const done = structuredClone(checks);
    done.jobs.forEach((job) => job.postingCheck === "not_run" && (job.postingCheck = "clean"));
    expect(toggle(at(view([run], null, done)))).toContain('<span class="pill good">2 scored</span>');
    expect(at(view([run], null, done))).toContain("See the 2 jobs");
  });

  test("a Find jobs run that found jobs offers Score jobs, as in the header, while jobs wait to be scored; one that found none, or a Score jobs run that scored none, offers nothing", () => {
    const findRun = past({ type: "scrape", changes: { kind: "found", count: 28 } });
    const found = at(view([findRun], null, demo));
    expect(toggle(found)).toContain('<span class="rowresult"><span class="pill good">28 new jobs</span></span>');
    // Once nothing waits to be scored, the row keeps its chip and offers nothing.
    const scoredSince = at(view([findRun], null, { ...demo, ranking: { ...demo.ranking, new: 0, unreachable: 0 } }));
    expect(toggle(scoredSince)).toContain('<span class="pill good">28 new jobs</span>');
    expect(scoredSince.match(/<button|<a /g)).toHaveLength(1);
    // With no run going, it is on; while one goes, it is off with the reason, as in the header.
    const inPage = (answer: RunAnswer) =>
      at(renderToStaticMarkup(createElement(RunContext.Provider, { value: { ...useRunDefault, answer } }, createElement(RunHistoryView, { runs: [findRun], problem: null, snapshot: demo }))));
    expect(inPage({ unavailable: null, run: null })).toContain('</button><div class="rowcheck"><p class="checknow"><button type="button" class="secondary">Score 2 jobs</button></p></div></div>');
    expect(inPage({ unavailable: null, run: live() })).toMatch(/<button type="button" class="secondary" disabled="" aria-describedby="([^"]+)">Score 2 jobs<\/button><span id="\1">Find jobs is running.<\/span>/);
    for (const [run, said] of [
      [past({ type: "scrape", changes: { kind: "found", count: 0 } }), '<span class="pill plain">No new jobs</span></span>'],
      [past({ changes: scored([], { nothingWaiting: true }) }), '<span class="pill plain">No new jobs</span> Nothing was waiting to be scored</span>'],
      [past({ changes: null }), '<span class="pill good">Finished</span></span>'],
    ] as const) {
      const row = at(view([run], null, demo));
      expect(toggle(row)).toContain(said);
      expect(row.match(/<button|<a /g)).toHaveLength(1);
      expect(row).not.toContain("scoredjobs");
    }
  });

  test("a row's time leaves waiting out, and says how long it waited", () => {
    const row = at(view([past({ endedAt: "2026-11-20T18:00:00.000Z", waited: (7 * 60 + 41) * 60_000 })]));
    expect(toggle(row)).toContain('<span class="rowtime">11:00 PM · 19 min, plus 7 h 41 min waiting for you</span>');
    expect(toggle(at(view([past({ endedAt: "2026-11-20T18:00:00.000Z", waited: null, asked: true })])))).toContain('<span class="rowtime">11:00 PM · 8 h, including time waiting for you</span>');
  });

  test("markup in the jobs a run scored shows as text", () => {
    const hostile = fixture("hostile-snapshot.json");
    const html = view([past({ changes: scored(hostile.jobs.map(({ id }) => id)) })], null, hostile);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).not.toMatch(/<(img|script|iframe|svg)\b/);
    expect(html.match(/<a /g)).toHaveLength(1);
  });

  test("with the stand-in Claude and exporter, a Score jobs run gives the right count, list and link", async () => {
    const folder = mkdtempSync(join(tmpdir(), "jobsleuth-activity-"));
    cpSync(JOB_SEARCH, folder, { recursive: true });
    // Before the run: without the demo's first and fourth jobs, and its second scored differently.
    const before = structuredClone(demo);
    before.jobs = before.jobs.filter(({ id }) => id !== ids[0] && id !== ids[3]);
    before.jobs.find(({ id }) => id === ids[1])!.score = 50;
    mkdirSync(join(folder, "reports"), { recursive: true });
    writeFileSync(join(folder, "reports/jobsleuth-snapshot.json"), JSON.stringify(before));
    const restoreEnv = setEnv({ CLAUDE_PATH: STAND_IN, JOB_SEARCH_DIR: folder, STAND_IN_DELAY_MS: "0", STAND_IN_RUN: "normal", STAND_IN_EXPORT: undefined, STAND_IN_SNAPSHOT: undefined, SNAPSHOT_PATH: undefined });
    const db = openDb(":memory:");
    const work = createWork();
    const runs = createRuns(db, work);
    const app = createApp(db, work, runs);
    try {
      runs.start("rank");
      await ended(runs);
      const [run] = (await fetchHistory({}, async (url: string) => app.request(url, { headers: { Origin: "http://localhost" } }))).runs;
      expect(run!.changes).toEqual({ kind: "scored", jobs: [ids[0]!, ids[1]!, ids[3]!], ruledOut: 0, nothingWaiting: false });
      expect(runOutcome(run!, demo.jobs)).toEqual({ chip: "3 scored", tone: "good", words: null });
      expect(nextStep(run!, demo)).toEqual({ kind: "seeJobs", count: 3 });
      const html = view([run!], null, demo);
      expect(at(html)).toContain(`href="${runJobsHref(run!.id)}"`);
      expect([...html.matchAll(/class="clear" aria-haspopup="dialog">(\d+) · /g)].map((m) => Number(m[1]))).toEqual([84, 78, 69]);
      expect(routeFromHash(runJobsHref(run!.id))).toEqual({ screen: "jobs", application: null, run: run!.id, job: null });
    } finally {
      await runs.close();
      db.close();
      restoreEnv();
      rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }, 30_000);
});
