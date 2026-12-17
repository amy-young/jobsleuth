import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createApp } from "../server/app";
import { openDb } from "../server/db";
import { afterFetch, SnapshotScreen, type State } from "./App";
import { routeFromHash, runJobsHref } from "./screens";
import { fetchSnapshot } from "./fetchSnapshot";
import { noReportText } from "./reportText";
import { FILTER_KEYS } from "./sessionState";

// Some tests set SNAPSHOT_PATH; put back whatever the shell had.
const saved = process.env.SNAPSHOT_PATH;
let dir: string;
let db: Database;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "app-screen-test-"));
  db = openDb(":memory:");
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  if (saved === undefined) delete process.env.SNAPSHOT_PATH;
  else process.env.SNAPSHOT_PATH = saved;
});

test("a snapshot problem answer shows the problem and the path, not the job matches", () => {
  const html = renderToStaticMarkup(
    createElement(SnapshotScreen, { problem: "Snapshot file not found.", path: "/home/someone/snapshot.json" }),
  );
  expect(html).toContain("Snapshot file not found.");
  expect(html).toContain("/home/someone/snapshot.json");
  expect(html).not.toContain("Job matches");
});

test("a snapshot whose jobs is null shows the problem and the path, not a blank page", async () => {
  const demo = JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures/demo-snapshot.json"), "utf8"));
  const path = join(dir, "jobs-null.json");
  writeFileSync(path, JSON.stringify({ ...demo, jobs: null }));
  process.env.SNAPSHOT_PATH = path;

  const app = createApp(db);
  const answer = await fetchSnapshot(async (url) => app.request(url));
  const html = renderToStaticMarkup(createElement(SnapshotScreen, answer));
  expect(html).toContain("wrong type");
  expect(html).toContain("jobs");
  expect(html).toContain(path);
  expect(html).not.toContain("Job matches");
});

test("a route naming a run opens Job matches at that run's jobs, in place of the search and sorts; with none, the search and sorts", () => {
  const snapshot = JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures/demo-snapshot.json"), "utf8"));
  const answer = { source: "demo" as const, staleAfter: { days: 14, invalid: null }, snapshot };
  // Rendered once, the run is still being read.
  const fromRun = renderToStaticMarkup(createElement(SnapshotScreen, { ...answer, ...routeFromHash(runJobsHref("r1")) }));
  expect(fromRun).toContain("<p>Loading…</p>");
  expect(fromRun).not.toContain('class="controls"');
  expect(fromRun).not.toContain('class="grid"');
  const all = renderToStaticMarkup(createElement(SnapshotScreen, { ...answer, ...routeFromHash("#jobs") }));
  expect(all).toContain('class="controls"');
  expect(all).not.toContain("Loading…");
});

test("a loaded snapshot shows the match list by default, and the applications and research screens their own lists", () => {
  const snapshot = JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures/demo-snapshot.json"), "utf8"));
  const answer = { source: "demo" as const, staleAfter: { days: 14, invalid: null }, snapshot };
  const jobs = renderToStaticMarkup(createElement(SnapshotScreen, answer));
  expect(jobs).toContain('class="grid"');
  expect(jobs).not.toContain('class="apps"');
  const apps = renderToStaticMarkup(createElement(SnapshotScreen, { ...answer, screen: "applications" }));
  expect(apps).toContain('class="apps"');
  expect(apps).not.toContain('class="grid"');
  const research = renderToStaticMarkup(createElement(SnapshotScreen, { ...answer, screen: "research" }));
  expect(research).toContain('class="research"');
  expect(research).not.toContain('class="grid"');
  expect(research).not.toContain('class="apps"');
  const reports = renderToStaticMarkup(createElement(SnapshotScreen, { ...answer, screen: "reports" }));
  expect(reports).toContain('aria-label="Suggested reports"');
  expect(reports).not.toContain('class="grid"');
  expect(reports).not.toContain('class="research"');
});

/** Renders with a fake sessionStorage holding the given entries, as a reload of a tab that stored them would. */
function renderStored(entries: Record<string, string>, screen: "jobs" | "applications" | "reports" | "runs", application: string | null = null): string {
  const snapshot = JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures/demo-snapshot.json"), "utf8"));
  const answer = { source: "demo" as const, staleAfter: { days: 14, invalid: null }, snapshot, screen, application };
  const map = new Map(Object.entries(entries));
  const g = globalThis as { sessionStorage?: Pick<Storage, "getItem" | "setItem"> };
  g.sessionStorage = { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => void map.set(key, value) };
  try {
    return renderToStaticMarkup(createElement(SnapshotScreen, answer));
  } finally {
    delete g.sessionStorage;
  }
}

test("after a reload, each screen shows its stored search, sort and work style, and a stored search shows only as text", () => {
  const stored = {
    [FILTER_KEYS.applications]: JSON.stringify({ query: "<img src=x onerror=alert(1)>", sort: "deadline" }),
    [FILTER_KEYS.jobs]: JSON.stringify({ query: "", workStyle: "hybrid", sort: "pay" }),
  };
  const apps = renderStored(stored, "applications");
  expect(apps).toContain('<option value="deadline" selected="">');
  expect(apps).toContain('value="&lt;img src=x onerror=alert(1)&gt;"');
  expect(apps).not.toContain("<img src=x");
  const jobs = renderStored(stored, "jobs");
  expect(jobs).toContain('<option value="pay" selected="">');
  expect(jobs).toContain('<input type="radio" name="workstyle" checked="" value="hybrid"/>');
  const invalid = renderStored({ [FILTER_KEYS.jobs]: JSON.stringify({ query: "", workStyle: "Hybrid", sort: "pay" }) }, "jobs");
  expect(invalid).toContain('<input type="radio" name="workstyle" checked="" value="any"/>');
});

test("after a reload, Activity shows its stored Show and Type, and an invalid one falls back field by field", () => {
  const stored = renderStored({ [FILTER_KEYS.runs]: JSON.stringify({ show: "attention", type: "apply" }) }, "runs");
  expect(stored).toContain('<button type="button" aria-pressed="true">Needs attention</button>');
  expect(stored).toContain('<option value="apply" selected="">');
  const invalid = renderStored({ [FILTER_KEYS.runs]: JSON.stringify({ show: "attention", type: "everything" }) }, "runs");
  expect(invalid).toContain('<button type="button" aria-pressed="true">Needs attention</button>');
  expect(invalid).toContain('<option value="any" selected="">');
});

test("after a reload, the reports screen shows its stored question and the report it asks for, and an invalid one falls back to the empty box", () => {
  const pto = renderStored({ [FILTER_KEYS.reports]: JSON.stringify({ query: "pto" }) }, "reports");
  expect(pto).toContain('value="pto"');
  expect(pto).toContain('class="benefits"');
  for (const bad of [JSON.stringify({ query: 3 }), "not json"]) {
    const html = renderStored({ [FILTER_KEYS.reports]: bad }, "reports");
    expect(html).toContain(noReportText(""));
    expect(html).toContain('value=""');
  }
});

test("new data after a run replaces what is shown; a problem while a snapshot is shown keeps it and says so", () => {
  const snapshot = JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures/demo-snapshot.json"), "utf8"));
  const before = { source: "own" as const, staleAfter: { days: 14, invalid: null }, snapshot };
  const after = { ...before, snapshot: { ...snapshot, jobs: [{ ...snapshot.jobs[0], company: "Quillfeather Labs" }] } };
  const problem = { problem: "Snapshot file not found.", path: "/home/someone/reports/jobsleuth-snapshot.json" };
  const shown: State = { status: "loaded", data: before, refreshProblem: null };

  expect(afterFetch({ status: "loading" }, { answer: before })).toEqual(shown);
  expect(afterFetch(shown, { answer: after })).toEqual({ status: "loaded", data: after, refreshProblem: null });
  const kept = afterFetch(shown, { answer: problem });
  expect(kept).toEqual({
    status: "loaded",
    data: before,
    refreshProblem: "The new results couldn't be loaded, so this shows the earlier data. Snapshot file not found. (/home/someone/reports/jobsleuth-snapshot.json) Reload to try again.",
  });
  expect(afterFetch(shown, { error: "TypeError: Failed to fetch" })).toMatchObject({ data: before, refreshProblem: expect.stringContaining("Failed to fetch") });
  // Once new data arrives, the old problem goes; a problem on screen is replaced by whatever comes.
  expect(afterFetch(kept, { answer: after })).toEqual({ status: "loaded", data: after, refreshProblem: null });
  const broken: State = { status: "loaded", data: problem, refreshProblem: null };
  expect(afterFetch(broken, { answer: after })).toEqual({ status: "loaded", data: after, refreshProblem: null });
  expect(afterFetch({ status: "error", message: "x" }, { answer: problem })).toEqual(broken);
  expect(afterFetch({ status: "loading" }, { error: "x" })).toEqual({ status: "error", message: "x" });

  // A kept snapshot shows why as text.
  const hostile = afterFetch(shown, { answer: { problem: "<img src=x onerror=alert(1)>", path: "/x" } });
  const alert = renderToStaticMarkup(createElement(SnapshotScreen, { ...before, refreshProblem: (hostile as { refreshProblem: string }).refreshProblem }));
  expect(alert).toContain('<p class="notice" role="alert">The new results couldn&#x27;t be loaded, so this shows the earlier data. &lt;img src=x onerror=alert(1)&gt; (/x) Reload to try again.</p>');
  expect(alert).toContain('class="grid"');
});

test("opened at an application by the route, Applications shows that card even when the stored search would hide it", () => {
  const stored = { [FILTER_KEYS.applications]: JSON.stringify({ query: "northwind", sort: "recent" }) };
  const draft = "aedac3526d261"; // the demo's Quillmark draft
  const card = '<li class="app" tabindex="-1" aria-label="Quillmark (Quillmark Studio) — Product Marketing Manager, AI">';
  expect(renderStored(stored, "applications")).not.toContain(card);
  const at = renderStored(stored, "applications", draft);
  expect(at).toContain(card);
  expect(at).toContain('value="northwind"');
});
