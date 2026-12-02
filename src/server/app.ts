import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { countEvents } from "./db";
import { loadSnapshot } from "./snapshot";

// The API. Every route the UI calls lives under /api. /health answers once the app can serve.
// snapshotPath is SNAPSHOT_PATH; when it is unset the demo snapshot is served.
export function createApp(db: Database, snapshotPath?: string): Hono {
  const app = new Hono();
  app.get("/health", (c) => c.text("ok"));
  app.get("/api/events/count", (c) => c.json(countEvents(db)));
  app.get("/api/snapshot", (c) => c.json(loadSnapshot(snapshotPath)));
  return app;
}
