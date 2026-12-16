import { expect, test } from "bun:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ClosedCheck, ClosedCheckAnswer } from "../shared/closedCheck";
import type { Job } from "../shared/snapshot";
import { CheckJobList, ClosedCheckView, listedCheckJobs } from "./ClosedCheck";
import { fixture } from "./testHelpers";

const demo = fixture("demo-snapshot.json");
const check = (more: Partial<ClosedCheck>): ClosedCheck => ({ status: "checking", done: 12, total: 40, closed: 0, unchecked: [], silent: [], slowed: [], stopped: false, ...more });
const render = (
  answer: ClosedCheckAnswer | null,
  { runReason = null, problem = null, jobs = demo.jobs }: { runReason?: string | null; problem?: string | null; jobs?: readonly Job[] } = {},
) => renderToStaticMarkup(createElement(ClosedCheckView, { answer, jobs, onOpen: () => {}, runReason, problem, onCheck: () => {}, onStop: () => {} }));
const button = (html: string, words: string) => html.match(new RegExp(`<button[^>]*>${words}</button>`))?.[0] ?? null;

test("before any check: the button, the caveat under it, and an empty status line that is always there", () => {
  const html = render({ unavailable: null, check: null });
  expect(button(html, "Check for closed jobs")).toMatch(/^<button type="button" class="secondary" aria-describedby="[^"]+">/);
  expect(button(html, "Stop")).toBeNull();
  expect(html).toContain('<p class="checkstatus" role="status"></p>');
  expect(html).toContain("so this can miss a few.</p>");
  expect(html).not.toContain('role="alert"');
});

test("while a check goes: its progress is announced, Stop is beside the button, and the button stays focusable", () => {
  const html = render({ unavailable: null, check: check({}) });
  expect(html).toContain('role="status">Checking 12 of 40…</p>');
  expect(button(html, "Stop")).toBe('<button type="button" class="secondary">Stop</button>');
  expect(button(html, "Check for closed jobs")).toContain('aria-disabled="true"');
  expect(button(html, "Check for closed jobs")).not.toContain("disabled=\"\"");
  expect(button(render({ unavailable: null, check: check({ status: "stopping" }) }), "Stop")).toContain('aria-disabled="true"');
});

test("once it has ended: the ending is announced and Stop has gone", () => {
  const html = render({ unavailable: null, check: check({ status: "ended", done: 40, closed: 3, unchecked: ["a", "b", "c", "d"] }) });
  expect(html).toContain('role="status">3 jobs have closed and were moved to Hidden jobs. 4 couldn&#x27;t be checked.</p>');
  expect(button(html, "Stop")).toBeNull();
});

test("the button is off, with its reason, while a run goes or without the folder; a refusal is an alert", () => {
  const running = render({ unavailable: null, check: null }, { runReason: "Score new jobs is running." });
  expect(button(running, "Check for closed jobs")).toContain('disabled=""');
  const [, reasonId] = button(running, "Check for closed jobs")!.match(/aria-describedby="([^" ]+) /)!;
  expect(running).toContain(`<span id="${reasonId}">Score new jobs is running.</span>`);
  const folderless = render({ unavailable: "Set JOB_SEARCH_DIR to your AI Job Search folder to use this.", check: null });
  expect(button(folderless, "Check for closed jobs")).toContain('disabled=""');
  expect(folderless).toContain(">Set JOB_SEARCH_DIR to your AI Job Search folder to use this.</span>");
  expect(render({ unavailable: null, check: null }, { problem: "Score new jobs is running." })).toContain('<p role="alert">Score new jobs is running.</p>');
});

test("markup in a site's name or a refusal shows as text", () => {
  const html = render(
    { unavailable: null, check: check({ status: "ended", slowed: [{ site: "<img src=x onerror=alert(1)>", jobs: ["a", "b"] }] }) },
    { problem: "<script>alert(1)</script>" },
  );
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<script");
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt; asked us to slow down, so 2 of its jobs weren&#x27;t checked.");
});

test("under an ending that names jobs, Show these jobs opens them by group, closed at first; jobs hidden or gone since aren't listed", () => {
  const [a, b, c] = demo.jobs as [Job, Job, Job];
  const ended = check({ status: "ended", done: 40, unchecked: [a.id, "gone"], silent: [b.id], slowed: [{ site: "linkedin.com", jobs: [c.id] }] });
  const html = render({ unavailable: null, check: ended });
  const [, listId] = html.match(/<button type="button" class="toggle" aria-expanded="false" aria-controls="([^"]+)">Show these jobs<\/button>/)!;
  expect(html).toContain(`<div id="${listId}" hidden="">`);
  expect(html).toContain(`<h3>Couldn&#x27;t be checked</h3><ul><li><button type="button" class="clear">${a.company} — ${a.title}</button></li></ul>`);
  expect(html).toContain("<h3>On sites that don&#x27;t say whether a job has closed</h3>");
  expect(html).toContain("<h3>Not checked because linkedin.com asked us to slow down</h3>");
  expect(listedCheckJobs(ended, demo.jobs).map(({ jobs }) => jobs.map(({ id }) => id))).toEqual([[a.id], [b.id], [c.id]]);
  // The job that couldn't be checked has since been hidden: its group goes.
  expect(listedCheckJobs(ended, [b, c]).map(({ heading }) => heading)).toEqual([
    "On sites that don't say whether a job has closed",
    "Not checked because linkedin.com asked us to slow down",
  ]);
  // Nothing left to list, or still checking: no button.
  expect(render({ unavailable: null, check: ended }, { jobs: [] })).not.toContain("Show these jobs");
  expect(render({ unavailable: null, check: check({ unchecked: [a.id] }) })).not.toContain("Show these jobs");
  expect(render({ unavailable: null, check: check({ status: "ended", closed: 2 }) })).not.toContain("Show these jobs");
});

test("each listed job opens its details, with focus to come back to its own button", () => {
  const job = demo.jobs[0]!;
  const opened: [Job, unknown][] = [];
  const list = CheckJobList({ groups: [{ heading: "Couldn't be checked", jobs: [job] }], onOpen: (j, from) => opened.push([j, from]) });
  const button = (list.props.children as ReactElement[])[0]!.props.children[1].props.children[0].props.children;
  const from = {} as HTMLElement;
  button.props.onClick({ currentTarget: from });
  expect(opened).toEqual([[job, from]]);
});

test("markup in a listed job's company and title shows as text", () => {
  const hostile = fixture("hostile-snapshot.json");
  const html = render({ unavailable: null, check: check({ status: "ended", unchecked: hostile.jobs.map(({ id }) => id) }) }, { jobs: hostile.jobs });
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<script");
  expect(html).toContain("&lt;");
});
