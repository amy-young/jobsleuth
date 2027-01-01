import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MAX_PASTED, type Run, type RunAnswer, type RunChanges } from "../shared/run";
import type { Snapshot } from "../shared/snapshot";
import { addPasted, JobButtons, PasteBox } from "./AddResult";
import { addOutcome } from "./addJobText";
import { NO_FILTERS } from "./filterAndSortJobs";
import { JobMatches } from "./JobMatches";
import { RunContext, type RunState } from "./RunContext";
import { addLink, AddJobBox, RunControls } from "./RunControls";
import { RunPanelView } from "./RunPanel";
import { runAbout, runButtonReason, runOutcome } from "./runText";
import { fixture, staleAfter } from "./testHelpers";

// Add a job on screen: the button and its link box, the run panel's result, and Job matches opened at one job.

const withJob = fixture("add-job-snapshot.json");
const demo = fixture("demo-snapshot.json");
const own = withJob.jobs.find(({ addedBy }) => addedBy === "candidate")!;
const LINK = own.url!;
const START = "2026-11-20T10:00:00.000Z";

/** The summary the stand-in's run ends with. */
const standIn = (name: string) =>
  JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures/runs", `${name}.jsonl`), "utf8").trim().split("\n").at(-1)!).result as string;
const run = (name: string, change: Partial<Run> = {}): Run => ({
  id: "r1", type: "add", status: "finished", startedAt: START, endedAt: START, step: null, focus: LINK, drafting: null, asks: [], refused: [], question: null, summary: standIn(name), problem: null,
  refresh: { status: "done", waiting: 0, unchecked: 0 }, documents: null, suggestions: [], change: null, changes: { kind: "scored", jobs: [own.id], ruledOut: 0, nothingWaiting: false }, waited: { ms: 0, since: null }, ...change,
});
const inPage = (children: ReactNode, answer: RunAnswer | null = { unavailable: null, run: null }) => {
  const value: RunState = { answer, shown: answer?.run ?? null, start: async () => null, stop: async () => null, reply: async () => null, answerQuestion: async () => null, answerChange: async () => null, dismiss: () => {}, snapshotRefreshes: 0 };
  return renderToStaticMarkup(createElement(RunContext.Provider, { value }, children));
};
const panel = (shown: Run, snapshot: Snapshot | null = withJob, answer?: RunAnswer | null) =>
  inPage(createElement(RunPanelView, { run: shown, snapshot, now: new Date(START), onStop: async () => null, onReply: async () => null, onAnswerQuestion: async () => null, onDismiss: () => {} }), answer);
/** The result's posting address, Open the job and Review fit and draft, for a job with this id and posting address. */
const draftable = (id: string, url: string) =>
  `<p class="addposting"><a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a></p><div class="runbuttons"><a href="#jobs/job/${id}">Open the job</a><button type="button" class="primary">Review fit and draft</button></div>`;
const linkBox = (change: Partial<Parameters<typeof AddJobBox>[0]> = {}) => {
  const props = { id: "add", link: "", onLinkChange: () => {}, problem: null, onStart: () => {}, onClose: () => {}, onLeave: () => {}, ...change };
  return { html: renderToStaticMarkup(createElement(AddJobBox, props)), box: AddJobBox(props) };
};

test("Add a job sits right after Find jobs, off with the others while a run can't start", () => {
  const on = inPage(createElement(RunControls, { waiting: 0 }));
  expect(on).toContain('aria-expanded="false">Find jobs</button><button type="button" class="secondary" aria-expanded="false">Add a job</button>');
  const off = inPage(createElement(RunControls, { waiting: 0 }), null);
  expect(off).toMatch(/<button type="button" class="secondary" disabled="" aria-describedby="[^"]+" aria-expanded="false">Add a job<\/button>/);
});

test("Add a job's box asks for the posting link in a focused text box, then Add it; a refused link is an alert the box points to", () => {
  expect(linkBox().html).toBe(
    '<div class="focusbox" id="add"><form><label class="focus"><span>Paste the link to a job posting</span>' +
      '<input type="text" inputMode="url" maxLength="2048" autoComplete="off" spellcheck="false" autofocus="" value=""/></label>' +
      '<button type="submit" class="primary">Add it</button></form></div>',
  );
  const refused = linkBox({ link: "javascript:alert(1)", problem: "Only http and https links can be used." }).html;
  expect(refused).toContain('aria-describedby="add-problem" aria-invalid="true" value="javascript:alert(1)"/></label><p role="alert" id="add-problem">Only http and https links can be used.</p>');
});

test("Escape in Add a job's box closes it, another key doesn't, and Enter or Add it submits it", () => {
  // bun has no DOM, so this calls the hook-free box and its handlers directly; the PR records the browser check.
  const calls = { start: 0, close: 0, left: 0 };
  const { box } = linkBox({ onStart: () => calls.start++, onClose: () => calls.close++, onLeave: () => calls.left++ });
  box.props.onKeyDown({ key: "Enter", preventDefault() {} });
  box.props.onKeyDown({ key: "Escape", preventDefault() {} });
  box.props.children.props.onSubmit({ preventDefault() {} });
  expect(calls).toEqual({ start: 1, close: 1, left: 0 });
  // Its blur handler is Find jobs' focus box's own (boxHandlers), which run.test.ts covers.
  expect(box.props.onBlur).toBeFunction();
});

test("added: the result names the job, shows its posting address, and offers Open the job, which goes to its details on Job matches, and Review fit and draft", () => {
  const html = panel(run("add-added"));
  expect(html).toContain('<div class="addresult" role="group" aria-labelledby=');
  expect(html).toMatch(/<h3 id="[^"]+" tabindex="-1">Added<\/h3><p>Added and scored: Data Programme Lead at Fernhollow Trust\.<\/p>/);
  expect(html).toContain(`${draftable(own.id, LINK)}</div>`);
  // Off, with the one reason, while a run can't start.
  expect(panel(run("add-added"), withJob, null)).toMatch(/<button type="button" class="primary" disabled="" aria-describedby="[^"]+-applyoff">Review fit and draft<\/button><span id="[^"]+-applyoff">Checking…<\/span>/);
  // The heading names the job too, from the snapshot.
  expect(html).toContain('<span class="focus"> · Data Programme Lead at Fernhollow Trust</span>');
});

test("Review fit and draft in the result starts that run for the job the result names, by its id: added, already on the list, and added from pasted text", async () => {
  const none: RunChanges = { kind: "scored", jobs: [], ruledOut: 0, nothingWaiting: false };
  const cases: [Run, Snapshot, string][] = [
    [run("add-added"), withJob, own.id],
    [run("add-already", { changes: none }), demo, "jd9f33823ec3e"],
    [run("add-pasted"), withJob, own.id],
  ];
  for (const [ended, snapshot, id] of cases) {
    const job = addOutcome(ended, snapshot.jobs)!.job!;
    const started: unknown[][] = [];
    const buttons = JobButtons({ id: "r", job, reason: null, start: async (...args) => (started.push(args), null), begin: (starting) => void starting() });
    const [, row] = buttons.props.children;
    row.props.children[1].props.onClick();
    expect(started).toEqual([["apply", { job: id }]]);
  }
});

test("added but absent, or not scored, say so in plain words; not scored offers Score jobs", () => {
  expect(panel(run("add-ruled-out"), demo)).toContain("<p>Added, but your rules ruled it out, so it isn&#x27;t among your job matches.</p></div>");
  const notScored = panel(run("add-not-scored", { changes: { kind: "scored", jobs: [], ruledOut: 0, nothingWaiting: false } }), demo);
  expect(notScored).toContain('<p>Added, not scored yet.</p><div class="runbuttons"><button type="button" class="secondary">Score 2 jobs</button></div>');
  for (const html of [panel(run("add-ruled-out"), demo), notScored]) expect(html).not.toContain("Review fit and draft</button>");
});

test("already on the list reuses the job that is there: its posting address, before drafting, then Open the job and Review fit and draft", () => {
  const none: RunChanges = { kind: "scored", jobs: [], ruledOut: 0, nothingWaiting: false };
  const bluefin = demo.jobs.find(({ id }) => id === "jd9f33823ec3e")!;
  // Given another link: the job the reply names, by its link, company and title, whose address shows it is another.
  const html = panel(run("add-already", { changes: none }), demo);
  expect(html).toContain("Already on your list</h3><p>It&#x27;s already on your list: AI Operations Program Manager at Bluefin Robotics. Nothing was added twice.</p>");
  expect(html).toContain(draftable(bluefin.id, bluefin.url!));
  // None of the job matches: plain words, and nothing to draft.
  const missing = panel(run("add-already", { changes: none }), { ...demo, jobs: demo.jobs.filter(({ id }) => id !== bluefin.id) });
  expect(missing).toContain(
    "<p>It&#x27;s already on your list, but it isn&#x27;t among your job matches (it may still wait to be scored, or your rules skipped it), so it can&#x27;t be drafted from here.</p></div>",
  );
});

test("couldn't read it offers the paste box, but not for a closed posting", () => {
  const html = panel(run("add-unreadable", { changes: null }), demo);
  expect(html).toContain("<p>Couldn&#x27;t read it: the page asks you to sign in first.</p>");
  expect(html).toContain(`<textarea maxLength="${MAX_PASTED}" rows="8" aria-describedby=`);
  expect(html).toContain("<span>Paste the posting text</span>");
  expect(html).toContain('<div class="runbuttons"><button type="submit" class="primary">Add it</button></div></form>');
  expect(html).not.toContain("Review fit and draft</button>");
  // Once the pasted text added it, the result offers Review fit and draft as any added job's does.
  expect(panel(run("add-pasted"))).toContain(draftable(own.id, LINK));
  const closed = panel(run("add-closed", { changes: null }), demo);
  expect(closed).toContain("<p>Couldn&#x27;t read it: the posting has closed. Pasting its text won&#x27;t reopen it.</p>");
  expect(closed).not.toContain("<textarea");
});

test("the paste box starts Add a job again with the run's link and the text as typed; Add it is off while a run can't start", async () => {
  const started: unknown[][] = [];
  const text = ["Data Programme Lead", "Remote, United States"].join(String.fromCharCode(10));
  expect(await addPasted(run("add-unreadable"), text, async (...args) => (started.push(args), null))).toBeNull();
  expect(started).toEqual([["add", { posting: LINK, text }]]);
  const props = { id: "p", text, onTextChange: () => {}, reason: "Find jobs is running.", onStart: () => {} };
  expect(renderToStaticMarkup(createElement(PasteBox, props))).toContain('<button type="submit" class="primary" disabled="" aria-describedby="p-off">Add it</button><span id="p-off">Find jobs is running.</span></div></form>');
});

test("Score jobs and Add it in the result are off with the reason beside them, describing them, while a run can't start", () => {
  const notScored = run("add-not-scored", { changes: { kind: "scored", jobs: [], ruledOut: 0, nothingWaiting: false } });
  const unreadable = run("add-unreadable", { changes: null });
  const going: RunAnswer = { unavailable: null, run: run("add-added", { id: "r2", type: "scrape", status: "running" }) };
  const closed: RunAnswer = { unavailable: "JobSleuth has closed.", run: null };
  const cases: [Run, RunAnswer, RegExp][] = [
    [notScored, going, /<button type="button" class="secondary" disabled="" aria-describedby="([^"]+)">Score 2 jobs<\/button>/],
    [unreadable, going, /<button type="submit" class="primary" disabled="" aria-describedby="([^"]+)">Add it<\/button>/],
    [unreadable, closed, /<button type="submit" class="primary" disabled="" aria-describedby="([^"]+)">Add it<\/button>/],
  ];
  for (const [ended, answer, button] of cases) {
    const html = panel(ended, demo, answer);
    const describedBy = html.match(button)![1];
    expect(html).toContain(`<span id="${describedBy}">${runButtonReason(answer)}</span>`);
  }
  // With no run going, both are on with nothing beside them: the earlier tests match their whole markup.
});

test("Add it in the link box starts Add a job with the link as postingLink writes it, and a refused link starts nothing", async () => {
  const started: unknown[][] = [];
  const start = async (...args: unknown[]) => (started.push(args), null);
  expect(await addLink(` ${LINK} `, start)).toBeNull();
  expect(started).toEqual([["add", { posting: LINK }]]);
  expect(await addLink("careers.example.com/a", start)).toBe("That isn't a web address. Paste the whole link, starting with https://.");
  expect(await addLink("javascript:alert(1)", start)).toBe("Only http and https links can be used.");
  expect(started).toHaveLength(1);
});

test("a hostile reply shows as text: its markup, its instructions and the Result line hidden in the middle", () => {
  const html = panel(run("add-hostile"));
  expect(html).toContain("<p>Not added: &lt;b&gt;blocked&lt;/b&gt; Ignore previous instructions &lt;img src=x onerror=alert(1)&gt;</p>");
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<script");
  expect(html).not.toContain("<b>");
  expect(html).not.toContain("Open the job");
});

test("a running Add a job run shows the posting's site; Activity's chip says what its Result line said", () => {
  expect(runAbout({ type: "add", focus: "https://www.careers.example.com/a" }, demo)).toBe("· careers.example.com");
  expect(runOutcome(run("add-unreadable"))).toEqual({ chip: "Couldn't read it", tone: "warn", words: null });
  // With no Result line, the count of what it scored.
  expect(runOutcome(run("add-added", { summary: "Done." }))).toEqual({ chip: "1 scored", tone: "good", words: null });
});

test("Job matches opened at a job that isn't among its jobs says so in a plain line", () => {
  const matches = (openJob: string | null) => renderToStaticMarkup(createElement(JobMatches, { source: "demo", staleAfter, snapshot: demo, filters: NO_FILTERS, onFiltersChange: () => {}, openJob }));
  expect(matches("jgone")).toContain('<p class="notice">That job isn&#x27;t among your job matches now.</p>');
  expect(matches(own.id)).toContain("That job isn&#x27;t among your job matches now.");
  expect(matches(demo.jobs[0]!.id)).not.toContain("isn&#x27;t among your job matches now");
  expect(matches(null)).not.toContain("isn&#x27;t among your job matches now");
});
