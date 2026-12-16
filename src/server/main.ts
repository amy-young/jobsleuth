import { join } from "node:path";
import { serveStatic } from "hono/bun";
import { createApp } from "./app";
import { closeOnSignals } from "./closing";
import { openDb } from "./db";
import { createClosedCheck } from "./closedCheck";
import { createPostingChecks } from "./postingChecks";
import { createRuns } from "./runs";
import { createWork } from "./work";

// Production mode: one process serves the API and the built UI from dist/.
const port = Number(process.env.PORT ?? 3000);
const dataDir = process.env.DATA_DIR ?? "data";
const db = openDb(join(dataDir, "app.db"));
const work = createWork();
const runs = createRuns(db, work);
const checks = createClosedCheck(db, work);
const postingChecks = createPostingChecks(db, work);
const app = createApp(db, work, runs, checks, postingChecks);
app.use("/*", serveStatic({ root: "./dist" }));
app.get("*", serveStatic({ path: "./dist/index.html" }));

Bun.serve({ port, hostname: "127.0.0.1", fetch: app.fetch });
closeOnSignals(async () => {
  await Promise.all([runs.close(), checks.close(), postingChecks.close()]);
  db.close();
});
console.log(`JobSleuth on http://127.0.0.1:${port}`);
