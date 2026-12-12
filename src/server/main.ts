import { join } from "node:path";
import { serveStatic } from "hono/bun";
import { createApp } from "./app";
import { closeOnSignals } from "./closing";
import { openDb } from "./db";
import { createRuns } from "./runs";

// Production mode: one process serves the API and the built UI from dist/.
const port = Number(process.env.PORT ?? 3000);
const dataDir = process.env.DATA_DIR ?? "data";
const db = openDb(join(dataDir, "app.db"));
const runs = createRuns(db);
const app = createApp(db, runs);
app.use("/*", serveStatic({ root: "./dist" }));
app.get("*", serveStatic({ path: "./dist/index.html" }));

Bun.serve({ port, hostname: "127.0.0.1", fetch: app.fetch });
closeOnSignals(async () => {
  await runs.close();
  db.close();
});
console.log(`JobSleuth on http://127.0.0.1:${port}`);
