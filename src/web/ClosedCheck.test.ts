import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ClosedCheck, ClosedCheckAnswer } from "../shared/closedCheck";
import { ClosedCheckView } from "./ClosedCheck";

const check = (more: Partial<ClosedCheck>): ClosedCheck => ({ status: "checking", done: 12, total: 40, closed: 0, unchecked: 0, slowed: [], stopped: false, ...more });
const render = (answer: ClosedCheckAnswer | null, { runReason = null, problem = null }: { runReason?: string | null; problem?: string | null } = {}) =>
  renderToStaticMarkup(createElement(ClosedCheckView, { answer, runReason, problem, onCheck: () => {}, onStop: () => {} }));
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
  const html = render({ unavailable: null, check: check({ status: "ended", done: 40, closed: 3, unchecked: 4 }) });
  expect(html).toContain('role="status">3 jobs have closed and were moved to Hidden jobs. 4 couldn&#x27;t be checked.</p>');
  expect(button(html, "Stop")).toBeNull();
});

test("the button is off, with its reason, while a run goes or without the folder; a refusal is an alert", () => {
  const running = render({ unavailable: null, check: null }, { runReason: "Rank is running." });
  expect(button(running, "Check for closed jobs")).toContain('disabled=""');
  const [, reasonId] = button(running, "Check for closed jobs")!.match(/aria-describedby="([^" ]+) /)!;
  expect(running).toContain(`<span id="${reasonId}">Rank is running.</span>`);
  const folderless = render({ unavailable: "Set JOB_SEARCH_DIR to your AI Job Search folder to use this.", check: null });
  expect(button(folderless, "Check for closed jobs")).toContain('disabled=""');
  expect(folderless).toContain(">Set JOB_SEARCH_DIR to your AI Job Search folder to use this.</span>");
  expect(render({ unavailable: null, check: null }, { problem: "Rank is running." })).toContain('<p role="alert">Rank is running.</p>');
});

test("markup in a site's name or a refusal shows as text", () => {
  const html = render(
    { unavailable: null, check: check({ status: "ended", slowed: [{ site: "<img src=x onerror=alert(1)>", skipped: 2 }] }) },
    { problem: "<script>alert(1)</script>" },
  );
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<script");
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt; asked us to slow down, so 2 of its jobs weren&#x27;t checked.");
});
