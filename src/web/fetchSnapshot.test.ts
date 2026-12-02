import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app";
import { openDb } from "../server/db";
import { fetchSnapshot } from "./fetchSnapshot";

// The server reads SNAPSHOT_PATH; clear the shell's value so each test chooses its own, then put it back.
const saved = process.env.SNAPSHOT_PATH;
let dir: string;
beforeEach(() => {
  delete process.env.SNAPSHOT_PATH;
  dir = mkdtempSync(join(tmpdir(), "fetch-snapshot-test-"));
});
afterEach(() => {
  if (saved === undefined) delete process.env.SNAPSHOT_PATH;
  else process.env.SNAPSHOT_PATH = saved;
  rmSync(dir, { recursive: true, force: true });
});

/** Fetches through the real route, the way the page does. */
async function fetchFromServer() {
  const db = openDb(":memory:");
  try {
    const app = createApp(db);
    return { answer: await fetchSnapshot(async (url) => app.request(url)), served: await (await app.request("/api/snapshot")).json() };
  } finally {
    db.close();
  }
}

const demo = () => JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures/demo-snapshot.json"), "utf8"));

test("fetches the snapshot from the route the server serves", async () => {
  const { answer, served } = await fetchFromServer();
  expect(answer).toEqual(served);
});

const broken: [string, string | null, string][] = [
  ["a missing file", null, "not found"],
  ["a file that is not JSON", "{ not json", "not valid JSON"],
  ["a file missing required fields", JSON.stringify({ ...demo(), jobs: undefined }), "missing required fields: jobs"],
  ["a schemaVersion major other than 1", JSON.stringify({ ...demo(), schemaVersion: "2.0.0" }), "2.0.0 is not supported; this app reads version 1.x"],
  ["a schemaVersion that is not a string", JSON.stringify({ ...demo(), schemaVersion: 2 }), "version 2 is not supported; this app reads version 1.x"],
];

for (const [name, text, words] of broken) {
  test(`${name} comes back as the problem and the path, not an error`, async () => {
    const path = join(dir, "snapshot.json");
    if (text !== null) writeFileSync(path, text);
    process.env.SNAPSHOT_PATH = path;
    const { answer } = await fetchFromServer();
    expect(answer).toEqual({ problem: expect.stringContaining(words), path });
  });
}

test("a non-ok answer that is not a snapshot problem is still an error", async () => {
  await expect(fetchSnapshot(async () => new Response("x", { status: 502 }))).rejects.toThrow("GET /api/snapshot answered 502");
});
