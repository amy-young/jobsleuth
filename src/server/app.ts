import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { countEvents } from "./db";
import { loadSnapshot } from "./snapshot";

// The API. Every route the UI calls lives under /api. /health answers once the app can serve.
export function createApp(db: Database): Hono {
  const app = new Hono();
  app.get("/health", (c) => c.text("ok"));
  app.get("/api/events/count", (c) => c.json(countEvents(db)));
  app.get("/api/snapshot", (c) => {
    const answer = loadSnapshot();
    return "problem" in answer ? c.json(answer, 500) : c.json(answer);
  });
  return app;
}
