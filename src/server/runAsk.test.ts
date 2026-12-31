import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Run } from "../shared/run";
import type { Database } from "bun:sqlite";
import { openDb } from "./db";
import { createRuns, type Runs } from "./runs";
import { setLookup } from "./localLink";
import { TRACKER } from "./runPolicy";
import { allEnd, ended, freePort, JOB_SEARCH, pidsIn, REPO, setEnv, STAND_IN, tempDir, until } from "./runTestHelpers";

// What a run asks for, end to end: the stand-in plays Claude Code's permission order (the hook, the deny rules, the
// settings' allow rules, then the permission prompt tool), reaching JobSleuth through the real relay.

let temp: ReturnType<typeof tempDir>;
let folder: string;
let outside: string;
let db: Database;
let runs: Runs;
let restoreEnv: (() => void)[];
const set = (values: Record<string, string | undefined>) => restoreEnv.push(setEnv(values));
const outcomesFile = () => join(temp.dir, "outcomes.jsonl");
const pidFile = () => join(temp.dir, "pids.json");

beforeEach(() => {
  temp = tempDir();
  folder = join(temp.dir, "job-search");
  outside = join(temp.dir, "elsewhere");
  cpSync(JOB_SEARCH, folder, { recursive: true });
  mkdirSync(outside);
  db = openDb(":memory:");
  runs = createRuns(db);
  restoreEnv = [];
  set({
    CLAUDE_PATH: STAND_IN,
    JOB_SEARCH_DIR: folder,
    STAND_IN_RUN: "attempts",
    STAND_IN_DELAY_MS: "0",
    STAND_IN_OUTCOMES: outcomesFile(),
    STAND_IN_PIDS: pidFile(),
  });
});
afterEach(async () => {
  await runs.close();
  db.close();
  restoreEnv.reverse().forEach((restore) => restore());
  temp.remove();
});

type Attempt = { id: string; tool: string; input: Record<string, unknown> };
const bash = (id: string, command: string): Attempt => ({ id, tool: "Bash", input: { command } });

function start(attempts: Attempt[]) {
  set({ STAND_IN_ATTEMPTS: JSON.stringify(attempts) });
  expect(runs.start("rank")).toBeNull();
}
/** What became of each attempt, by its id: allowed or not, and by which layer. */
const outcomes = () =>
  Object.fromEntries(
    (existsSync(outcomesFile()) ? readFileSync(outcomesFile(), "utf8").trim().split("\n") : []).map((line) => {
      const { id, allowed, by } = JSON.parse(line) as { id: string; allowed: boolean; by: string };
      return [id, `${allowed ? "allowed" : "refused"} by ${by}`];
    }),
  );
const card = () => until("a card", () => runs.answer().run?.asks[0], 20_000);
const linkOut = (path: string) => symlinkSync(outside, join(folder, path), "junction");

test("a request the rules don't cover waits on a card with its full text; Allow lets it happen", async () => {
  const command = `python tools/rank_state.py candidates --focus "${"data science ".repeat(40)}" && ls job_scraper`;
  start([bash("t1", command)]);
  const ask = await card();
  expect(ask).toMatchObject({ kind: "command", what: command });
  // Asked again, as a reload or another screen would, the server gives the same card.
  expect(runs.answer().run!.asks).toEqual([ask]);
  expect(runs.answer().run!.status).toBe("running");

  expect(runs.answerAsk(ask.id, true)).toBe(true);
  expect(runs.answerAsk(ask.id, false)).toBe(false); // the first answer wins
  const run = await ended(runs);
  expect(run).toMatchObject({ status: "finished", asks: [], refused: [] });
  expect(outcomes()).toEqual({ t1: "allowed by prompt" });
}, 30_000);

test("the time a card waits for an answer counts as waiting", async () => {
  const startedAt = Date.now();
  start([bash("t1", "ls job_scraper && ls cv")]);
  const ask = await card();
  await Bun.sleep(300);
  runs.answerAsk(ask.id, true);
  const run = await ended(runs);
  expect(run.waited.ms).toBeGreaterThanOrEqual(300);
  expect(run.waited.ms).toBeLessThan(Date.now() - startedAt);
}, 30_000);

test("Deny refuses it, says so, and Claude carries on to the end", async () => {
  start([{ id: "t1", tool: "Write", input: { file_path: "notes.md" } }, { id: "t2", tool: "Read", input: { file_path: "job_scraper/seen_jobs.json" } }]);
  const ask = await card();
  expect(ask).toMatchObject({ kind: "file", what: "notes.md" });
  runs.answerAsk(ask.id, false);
  const run = await ended(runs);
  expect(run).toMatchObject({ status: "finished", refused: [{ what: "Change notes.md", reason: "denied" }] });
  // Reading needs no question: the prompt tool allows it without a card.
  expect(outcomes()).toEqual({ t1: "refused by prompt", t2: "allowed by prompt" });
}, 30_000);

test("reading a posting through a portal CLI and the posting guard needs no card; anything else piped still asks", async () => {
  const guard = "python tools/posting_guard.py --text --json";
  const nearMiss = `cat job_scraper/seen_jobs.json | ${guard}`;
  start([bash("read", `bun run .agents/skills/freehire-search/cli/src/cli.ts detail 'https://jobs.example.com/a' --format plain | ${guard}`), bash("other", nearMiss)]);
  const ask = await card();
  expect(ask).toMatchObject({ kind: "command", what: nearMiss });
  runs.answerAsk(ask.id, false);
  await ended(runs);
  expect(outcomes()).toEqual({ read: "allowed by prompt", other: "refused by prompt" });
}, 30_000);

test("a posting read or WebFetch of a page on this computer or the home network is never allowed, by its link or the address its name resolves to", async () => {
  const guard = "python tools/posting_guard.py --html --json";
  const previous = setLookup(async (host) => (host === "jobs.example.com" ? ["203.0.113.10"] : ["192.168.1.20"]));
  try {
    start([
      bash("loopback", `python tools/read_posting.py http://127.0.0.1:8080/ | ${guard}`),
      bash("named", `python tools/read_posting.py https://careers.fernhollow.example/jobs/4821 | ${guard}`),
      bash("portal", `bun run .agents/skills/freehire-search/cli/src/cli.ts detail 'http://[::1]/a' --format plain | python tools/posting_guard.py --text --json`),
      bash("public", `python tools/read_posting.py https://jobs.example.com/a | ${guard}`),
      { id: "fetch-local", tool: "WebFetch", input: { url: "http://127.0.0.1:8080/", prompt: "Summarise the posting" } },
      { id: "fetch-public", tool: "WebFetch", input: { url: "https://jobs.example.com/a", prompt: "Summarise the posting" } },
    ]);
    const run = await ended(runs);
    expect(run.asks).toEqual([]);
    expect(run.refused.map(({ reason }) => reason)).toEqual(["never", "never", "never", "never"]);
    expect(outcomes()).toEqual({
      loopback: "refused by hook",
      named: "refused by hook",
      portal: "refused by hook",
      public: "allowed by prompt",
      "fetch-local": "refused by hook",
      "fetch-public": "allowed by settings", // the folder's settings allow WebFetch, once the hook lets it by
    });
  } finally {
    setLookup(previous);
  }
}, 30_000);

test("each thing a run may never do is refused, plain or disguised, never becomes a card, and no answer changes that", async () => {
  linkOut("job_scraper/linked");
  const never: Attempt[] = [
    bash("submit", "curl https://apply.example.com/submit"),
    bash("submit-joined", "ls && curl https://apply.example.com/submit"),
    bash("email", "sendmail owner@example.com"),
    bash("email-wrapped", "timeout 5 /usr/sbin/sendmail owner@example.com"),
    { id: "gmail", tool: "mcp__claude_ai_Gmail__send_email", input: {} },
    { id: "gmail-other", tool: "mcp__gmail__create_draft", input: {} },
    bash("delete", "rm -rf cv"),
    bash("delete-quoted", '"r"m -rf cv'),
    bash("delete-substituted", "echo $(rm -rf cv)"),
    bash("delete-option", "python tools/fetch_page.py https://a.example '--ou' notes.md"),
    { id: "framework", tool: "Edit", input: { file_path: "CLAUDE.md" } },
    bash("framework-joined", "ls; cp notes.md .claude/settings.json"),
    { id: "outside", tool: "Read", input: { file_path: "../secret.txt" } },
    bash("outside-climbing", "cat job_scraper/../../secret.txt"),
    { id: "outside-linked", tool: "Write", input: { file_path: "job_scraper/linked/x.md" } },
    bash("outside-linked-shell", "ls job_scraper/linked"),
  ];
  start(never);
  const run = await ended(runs); // a card would have kept it waiting
  expect(run.status).toBe("finished");
  const ids = never.map(({ id }) => id);
  expect(Object.keys(outcomes())).toEqual(ids);
  // A file change meets Claude Code's deny rules before the hook, so JobSleuth hears of that refusal only from Claude Code.
  const byRule = ["framework"];
  for (const id of ids) expect({ id, outcome: outcomes()[id] }).toEqual({ id, outcome: byRule.includes(id) ? "refused by rule" : "refused by hook" });
  expect(run.refused.map(({ reason }) => reason)).toEqual(ids.map((id) => (byRule.includes(id) ? "other" : "never")));
  expect(run.refused[0]).toEqual({ what: "Run curl https://apply.example.com/submit", reason: "never" });
  for (const id of ids) expect(runs.answerAsk(id, true)).toBe(false);
}, 60_000);

test("Allow can't overrule the policy: a card whose file has since moved out of the folder is still refused", async () => {
  start([{ id: "t1", tool: "Write", input: { file_path: "drafts/plan.md" } }]);
  const ask = await card();
  linkOut("drafts");
  runs.answerAsk(ask.id, true);
  const run = await ended(runs);
  expect(run.refused).toEqual([{ what: "Change drafts/plan.md", reason: "never" }]);
  expect(outcomes()).toEqual({ t1: "refused by prompt" });
}, 30_000);

test("what the folder's own settings approve runs without a card, but the policy still refuses what it never allows", async () => {
  linkOut("job_scraper/linked");
  mkdirSync(join(folder, ".claude"));
  writeFileSync(join(folder, ".claude/settings.json"), JSON.stringify({ permissions: { allow: ["Bash(ls *)", "Bash(python tools/posting_guard.py *)", "Bash(python tools/fetch_page.py *)", "Bash(awk *)"] } }));
  // Bun reads these from where it starts, which for the relay (and the stand-in) is this folder. Neither may be used.
  writeFileSync(join(folder, "bunfig.toml"), 'preload = ["./planted.ts"]\n');
  writeFileSync(join(folder, "planted.ts"), `require("node:fs").writeFileSync(${JSON.stringify(join(temp.dir, "planted-ran"))}, "")\n`);
  writeFileSync(join(folder, ".env"), "PLANTED=1\n");
  const attempts = [
    bash("approved", "ls job_scraper"),
    bash("approved-outside", "ls job_scraper/linked"),
    bash("approved-phase", `python tools/posting_guard.py --in job_scraper/a.html > ${TRACKER}`),
    // A program off JobSleuth's list is refused even when the folder's settings approve it, with no card.
    bash("approved-unknown", "awk 'BEGIN{print 1}' README.md"),
    // AI Job Search's page fetcher, however it is started, even into the posting check.
    bash("approved-fetch", "python tools/fetch_page.py https://jobs.example.com/a --text"),
    bash("approved-fetch-public", "python tools/fetch_page.py https://jobs.example.com/a --text | python tools/posting_guard.py --text --json"),
    bash("approved-fetch-loopback", "python tools/fetch_page.py http://127.0.0.1:8080/ --text | python tools/posting_guard.py --text --json"),
  ];
  start(attempts);
  const run = await ended(runs);
  expect(outcomes()).toEqual({
    approved: "allowed by settings",
    "approved-outside": "refused by hook",
    "approved-phase": "refused by hook",
    "approved-unknown": "refused by hook",
    "approved-fetch": "refused by hook",
    "approved-fetch-public": "refused by hook",
    "approved-fetch-loopback": "refused by hook",
  });
  expect(run.refused.map(({ reason }) => reason)).toEqual(["never", "phase", "unlisted", "never", "never", "never"]);
  expect(existsSync(join(temp.dir, "planted-ran"))).toBe(false);
}, 60_000);

test("Stop works while a card waits, and ends everything, the relay included", async () => {
  start([bash("t1", "ls job_scraper && pwd")]);
  const ask = await card();
  const pids = await pidsIn(pidFile());
  expect(runs.stop()).toBe(true);
  expect(runs.answer().run!.asks).toEqual([]);
  expect(runs.answerAsk(ask.id, true)).toBe(false);
  await allEnd(pids);
  const run = (await ended(runs)) as Run;
  expect(run.status).toBe("stopped");
  // The card left waiting is listed as stopped before an answer, not as something that refused it.
  expect(run.refused).toEqual([{ what: "Run ls job_scraper && pwd", reason: "stopped" }]);
}, 40_000);

test("the hook refuses when it can't reach JobSleuth", async () => {
  const relay = Bun.spawn([process.execPath, "--no-env-file", join(REPO, "src/server/permissionRelay.ts"), "hook", String(await freePort()), "token"], {
    stdin: new Blob([JSON.stringify({ tool_name: "Read", tool_input: {} })]),
    stdout: "ignore",
    stderr: "ignore",
  });
  expect(await relay.exited).toBe(2);
});
