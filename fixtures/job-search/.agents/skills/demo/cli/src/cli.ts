// A stand-in for an AI Job Search portal CLI (`bun run .agents/skills/<portal>/cli/src/cli.ts detail <url> --format
// plain`), so no test reaches the network. It is the reader for jobs whose portal is `demo`. There is no SKILL.md beside
// it, so no coding agent loads it as a skill. What it answers depends on the posting link:
//   /closed/   the posting, with "Status: CLOSED / EXPIRED"      /open/    with "Status: ACTIVE"
//   /signin/   "Status: UNKNOWN (no job top card)"                /likely/  "Status: LIKELY CLOSED (no Apply button)"
//   /missing/  NOT_FOUND on stderr, exit 1                        /error/   DETAIL_FAILED on stderr, exit 1
//   /hang/     never ends (until MAX_LIFE_MS)
//   any link at slow.example.com: the CLI's error for a 429 Too Many Requests, exit 1
//   anything else: the posting, with no Status line, as freehire's reader gives it
// STAND_IN_READER_RECORD names a file to add a JSON line to as it starts and as it ends: {"event", "url", "at"}.
import { appendFileSync } from "node:fs";

const MAX_LIFE_MS = 120_000;
const [command, url = "", ...rest] = process.argv.slice(2);
const record = (event: string) => {
  if (process.env.STAND_IN_READER_RECORD) appendFileSync(process.env.STAND_IN_READER_RECORD, JSON.stringify({ event, url, at: performance.timeOrigin + performance.now() }) + "\n");
};
const fail = (error: string, code: string) => {
  console.error(JSON.stringify({ error, code }));
  record("end");
  process.exit(1);
};

record("start");
if (command !== "detail" || rest.join(" ") !== "--format plain") fail(`The stand-in reader takes only detail <url> --format plain.`, "BAD_ID");
const { hostname, pathname } = new URL(url);
if (hostname === "slow.example.com") fail("Request failed: 429 Too Many Requests", "DETAIL_FAILED");
if (pathname.includes("/missing/")) fail("Job not found (404)", "NOT_FOUND");
if (pathname.includes("/error/")) fail("Request failed: 500 Internal Server Error", "DETAIL_FAILED");
if (pathname.includes("/hang/")) await Bun.sleep(MAX_LIFE_MS);

const status = pathname.includes("/closed/")
  ? "CLOSED / EXPIRED"
  : pathname.includes("/open/")
    ? "ACTIVE"
    : pathname.includes("/signin/")
      ? "UNKNOWN (no job top card)"
      : pathname.includes("/likely/")
        ? "LIKELY CLOSED (no Apply button)"
        : null;
console.log(["Title: A fictional posting", "Company: Example Co", `URL: ${url}`, ...(status ? [`Status: ${status}`] : []), "", "A fictional description."].join("\n"));
record("end");
