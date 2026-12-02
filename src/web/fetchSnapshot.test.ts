import { expect, test } from "bun:test";
import { createApp } from "../server/app";
import { openDb } from "../server/db";
import { fetchSnapshot } from "./fetchSnapshot";

test("fetches the snapshot from the route the server serves", async () => {
  const db = openDb(":memory:");
  try {
    const app = createApp(db);
    expect(await fetchSnapshot(async (url) => app.request(url))).toEqual(await (await app.request("/api/snapshot")).json());
  } finally {
    db.close();
  }
});
