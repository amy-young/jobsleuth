import { afterEach, expect, test } from "bun:test";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MAX_FOCUS, type Run, type RunAnswer } from "../shared/run";
import { createApp } from "../server/app";
import { openDb } from "../server/db";
import { createRuns } from "../server/runs";
import { MAX_QUOTED, troubleMessage } from "../server/runTrouble";
import { ended, JOB_SEARCH, setEnv, STAND_IN, tempDir, until } from "../server/runTestHelpers";
import { App, SnapshotScreen } from "./App";
import { NO_FILTERS } from "./filterAndSortJobs";
import { Frame } from "./Frame";
import { JobMatches } from "./JobMatches";
import { answerAsk, fetchRun, startRun, stopRun } from "./runClient";
import { heard, keepAsking, missed, NOTHING_HEARD, onPage, refreshedRun } from "./runFollow";
import { RunContext, type RunState } from "./RunContext";
import { AskButtons, RunPanelView } from "./RunPanel";
import { announcement, answerLabel, askHeading, elapsedText, focusHint, refreshText, runButtonReason } from "./runText";
import { SCREENS } from "./screens";
import { fixture, staleAfter } from "./testHelpers";

const START = "2026-11-20T10:00:00.000Z";
const at = (seconds: number) => new Date(Date.parse(START) + seconds * 1000);
const run = (change: Partial<Run> = {}): Run => ({
  id: "r1", type: "rank", status: "running", startedAt: START, endedAt: null, step: "Reading seen_jobs.json", focus: null, asks: [], refused: [], summary: null, problem: null, refresh: null, ...change,
});
const panel = (change: Partial<Run> = {}) =>
  renderToStaticMarkup(createElement(RunPanelView, { run: run(change), now: at(65), onStop: () => {}, onReply: async () => null, onDismiss: () => {} }));

/** What these children look like in a page that has heard this from the server. */
function inPage(answer: RunAnswer | null, children: ReactNode): string {
  const value: RunState = { answer, shown: answer?.run ?? null, start: async () => null, stop: () => {}, reply: async () => null, dismiss: () => {}, snapshotRefreshes: 0 };
  return renderToStaticMarkup(createElement(RunContext.Provider, { value }, children));
}
const demo = fixture("demo-snapshot.json");
const loaded = { source: "demo" as const, staleAfter, snapshot: demo, now: new Date(2026, 10, 20) };
const matches = createElement(JobMatches, { ...loaded, filters: NO_FILTERS, onFiltersChange: () => {} });
const runControls = (html: string) => html.match(/<form class="runbar">(.*?)<\/form>/)![1]!;
const buttons = '<button type="submit" class="primary">Find jobs</button><button type="button" class="primary">Rank</button>';
/** The id the focus box is described by, after checking it names the hint, the form's last line. */
function hintId(controls: string): string {
  const id = controls.match(/<input type="text" [^>]*aria-describedby="([^"]+)"/)![1]!;
  expect(controls).toEndWith(`<p class="hint" id="${id}">${focusHint}</p>`);
  return id;
}

test("the matches screen has a focus box, Find jobs and Rank, on when a run can start, and off with one reason for both when it can't", () => {
  const on = runControls(inPage({ unavailable: null, run: null }, matches));
  const hint = hintId(on);
  expect(on).toContain(`<label class="focus"><span>Focus (optional)</span><input type="text" maxLength="${MAX_FOCUS}" autoComplete="off" aria-describedby="${hint}" value=""/></label>${buttons}<p class="hint"`);

  const unset = "Set JOB_SEARCH_DIR to your AI Job Search folder to use this.";
  for (const [answer, reason] of [
    [{ unavailable: unset, run: null }, unset],
    [{ unavailable: null, run: run() }, "Rank is running."],
    [{ unavailable: null, run: run({ status: "stopping" }) }, "Rank is running."],
    [null, "Checking…"],
  ] as const) {
    const html = runControls(inPage(answer, matches));
    const ids = [...html.matchAll(/<button type="(?:submit|button)" class="primary" disabled="" aria-describedby="([^"]+)">/g)].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]!);
    expect(html.match(/<span id=/g)).toHaveLength(1);
    expect(html).toContain(`<span id="${ids[0]}">${reason}</span>`);
    expect(hintId(html)).not.toBe(ids[0]!);
  }
  expect(runControls(inPage({ unavailable: null, run: run({ type: "scrape", status: "stopping" }) }, matches))).toContain("<span id=\"");
  expect(runControls(inPage({ unavailable: null, run: run({ type: "scrape" }) }, matches))).toContain(">Find jobs is running.</span>");
  expect(runControls(inPage({ unavailable: null, run: run({ status: "finished" }) }, matches))).not.toContain("disabled");
});

test("the focus hint says what /job-scraper does with its argument, and never offers health, which finds no jobs", () => {
  expect(focusHint).toStartWith("Optional.");
  expect(focusHint).toContain("Leave it empty to search your top categories");
  expect(focusHint).toContain("“broad”");
  expect(focusHint).not.toMatch(/health/i);
});

test("a running run's panel is on every screen, and while the snapshot loads or can't be used", () => {
  // The time is the real clock's here, so the run started just now.
  const answer = { unavailable: null, run: run({ startedAt: new Date().toISOString() }) };
  const pages: [string, ReactNode][] = [
    ...SCREENS.map(({ key }): [string, ReactNode] => [key, createElement(SnapshotScreen, { ...loaded, screen: key })]),
    ["loading", createElement(Frame, { children: "Loading…" })],
    ["problem", createElement(SnapshotScreen, { problem: "Snapshot file not found.", path: "/nowhere" })],
  ];
  for (const [page, element] of pages) {
    const html = inPage(answer, element);
    const shown = html.match(/<section class="box runpanel".*?<\/section>/)?.[0] ?? "";
    for (const part of ["<h2>Rank</h2>", "Running", "Reading seen_jobs.json", '<span class="elapsed">0s</span>', ">Stop</button>"]) {
      expect({ page, part, shown: shown.includes(part) }).toEqual({ page, part, shown: true });
    }
    expect(inPage({ unavailable: null, run: null }, element)).not.toContain("runpanel");
  }
});

test("the panel shows each state a run can be in", () => {
  expect(panel()).toContain("1m 05s");
  expect(panel({ step: null })).toContain("Starting Claude Code…");
  expect(panel({ status: "stopping" })).toContain('disabled="">Stopping…</button>');

  const finished = panel({ status: "finished", endedAt: at(20).toISOString(), summary: "Ranked 2 new jobs.", refused: [{ what: "Run curl x", reason: "other" }] });
  for (const part of ["Finished", "20s", "Ranked 2 new jobs.", '<span class="pill refused">Refused</span> Run curl x', ">Close</button>"]) expect(finished).toContain(part);
  expect(finished).not.toContain("Reading seen_jobs.json");
  expect(panel({ status: "stopped" })).toContain("Stopped");
  const failed = panel({ status: "failed", problem: "Claude Code wasn't found (claude)." });
  expect(failed).toContain("Failed");
  expect(failed).toContain("Claude Code wasn&#x27;t found (claude).");
});

test("a finished run's summary is formatted from its Markdown, while the step it shows as it goes stays as Claude wrote it", () => {
  const html = panel({
    status: "finished",
    summary: [
      "## Job Ranking",
      "**Ranked 2** *new* jobs with `rank_state.py`.",
      "",
      "1. Bluefin",
      "   - Remote",
      "",
      "| Deadline | Title |",
      "|---|---|",
      "| 2026-12-18 | Lead |",
      "",
      "[Posting](https://jobs.example.com/x)",
    ].join("\n"),
  });
  const summary = html.match(/<div class="summary" role="region" aria-label="Claude&#x27;s summary" tabindex="0">(.*)<\/div>/)![1]!;
  for (const part of [
    "<h3>Job Ranking</h3>",
    "<p><strong>Ranked 2</strong> <em>new</em> jobs with <code>rank_state.py</code>.</p>",
    "<ol><li>Bluefin<ul><li>Remote</li></ul></li></ol>",
    '<div class="tablewrap" tabindex="0" role="region" aria-label="Table in Claude&#x27;s summary"><table><thead><tr><th scope="col">Deadline</th>',
    '<a href="https://jobs.example.com/x" target="_blank" rel="noopener noreferrer">Posting</a>',
  ]) {
    expect(summary).toContain(part);
  }
  expect(summary).not.toMatch(/##|\*\*|\||`/);
  expect(panel({ step: "**Reading** `x`" })).toContain('<p class="step">**Reading** `x`</p>');
});

const ASKS: Run["asks"] = [
  { id: "a1", kind: "command", what: "python tools/rank_state.py candidates && ls job_scraper" },
  { id: "a2", kind: "file", what: "notes/plan.md" },
];

test("a waiting request shows as a card with its exact text, and Allow and Deny that say what they answer", () => {
  const html = panel({ asks: ASKS });
  expect(html.match(/<div class="askcard" role="group"/g)).toHaveLength(2);
  expect(html).toContain("<h3");
  expect(html).toContain(">Claude wants to run a command</h3>");
  expect(html).toContain(">Claude wants to change a file</h3>");
  expect(html).toContain('<pre tabindex="0" aria-label="Claude wants to run a command">python tools/rank_state.py candidates &amp;&amp; ls job_scraper</pre>');
  expect(html).toContain('aria-label="Allow: run a command">Allow</button>');
  expect(html).toContain('aria-label="Deny: change a file">Deny</button>');
  // Cards come before the step, and none takes focus by itself.
  expect(html.indexOf("askcard")).toBeLessThan(html.indexOf('class="step"'));
  expect(html).not.toContain("autofocus");
  expect(answerLabel(ASKS[1]!, true)).toBe("Allow: change a file");
  expect(askHeading({ id: "x", kind: "address", what: "https://a.example" })).toBe("Claude wants to open an address");
  // Once the run is stopping or has ended, nothing can be answered.
  expect(panel({ asks: ASKS, status: "stopping" })).not.toContain("askcard");
});

test("a waiting card is on every screen", () => {
  const answer = { unavailable: null, run: run({ startedAt: new Date().toISOString(), asks: ASKS }) };
  for (const { key } of SCREENS) {
    expect({ key, card: inPage(answer, createElement(SnapshotScreen, { ...loaded, screen: key })).includes(">Claude wants to run a command</h3>") }).toEqual({ key, card: true });
  }
});

test("each refusal says why: never allowed, not allowed yet, denied by the owner, or a question not answered", () => {
  const html = panel({
    status: "finished",
    refused: [
      { what: "Run curl x", reason: "never" },
      { what: "Change job_search_tracker.csv", reason: "phase" },
      { what: "Run ls && pwd", reason: "denied" },
      { what: "Ask “Remote first?”", reason: "question" },
    ],
  });
  for (const part of ["Never allowed</span> Run curl x", "Not allowed yet</span> Change job_search_tracker.csv", "You denied this</span> Run ls &amp;&amp; pwd", "Question not answered</span> Ask “Remote first?”"]) {
    expect(html).toContain(part);
  }
});

test("the time reads in seconds, minutes and hours, and never below zero", () => {
  expect([-5, 0, 59, 60, 3599, 3720].map((s) => elapsedText(run(), at(s)))).toEqual(["0s", "0s", "59s", "1m 00s", "59m 59s", "1h 02m"]);
});

test("a screen reader is told each step and how the run ended, and nothing when there is no run", () => {
  expect(announcement(null)).toBe("");
  expect(announcement(run())).toBe("Rank: Reading seen_jobs.json");
  expect(announcement(run({ status: "finished" }))).toBe("Rank: Finished.");
  expect(announcement(run({ asks: ASKS }))).toBe("Rank: Claude wants to run a command and is waiting for your answer. Reading seen_jobs.json");
  expect(announcement(run({ status: "failed", problem: "It broke." }))).toBe("Rank: Failed. It broke.");
  // The arriving data, and how many found jobs wait, once the run has ended; never while it goes on.
  expect(announcement(run({ type: "scrape", refresh: { status: "refreshing" } }))).toBe("Find jobs: Refreshing the snapshot…");
  expect(announcement(run({ type: "scrape", status: "finished", refresh: { status: "done", waiting: 12 } }))).toBe(
    "Find jobs: Finished. The screens show the new results. 12 jobs are waiting to be ranked.",
  );
  expect(announcement(run({ status: "stopped", refresh: { status: "failed", message: "Stopped before." } }))).toBe("Rank: Stopped. Stopped before.");
});

test("what became of the snapshot is worded from the run's refresh alone, with the number from the snapshot", () => {
  expect([0, 1, 7].map((waiting) => refreshText({ status: "done", waiting }))).toEqual([
    "The screens show the new results. No jobs are waiting to be ranked.",
    "The screens show the new results. 1 job is waiting to be ranked.",
    "The screens show the new results. 7 jobs are waiting to be ranked.",
  ]);
  expect(refreshText(null)).toBeNull();
  expect(refreshText({ status: "refreshing" })).toBeNull();
  expect(refreshText({ status: "elsewhere", message: "Elsewhere." })).toBe("Elsewhere.");
  expect(refreshText({ status: "failed", message: "Failed." })).toBe("Failed.");

  const going = panel({ type: "scrape", focus: "product manager", refresh: { status: "refreshing" } });
  expect(going).toContain('<h2>Find jobs<span class="focus"> “product manager”</span></h2>');
  expect(going).toContain('<p class="step">Refreshing the snapshot…</p>');
  expect(going).not.toContain("refreshed");
  const done = panel({ type: "scrape", status: "finished", endedAt: at(20).toISOString(), summary: "Found 3. Would you like me to rank them now?", refresh: { status: "done", waiting: 3 } });
  // Claude's summary stays, with the outcome after it.
  expect(done).toContain("<p>Found 3. Would you like me to rank them now?</p></div><p class=\"refreshed\">The screens show the new results. 3 jobs are waiting to be ranked.</p>");
});

test("the page fetches the snapshot again once for each run that has ended with the snapshot refreshed", () => {
  const done = run({ type: "scrape", status: "finished", refresh: { status: "done", waiting: 2 } });
  expect(refreshedRun(null, done)).toBe(true);
  // Heard of only once it had ended, as by a tab that was idle while it ran, after an earlier run.
  expect(refreshedRun("r0", done)).toBe(true);
  expect(refreshedRun("r1", done)).toBe(false); // fetched for already
  expect(refreshedRun(null, null)).toBe(false);
  // Not while it goes on, even with the export done, and not when the screens can't show the new data.
  expect(refreshedRun(null, { ...done, status: "running" })).toBe(false);
  for (const refresh of [{ status: "failed", message: "x" }, { status: "elsewhere", message: "x" }, { status: "refreshing" }, null] as const) {
    expect(refreshedRun(null, { ...done, refresh })).toBe(false);
  }
});

test("once JobSleuth has closed, the run shows as stopped until it answers again", () => {
  const before = heard(NOTHING_HEARD, { unavailable: null, run: run() }, at(20));
  const hiccup = missed(missed(before));
  expect(onPage(hiccup)).toEqual(before.answer);
  const closed = missed(hiccup);
  expect(keepAsking(closed)).toBe(true);

  const said = "JobSleuth has closed, which stops the run. Start JobSleuth again.";
  const shown = onPage(closed)!;
  const html = panel(shown.run!);
  for (const part of ["Stopped", said, '<span class="elapsed">20s</span>', ">Close</button>"]) expect(html).toContain(part);
  for (const part of ["Running", ">Stop</button>"]) expect(html).not.toContain(part);
  expect(announcement(shown.run)).toBe(`Rank: Stopped. ${said}`);
  expect(runButtonReason(shown)).toBe("JobSleuth has closed. Start it again to use this.");
  expect(runButtonReason(onPage(missed(missed(missed(NOTHING_HEARD)))))).toBe("JobSleuth has closed. Start it again to use this.");

  // The same run answers: it was going all along.
  expect(onPage(heard(closed, before.answer!, at(40)))).toEqual(before.answer);
});

test("a run that JobSleuth comes back without shows as stopped, and stays until it is closed or another starts", () => {
  const none = { unavailable: null, run: null };
  const back = heard(heard(NOTHING_HEARD, { unavailable: null, run: run() }, at(20)), none, at(40));
  const stopped = run({ status: "stopped", endedAt: at(20).toISOString(), problem: "JobSleuth closed, which stopped the run." });
  expect(onPage(back)).toEqual({ unavailable: null, run: stopped });
  expect(keepAsking(back)).toBe(false);
  expect(runButtonReason(onPage(back))).toBeNull();
  expect(onPage(heard(back, none, at(60)))!.run).toEqual(stopped);
  expect(onPage(heard(back, { unavailable: null, run: run({ id: "r2" }) }, at(60)))!.run!.id).toBe("r2");
});

test("the app follows the run and has the region a screen reader is told about it in", () => {
  expect(renderToStaticMarkup(createElement(App))).toContain('<div class="sr-only" role="status">');
});

let restoreEnv = () => {};
afterEach(() => restoreEnv());

test("the page starts a run, hears about it and stops it through the server's own routes", async () => {
  restoreEnv = setEnv({ CLAUDE_PATH: STAND_IN, JOB_SEARCH_DIR: JOB_SEARCH, STAND_IN_RUN: "hang" });
  const db = openDb(":memory:");
  const runs = createRuns(db);
  const app = createApp(db, runs);
  // A browser adds the Origin itself.
  const page = async (url: string, init?: RequestInit) => app.request(url, { ...init, headers: { ...(init?.headers as Record<string, string>), Origin: "http://localhost" } });
  try {
    const { run: started } = await startRun("rank", null, page);
    expect((await fetchRun(page)).run).toMatchObject({ id: started!.id, status: "running" });
    expect(startRun("rank", null, page)).rejects.toThrow("Rank is running.");
    expect((await stopRun(page)).run).toMatchObject({ id: started!.id, status: "stopping" });
    await ended(runs);
    expect((await startRun("scrape", "product manager", page)).run).toMatchObject({ type: "scrape", focus: "product manager" });
  } finally {
    await runs.close();
    db.close();
  }
  expect(fetchRun(async () => new Response("<html>", { status: 502 }))).rejects.toThrow("JobSleuth isn't answering.");
}, 30_000);

test("a card's Allow and Deny each send their own answer for that card", () => {
  const sent: [string, boolean][] = [];
  // The buttons, from AskButtons called as a plain function (it has no hooks).
  const [allow, deny] = AskButtons({ ask: ASKS[0]!, sending: false, onAnswer: (id, yes) => sent.push([id, yes]) }).props.children;
  allow.props.onClick();
  deny.props.onClick();
  expect(sent).toEqual([["a1", true], ["a1", false]]);
});

test("the page's Allow lets the request happen and its Deny refuses it, through the server's own route", async () => {
  const temp = tempDir();
  const outcomes = join(temp.dir, "outcomes.jsonl");
  const db = openDb(":memory:");
  const runs = createRuns(db);
  const app = createApp(db, runs);
  const page = async (url: string, init?: RequestInit) => app.request(url, { ...init, headers: { ...(init?.headers as Record<string, string>), Origin: "http://localhost" } });
  restoreEnv = setEnv({
    CLAUDE_PATH: STAND_IN,
    JOB_SEARCH_DIR: JOB_SEARCH,
    STAND_IN_RUN: "attempts",
    STAND_IN_DELAY_MS: "0",
    STAND_IN_OUTCOMES: outcomes,
    STAND_IN_ATTEMPTS: JSON.stringify([{ id: "t1", tool: "Bash", input: { command: "ls job_scraper && pwd" } }]),
  });
  try {
    for (const allow of [true, false]) {
      await startRun("rank", null, page);
      const ask = await until("a card", async () => (await fetchRun(page)).run?.asks[0], 20_000);
      expect((await answerAsk(ask.id, allow, page)).run!.asks).toEqual([]);
      const run = await ended(runs);
      expect(JSON.parse(readFileSync(outcomes, "utf8").trim().split("\n").pop()!)).toMatchObject({ id: "t1", allowed: allow, by: "prompt" });
      expect(run.refused).toEqual(allow ? [] : [{ what: "Run ls job_scraper && pwd", reason: "denied" }]);
    }
  } finally {
    await runs.close();
    db.close();
    temp.remove();
  }
}, 40_000);

test("markup in what Claude writes shows as text, and never becomes a link", async () => {
  restoreEnv = setEnv({ CLAUDE_PATH: STAND_IN, JOB_SEARCH_DIR: JOB_SEARCH, STAND_IN_RUN: "hostile", STAND_IN_DELAY_MS: "0" });
  const db = openDb(":memory:");
  const runs = createRuns(db);
  runs.start("rank");
  // The run waits on the card for its joined command; shown, then denied.
  const waiting = structuredClone(await until("a card", () => runs.answer().run?.asks[0] && runs.answer().run));
  runs.answerAsk(waiting.asks[0]!.id, false);
  const hostile = await ended(runs);
  // The last step is only on screen while the run goes on.
  const going = { ...hostile, status: "running" as const };
  expect([hostile.step, hostile.refused.map(({ what }) => what).join(), hostile.summary].every((text) => text?.includes("<img src=x onerror=alert(1)>"))).toBe(true);
  expect([waiting.asks[0]!.what, hostile.refused.map(({ what }) => what).join()].every((text) => text.includes("<img src=x onerror=alert(1)>"))).toBe(true);
  for (const state of [hostile, going, waiting]) {
    const html = panel(state) + renderToStaticMarkup(createElement("div", null, announcement(state)));
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toMatch(/<(img|script|a)\b/);
  }
}, 30_000);

test("a Markdown summary from Claude is formatted, and its HTML, images and unsafe links show as text", async () => {
  restoreEnv = setEnv({ CLAUDE_PATH: STAND_IN, JOB_SEARCH_DIR: JOB_SEARCH, STAND_IN_RUN: "markdown", STAND_IN_DELAY_MS: "0" });
  const db = openDb(":memory:");
  const runs = createRuns(db);
  try {
    runs.start("rank");
    const html = panel(await ended(runs));
    for (const part of ["<h3>Job Ranking</h3>", "<strong>Ranked 2 new jobs.</strong>", "<code>rank_state.py</code>", "<ol><li>", "<table>", "<hr/>"]) expect(html).toContain(part);
    expect(html.match(/<a\b[^>]*>/g)).toEqual(['<a href="https://jobs.example.com/bluefin/ai-operations-program-manager" target="_blank" rel="noopener noreferrer">']);
    for (const part of ["[bad](javascript:alert(1))", "![logo](https://jobs.example.com/logo.png)", "&lt;script&gt;alert(1)&lt;/script&gt;", "&lt;img src=x onerror=alert(1)&gt;"]) {
      expect(html).toContain(part);
    }
    expect(html).not.toMatch(/<(img|script)\b/);
  } finally {
    await runs.close();
    db.close();
  }
}, 30_000);

test("a failed run says why in the panel and to a screen reader, as text and capped; the buttons come back on and the snapshot isn't fetched again", async () => {
  restoreEnv = setEnv({ CLAUDE_PATH: STAND_IN, JOB_SEARCH_DIR: JOB_SEARCH, STAND_IN_RUN: "hostile-failed", STAND_IN_DELAY_MS: "0" });
  const db = openDb(":memory:");
  const runs = createRuns(db);
  try {
    runs.start("rank");
    const failed = await ended(runs);
    expect(failed.problem).toStartWith(troubleMessage("failed"));
    expect(failed.problem).toContain(`Claude Code said: “<img src=x onerror=alert(1)>`);
    const quoted = failed.problem!.slice(failed.problem!.indexOf("“") + 1, -1);
    expect(quoted).toHaveLength(MAX_QUOTED);
    expect(quoted).toEndWith("…");
    const html = panel(failed) + renderToStaticMarkup(createElement("div", null, announcement(failed)));
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt; &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toMatch(/<(img|script|a)\b/);
    expect(announcement(failed)).toBe(`Rank: Failed. ${failed.problem}`);
    expect(runButtonReason(runs.answer())).toBeNull();
    expect(refreshedRun(null, failed)).toBe(false);
  } finally {
    await runs.close();
    db.close();
  }
}, 30_000);

test("markup in a focus, in what the exporter says and in a snapshot problem shows as text", async () => {
  const temp = tempDir();
  const folder = join(temp.dir, "job-search");
  cpSync(JOB_SEARCH, folder, { recursive: true });
  const hostileVersion = join(temp.dir, "hostile-version.json");
  writeFileSync(hostileVersion, JSON.stringify({ ...fixture("demo-snapshot.json"), schemaVersion: "<img src=x onerror=alert(1)>" }));
  restoreEnv = setEnv({ CLAUDE_PATH: STAND_IN, JOB_SEARCH_DIR: folder, STAND_IN_RUN: "scrape", STAND_IN_DELAY_MS: "0", STAND_IN_EXPORT: "hostile", STAND_IN_SNAPSHOT: hostileVersion });
  const db = openDb(":memory:");
  const runs = createRuns(db);
  const focus = "<img src=x onerror=alert(1)> <script>alert(1)</script>";
  try {
    const shown: Run[] = [];
    for (const exporter of ["hostile", "normal"]) {
      process.env.STAND_IN_EXPORT = exporter;
      runs.start("scrape", focus);
      shown.push(await ended(runs));
    }
    expect(shown.map((run) => run.refresh?.status)).toEqual(["failed", "failed"]);
    for (const state of shown) {
      expect(state.focus).toBe(focus);
      expect(JSON.stringify(state.refresh)).toContain("<img src=x onerror=alert(1)>");
      const html = panel(state) + renderToStaticMarkup(createElement("div", null, announcement(state)));
      expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
      expect(html).not.toMatch(/<(img|script|a)\b/);
    }
    expect(panel(shown[0]!)).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  } finally {
    await runs.close();
    db.close();
    temp.remove();
  }
}, 30_000);

test("when the snapshot can't be used, the run controls are still there, so a run can export a new one", () => {
  const problem = createElement(SnapshotScreen, { problem: "Snapshot file not found.", path: "/nowhere/reports/jobsleuth-snapshot.json" });
  const html = inPage({ unavailable: null, run: null }, problem);
  expect(runControls(html)).toContain(`${buttons}<p class="hint"`);
  expect(html).toContain("Snapshot file not found.");
  expect(runControls(inPage({ unavailable: null, run: run() }, problem))).toContain(">Rank is running.</span>");
});
