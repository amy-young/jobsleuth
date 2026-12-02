import { afterEach, beforeEach, expect, test } from "bun:test";
import { createApp } from "../server/app";
import { openDb } from "../server/db";
import { fetchSnapshot } from "./fetchSnapshot";

// The server reads SNAPSHOT_PATH; clear the shell's value so this test serves the demo, then put it back.
const saved = process.env.SNAPSHOT_PATH;
beforeEach(() => delete process.env.SNAPSHOT_PATH);
afterEach(() => {
  if (saved === undefined) delete process.env.SNAPSHOT_PATH;
  else process.env.SNAPSHOT_PATH = saved;
});

test("fetches the snapshot from the route the server serves", async () => {
  const db = openDb(":memory:");
  try {
    const app = createApp(db);
    expect(await fetchSnapshot(async (url) => app.request(url))).toEqual(await (await app.request("/api/snapshot")).json());
  } finally {
    db.close();
  }
});
