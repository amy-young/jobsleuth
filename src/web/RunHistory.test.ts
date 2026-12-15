import { afterAll, beforeAll, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runDocumentHref } from "../shared/documents";
import type { PastRun, Run } from "../shared/run";
import { createApp } from "../server/app";
import { openDb, recentRuns } from "../server/db";
import { createRuns } from "../server/runs";
import { ended, JOB_SEARCH, setEnv, STAND_IN, until } from "../server/runTestHelpers";
import { fetchHistory } from "./runClient";
import { RunPanelView } from "./RunPanel";
import { RunHistoryView } from "./RunHistory";
import { DraftResult } from "./DraftResult";
import { historyEmptyText, missingDocumentText, NOT_SUBMITTED, pastRunTimeText } from "./runText";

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
  id: "r1", type: "rank", focus: null, status: "finished", startedAt: "2026-11-20T10:00:00.000Z", endedAt: "2026-11-20T10:03:05.000Z", summary: null, problem: null, documents: null, refused: [], ...change,
});
const view = (runs: PastRun[] | null, problem: string | null = null) => renderToStaticMarkup(createElement(RunHistoryView, { runs, problem }));

test("with no runs saved, the history says so plainly", () => {
  const html = view([]);
  expect(html).toContain("<h2>Last 20 runs, newest first</h2>");
  expect(html).toContain(`<p class="notice">${historyEmptyText}</p>`);
  expect(html).not.toContain("<ol");
});

test("each run shows its name, focus, how it ended, when it started and how long it took, its problem and summary, in the order given", () => {
  const html = view([
    past({ id: "b", type: "scrape", focus: "product manager", status: "failed", problem: "It broke." }),
    past({ id: "a", status: "interrupted", endedAt: null, summary: "Ranked 2 jobs." }),
  ]);
  expect([...html.matchAll(/<h3>(.*?)<\/h3>/g)].map((m) => m[1])).toEqual(['Find jobs<span class="focus"> “product manager”</span>', "Rank"]);
  expect(html).toContain('<span class="pill">Failed</span>');
  expect(html).toContain('<span class="pill interrupted">Interrupted</span>');
  expect(html).toContain("Started Nov 20, 2026, 11:00 PM · took 3m 05s");
  expect(html).toContain("Started Nov 20, 2026, 11:00 PM · cut off when JobSleuth ended unexpectedly");
  expect(html).toContain("<p>It broke.</p>");
  expect(html).toContain(`<div class="summary" role="region" aria-label="Claude&#x27;s summary: Rank, ${pastRunTimeText(past({ status: "interrupted", endedAt: null }))}" tabindex="0"><p>Ranked 2 jobs.</p></div>`);
});

test("a past run's summary shows formatted from its Markdown, as in the run panel", () => {
  const html = view([past({ summary: "## Job Ranking\n\n**Top pick:** Acme Robotics\n\n| Role | Score |\n| --- | --- |\n| PM | 90 |" })]);
  const summary = html.slice(html.indexOf('<div class="summary"'), html.lastIndexOf("</li>"));
  for (const part of ["<h3>Job Ranking</h3>", "<strong>Top pick:</strong>", "<table>", '<th scope="col">Role</th>', "<td>90</td>"]) expect(summary).toContain(part);
  for (const raw of ["##", "**", "|"]) expect(html).not.toContain(raw);
});

test("a saved Apply run that drafted shows, under its head, the not-submitted notice, its documents and the posting; an older run shows none", () => {
  const documents = { cv: "cv/a.pdf", coverLetter: null };
  const html = view([past({ id: "d", type: "apply", focus: "https://jobs.example.com/a", documents }), past({ id: "old", type: "apply", focus: "https://jobs.example.com/b" })]);
  const [drafted, old] = html.split("</li>");
  expect(drafted).toContain(`</div>${renderToStaticMarkup(createElement(DraftResult, { run: { id: "d", focus: "https://jobs.example.com/a", documents } }))}`);
  expect(drafted).toContain(`<strong>${NOT_SUBMITTED.title}</strong>`);
  expect(drafted).toContain(`href="${runDocumentHref("d", "cv")}" target="_blank" rel="noopener noreferrer">Open CV</a>`);
  expect(drafted).toContain('<a href="https://jobs.example.com/a" target="_blank" rel="noopener noreferrer">View posting</a>');
  expect(drafted).toContain(missingDocumentText("coverLetter"));
  expect(old).not.toContain("draftresult");
});

test("a saved run's steps JobSleuth doesn't allow show as the panel's closed, quiet block, after the problem and before the summary", () => {
  const refused: PastRun["refused"] = [{ what: "Run curl https://apply.example.com/submit", reason: "never" }, { what: "Run ls && pwd", reason: "denied" }];
  const html = view([past({ status: "stopped", problem: "Stopped.", summary: "Ranked 1 job.", refused })]);
  expect(html).toMatch(/<p>Stopped\.<\/p><div class="quietsteps".*<\/details><\/div><div class="summary"/);
  expect(html).toContain("<strong>Claude tried 1 step that JobSleuth doesn&#x27;t allow</strong></p><p>JobSleuth limits what Claude can do on your computer.</p><details><summary>");
  expect(html).toContain('<span class="pill">Never allowed</span> Run curl https://apply.example.com/submit');
  expect(html).not.toContain("pwd");
  expect(view([past({ refused: [refused[1]!] })])).not.toContain("quietsteps");
});

test("a stand-in Rank run's refused steps show nothing while it goes, then the closed block in the panel and in Runs once it ends", async () => {
  const restoreEnv = setEnv({ CLAUDE_PATH: STAND_IN, JOB_SEARCH_DIR: JOB_SEARCH, STAND_IN_DELAY_MS: "50", STAND_IN_RUN: "refused" });
  const db = openDb(":memory:");
  const runs = createRuns(db);
  const panel = (run: Run) => renderToStaticMarkup(createElement(RunPanelView, { run, now: new Date(), onStop: async () => null, onReply: async () => null, onAnswerQuestion: async () => null, onDismiss: () => {} }));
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
      expect(html).toContain("<details><summary>Show the steps</summary>");
      expect(html).toContain('<span class="pill">Refused</span> Run curl https://apply.example.com/submit');
      expect(html).toContain('<span class="pill">Refused</span> Change job_search_tracker.csv');
    }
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
  const runs = createRuns(db);
  const app = createApp(db, runs);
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
    const html = view(history);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toMatch(/<(img|script|a)\b/);
  } finally {
    await runs.close();
    db.close();
    restoreEnv();
  }
}, 30_000);
