// The stand-in for AI Job Search's exporter (`python tools/export_snapshot.py`), so no test needs Python. PYTHON_PATH
// points at it, and it is started in the job-search folder with the exporter's path as its one argument. Like the real
// one, it writes reports/jobsleuth-snapshot.json there. Environment variables choose what it does:
//   STAND_IN_EXPORT         normal (copy STAND_IN_SNAPSHOT there), fail (one line on stderr, exit 1), bad (write a file
//                           that isn't JSON), hostile (a line of markup on stderr, exit 1) or hang (never end)
//   STAND_IN_SNAPSHOT       the snapshot normal copies, fixtures/demo-snapshot.json by default
//   STAND_IN_EXPORT_RECORD  a file to add how it was started to, a JSON line each time
//   STAND_IN_EXPORT_PIDS    a file to write its process id to, as a JSON list, for hang
import { appendFileSync, copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Nothing here outlives this, so a failing test leaves nothing behind for good.
const MAX_LIFE_MS = 120_000;
const env = process.env;
const output = join(process.cwd(), "reports/jobsleuth-snapshot.json");

if (env.STAND_IN_EXPORT_RECORD) {
  appendFileSync(env.STAND_IN_EXPORT_RECORD, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), env }) + "\n");
}

switch (env.STAND_IN_EXPORT || "normal") {
  case "normal":
    mkdirSync(join(output, ".."), { recursive: true });
    copyFileSync(env.STAND_IN_SNAPSHOT || join(import.meta.dir, "demo-snapshot.json"), output);
    console.log(`Wrote ${output}`);
    break;
  case "fail":
    console.error("The stand-in exporter failed on purpose.");
    process.exit(1);
  case "bad":
    mkdirSync(join(output, ".."), { recursive: true });
    writeFileSync(output, "not json");
    break;
  case "hostile":
    console.error("<img src=x onerror=alert(1)> <script>alert(1)</script>");
    process.exit(1);
  case "hang":
    if (env.STAND_IN_EXPORT_PIDS) writeFileSync(env.STAND_IN_EXPORT_PIDS, JSON.stringify([process.pid]));
    await Bun.sleep(MAX_LIFE_MS);
    break;
}
