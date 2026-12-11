import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { createApp } from "../server/app";
import { openDb, summarizeEvents } from "../server/db";
import { recordOpen } from "./recordOpen";

const saved = process.env.SNAPSHOT_PATH;
let logged: ReturnType<typeof spyOn<Console, "error">>;
beforeEach(() => {
  logged = spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  logged.mockRestore();
  if (saved === undefined) delete process.env.SNAPSHOT_PATH;
  else process.env.SNAPSHOT_PATH = saved;
});

test("records one open through the route the server serves", async () => {
  process.env.SNAPSHOT_PATH = join(import.meta.dir, "../../fixtures/demo-snapshot.json");
  const db = openDb(":memory:");
  try {
    const app = createApp(db);
    await recordOpen(async (url, init) => app.request(url, { ...init, headers: { Origin: "http://localhost" } })); // as a browser adds
    expect(summarizeEvents(db, "opened").count).toBe(1);
    expect(logged).not.toHaveBeenCalled();
  } finally {
    db.close();
  }
});

test("a request that fails is logged, not thrown", async () => {
  await expect(recordOpen(async () => Promise.reject(new Error("offline")))).resolves.toBeUndefined();
  expect(logged).toHaveBeenCalled();
});

test("an answer that is not ok is logged, not thrown", async () => {
  await expect(recordOpen(async () => new Response(null, { status: 500 }))).resolves.toBeUndefined();
  expect(logged).toHaveBeenCalled();
});
