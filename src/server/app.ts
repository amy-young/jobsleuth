import { Hono } from "hono";
import type { Database } from "bun:sqlite";
import { cleanFocus, isRunType, MAX_FOCUS, RUN_TYPES } from "../shared/run";
import { recentRuns, recordEvent } from "./db";
import { ownPageOnly } from "./ownPage";
import { createRuns } from "./runs";
import { loadSnapshot } from "./snapshot";

// The API. Every route the UI calls lives under /api. /health answers once the app can serve.
export function createApp(db: Database, runs = createRuns(db)): Hono {
  const app = new Hono();
  app.use("/api/*", ownPageOnly);
  app.get("/health", (c) => c.text("ok"));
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
  // The one run. Its state is the server's, so the page only ever asks for it. Every refusal is `{ problem }`.
  app.get("/api/run", (c) => c.json(runs.answer()));
  app.post("/api/run", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { type?: unknown; focus?: unknown } | null;
    if (!isRunType(body?.type)) return c.json({ problem: "That isn't a kind of run." }, 400);
    // A focus is one line of plain text, kept short; an empty one is none.
    if (body.focus != null && typeof body.focus !== "string") return c.json({ problem: "That isn't a focus." }, 400);
    const focus = cleanFocus(body.focus ?? "") || null;
    if (focus !== null && !RUN_TYPES[body.type].focus) return c.json({ problem: `${RUN_TYPES[body.type].name} doesn't take a focus.` }, 400);
    if (focus !== null && focus.length > MAX_FOCUS) return c.json({ problem: `The focus can be at most ${MAX_FOCUS} characters.` }, 400);
    const problem = runs.start(body.type, focus);
    return problem === null ? c.json(runs.answer(), 202) : c.json({ problem }, 409);
  });
  // The owner's Allow or Deny for a waiting request. ownPageOnly keeps other websites out, as for every change.
  app.post("/api/run/answer", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { id?: unknown; allow?: unknown } | null;
    if (typeof body?.id !== "string" || typeof body.allow !== "boolean") return c.json({ problem: "That isn't an answer." }, 400);
    return runs.answerAsk(body.id, body.allow)
      ? c.json(runs.answer())
      : c.json({ problem: "That request isn't waiting for an answer any more." }, 409);
  });
  // The runs that have ended, newest first. A failed read goes to Hono's default error handler, which logs it and answers 500.
  app.get("/api/run/history", (c) => c.json({ runs: recentRuns(db) }));
  app.post("/api/run/stop", (c) =>
    runs.stop() ? c.json(runs.answer(), 202) : c.json({ problem: "Nothing is running." }, 409),
  );
  return app;
}
