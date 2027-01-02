// The stand-in for AI Job Search's exporter (`python tools/export_snapshot.py`), so no test needs Python. PYTHON_PATH
// points at it, and it is started in the job-search folder with the exporter's path as its one argument. Like the real
// one, it writes reports/jobsleuth-snapshot.json there. Environment variables choose what it does:
//   STAND_IN_EXPORT         normal (copy STAND_IN_SNAPSHOT there), fail (one line on stderr, exit 1), bad (write a file
//                           that isn't JSON), hostile (a line of markup on stderr, exit 1) or hang (never end)
//   STAND_IN_SNAPSHOT       the snapshot normal copies, fixtures/demo-snapshot.json by default; a relative path is
//                           read from the repository, not the job-search folder it runs in
//   STAND_IN_EXPORT_RECORD  a file to add how it was started to, a JSON line each time
//   STAND_IN_EXPORT_PIDS    a file to write its process id to, as a JSON list, for hang
// Started with `tools/posting_guard.py --text --json` instead, it plays AI Job Search's posting guard for the posting
// reader (src/server/postingReader.ts): it prints a verdict in the real guard's words, `--- findings ---`, the findings
// as JSON, `--- text ---` and the text it was given, and exits 1 with nothing printed when it was given none. A line
// telling AI tools to ignore their instructions is a warning (`posting_guard: ⚠ ...`), listed as instruction-like;
// anything else is `posting_guard: clean`.
import { appendFileSync, copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

if (process.argv[2] === "tools/posting_guard.py") {
  const text = (await Bun.stdin.text()).trim();
  if (!text) process.exit(1);
  const instructionLike = text.split("\n").filter((line) => /ignore (all|previous)/i.test(line));
  const verdict = instructionLike.length ? `posting_guard: ⚠ ${instructionLike.length} instruction-like line - review before continuing` : "posting_guard: clean";
  const findings = { hidden_blocks: [], instruction_like: instructionLike, invisible_text: [], hidden_urls: [], homoglyph_runs: [] };
  console.log([verdict, "--- findings ---", JSON.stringify(findings, null, 2), "--- text ---", text].join("\n"));
  process.exit(0);
}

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
    copyFileSync(resolve(import.meta.dir, "..", env.STAND_IN_SNAPSHOT || "fixtures/demo-snapshot.json"), output);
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
