import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { countEvents, recordEvent } from "./db";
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
  // One page load. Only an open of the user's own, usable snapshot counts toward the bet; demo opens record nothing.
  // A failed write throws to Hono's default error handler, which logs it and answers 500; the page ignores the answer.
  app.post("/api/opened", (c) => {
    const answer = loadSnapshot();
    if (!("problem" in answer) && answer.source === "own") recordEvent(db, "opened");
    return c.body(null, 204);
  });
  return app;
}
