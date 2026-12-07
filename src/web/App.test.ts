import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createApp } from "../server/app";
import { SnapshotScreen } from "./App";
import { fetchSnapshot } from "./fetchSnapshot";
import { FILTER_KEYS } from "./sessionState";

// Some tests set SNAPSHOT_PATH; put back whatever the shell had.
const saved = process.env.SNAPSHOT_PATH;
let dir: string;
let db: Database;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "app-screen-test-"));
  db = new Database(":memory:");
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

test("a loaded snapshot shows the match list by default and the applications list on the applications screen", () => {
  const snapshot = JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures/demo-snapshot.json"), "utf8"));
  const answer = { source: "demo" as const, staleAfter: { days: 14, invalid: null }, snapshot };
  const jobs = renderToStaticMarkup(createElement(SnapshotScreen, answer));
  expect(jobs).toContain('class="grid"');
  expect(jobs).not.toContain('class="apps"');
  const apps = renderToStaticMarkup(createElement(SnapshotScreen, { ...answer, screen: "applications" }));
  expect(apps).toContain('class="apps"');
  expect(apps).not.toContain('class="grid"');
});

/** Renders with a fake sessionStorage holding the given entries, as a reload of a tab that stored them would. */
function renderStored(entries: Record<string, string>, screen: "jobs" | "applications"): string {
  const snapshot = JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures/demo-snapshot.json"), "utf8"));
  const answer = { source: "demo" as const, staleAfter: { days: 14, invalid: null }, snapshot, screen };
  const map = new Map(Object.entries(entries));
  const g = globalThis as { sessionStorage?: Pick<Storage, "getItem" | "setItem"> };
  g.sessionStorage = { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => void map.set(key, value) };
  try {
    return renderToStaticMarkup(createElement(SnapshotScreen, answer));
  } finally {
    delete g.sessionStorage;
  }
}

test("after a reload, each screen shows its stored search and sort, and a stored search shows only as text", () => {
  const stored = {
    [FILTER_KEYS.applications]: JSON.stringify({ query: "<img src=x onerror=alert(1)>", sort: "deadline" }),
    [FILTER_KEYS.jobs]: JSON.stringify({ query: "", locationOkOnly: false, sort: "pay" }),
  };
  const apps = renderStored(stored, "applications");
  expect(apps).toContain('<option value="deadline" selected="">');
  expect(apps).toContain('value="&lt;img src=x onerror=alert(1)&gt;"');
  expect(apps).not.toContain("<img src=x");
  expect(renderStored(stored, "jobs")).toContain('<option value="pay" selected="">');
});

test("a stored sort that no longer exists, or stored text that is not JSON, shows the default sort", () => {
  const html = renderStored({ [FILTER_KEYS.applications]: JSON.stringify({ sort: "salary" }), [FILTER_KEYS.jobs]: "{not json" }, "applications");
  expect(html).toContain('<option value="recent" selected="">');
  expect(renderStored({ [FILTER_KEYS.jobs]: "{not json" }, "jobs")).toContain('<option value="fit" selected="">');
});
