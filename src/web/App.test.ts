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

test("a snapshot with a null entry in jobs shows the problem naming the entry and the path, not a blank page", async () => {
  const demo = JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures/demo-snapshot.json"), "utf8"));
  const path = join(dir, "jobs-null-entry.json");
  writeFileSync(path, JSON.stringify({ ...demo, jobs: [null, demo.jobs[0]] }));
  process.env.SNAPSHOT_PATH = path;

  const app = createApp(db);
  const answer = await fetchSnapshot(async (url) => app.request(url));
  const html = renderToStaticMarkup(createElement(SnapshotScreen, answer));
  expect(html).toContain("jobs[0]");
  expect(html).toContain(path);
  expect(html).not.toContain("Job matches");
});
