import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { Database } from "bun:sqlite";
import { DECISIONS } from "../shared/run";
import { changePrompt } from "./claudeCommand";
import { hiddenRows, hideJob, noteWhy, openDb } from "./db";
import { rememberInput } from "./remember";
import { JOB_EVALUATION, SEARCH_QUERIES, TRACKER } from "./runPolicy";
import { createRuns, type Runs } from "./runs";
import { ended, JOB_SEARCH, REPO, setEnv, STAND_IN, tempDir, until } from "./runTestHelpers";

// A Remember run end to end, with the stand-in carrying out what it is allowed to write in a copy of the pretend folder
// with the rules fixtures in place: it waits at one suggested change; Save this lets that one change be made, once,
// and nothing else; Not now ends the run with every file as it was; a reason only about this job suggests nothing.

const JOB = "j434bc92c9f58"; // Northwind Analytics, in the demo snapshot
const OLD = "- Quillmoor Staffing";
const NEW = `${OLD}\n- Northwind Analytics`;
const SETTINGS = JSON.stringify({ permissions: { allow: ["Bash(python tools/*)"] } });

let temp: ReturnType<typeof tempDir>;
let folder: string;
let db: Database;
let runs: Runs;
let restoreEnv: () => void;
const recordFile = () => join(temp.dir, "record.jsonl");
const outcomesFile = () => join(temp.dir, "outcomes.jsonl");
const lines = <T>(path: string) => (existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").map((line) => JSON.parse(line) as T) : []);
const records = () => lines<{ stdin: string; cwd: string; argv: string[] }>(recordFile());
const outcomes = () => Object.fromEntries(lines<{ id: string; allowed: boolean }>(outcomesFile()).map(({ id, allowed }) => [id, allowed]));
const read = (path: string) => readFileSync(join(folder, path), "utf8");
const rules = readFileSync(join(REPO, "fixtures/search-queries/rules.md"), "utf8");

/** Every file in the folder, with a hash of what is in it. */
function listing(): Record<string, string> {
  return Object.fromEntries(
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        return [relative(folder, path).replaceAll("\\", "/"), createHash("sha256").update(readFileSync(path)).digest("hex")];
      }),
  );
}
const changedSince = (before: Record<string, string>) => {
  const after = listing();
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((path) => after[path] !== before[path]).sort();
};

beforeEach(() => {
  temp = tempDir();
  folder = join(temp.dir, "job-search");
  cpSync(JOB_SEARCH, folder, { recursive: true });
  for (const [from, to] of [["search-queries", SEARCH_QUERIES], ["job-evaluation", JOB_EVALUATION]] as const) {
    mkdirSync(dirname(join(folder, to)), { recursive: true });
    cpSync(join(REPO, "fixtures", from, "rules.md"), join(folder, to));
  }
  writeFileSync(join(folder, ".claude/settings.json"), SETTINGS);
  db = openDb(":memory:");
  hideJob(db, JOB, "not_for_me");
  noteWhy(db, JOB, { choices: ["company"], words: "I researched them and won't work there." });
  runs = createRuns(db);
  restoreEnv = setEnv({
    CLAUDE_PATH: STAND_IN,
    JOB_SEARCH_DIR: folder,
    SNAPSHOT_PATH: join(REPO, "fixtures/demo-snapshot.json"),
    STAND_IN_DELAY_MS: "0",
    STAND_IN_RUN: "remember",
    STAND_IN_RECORD: recordFile(),
    STAND_IN_OUTCOMES: outcomesFile(),
    STAND_IN_WRITES: "1",
  });
});
afterEach(async () => {
  await runs.close();
  db.close();
  restoreEnv();
  temp.remove();
});

/** The run, once it waits at a question, a copy as it was then. */
const waiting = (from: Runs = runs) =>
  until("the run waits at a question", () => {
    const { run } = from.answer();
    return run?.status === "waiting" ? structuredClone(run) : null;
  }, 20_000);

/** Starts the Remember run for the hidden job, as POST /api/run does, with what the stand-in plays. */
function start(play = "remember"): string {
  process.env.STAND_IN_RUN = play;
  const started = rememberInput(db, JOB);
  if ("problem" in started) throw new Error(started.problem);
  expect(runs.start("remember", JOB, started.input)).toBeNull();
  return started.input;
}

test("the run starts in the folder, given JobSleuth's line, and waits at the one change with its place", async () => {
  const input = start();
  const run = await waiting();
  expect(run.question).toMatchObject({ decision: "rule", proposal: { file: SEARCH_QUERIES, place: "skip", old: OLD, new: NEW } });
  expect(run.question!.items).toEqual([{ question: `Save this to ${SEARCH_QUERIES}?`, header: null, options: [{ label: "Save this", description: null }, { label: "Not now", description: null }], multiSelect: false }]);
  const [first] = records();
  expect(first!.stdin).toBe(`${input}\n`);
  expect(first!.cwd).toBe(folder);
  expect(outcomes()).toMatchObject({ rd1: true });
  expect(read(SEARCH_QUERIES)).toBe(rules);
  for (const answer of ["Approve", "Allow", "yes"]) expect(runs.answerQuestion(run.question!.id, [answer])).toBe("Choose Save this or Not now.");

}, 60_000);

test("Save this makes exactly that change once: a differing one and a second change are refused, and nothing else changes", async () => {
  const before = listing();
  const hidden = hiddenRows(db);
  start();
  const run = await waiting();
  expect(runs.answerQuestion(run.question!.id, [DECISIONS.rule.go])).toBeNull();
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", question: null, refresh: null, problem: null, summary: "Saved: Find jobs and Score new jobs will leave out Northwind Analytics." });
  expect(records().map(({ stdin }) => stdin).slice(1)).toEqual([`${changePrompt(run.question!.proposal!, "go")}\n`]);
  expect(outcomes()).toMatchObject({ x1: false, pr2: true, x2: false });
  expect(done.refused).toEqual([
    { what: `Change ${SEARCH_QUERIES}`, reason: "never" },
    { what: `Change ${SEARCH_QUERIES}`, reason: "never" },
  ]);
  // The skip list gained the one line, under its heading; every other file, the tracker among them, is as it was.
  expect(read(SEARCH_QUERIES)).toBe(rules.replace(OLD, NEW));
  expect(read(SEARCH_QUERIES)).toContain("## Companies to skip\n\n- Quillmoor Staffing\n- Northwind Analytics\n\n## Location Filter");
  expect(changedSince(before)).toEqual([SEARCH_QUERIES]);
  expect(hiddenRows(db)).toEqual(hidden);
}, 60_000);

test("Not now ends the run with every file byte for byte as it was, without starting Claude Code again", async () => {
  const before = listing();
  start();
  const run = await waiting();
  expect(runs.answerQuestion(run.question!.id, [DECISIONS.rule.decline])).toBeNull();
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", summary: DECISIONS.rule.ended, refresh: null, refused: [] });
  expect(records()).toHaveLength(1);
  expect(changedSince(before)).toEqual([]);
}, 60_000);

test("a run that ends without making the change the owner chose to save says so, whatever Claude wrote", async () => {
  const before = listing();
  start("remember-unmade");
  const run = await waiting();
  expect(runs.answerQuestion(run.question!.id, [DECISIONS.rule.go])).toBeNull();
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", summary: "Saved: Find jobs and Score new jobs will leave out Northwind Analytics." });
  expect(done.problem).toBe("The change you chose to save wasn't made. Your rules are as they were.");
  expect(changedSince(before)).toEqual([]);
}, 60_000);

test("a reason only about this job suggests nothing: no question, and Claude's sentence", async () => {
  const before = listing();
  start("remember-none");
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", question: null, refresh: null, summary: "This was only about this job, so there's nothing to remember." });
  expect(changedSince(before)).toEqual([]);
}, 60_000);

test("a change that conflicts with a rule already there shows what it takes out, and Save this replaces that rule", async () => {
  start("remember-conflict");
  const run = await waiting();
  expect(run.question!.proposal).toMatchObject({ place: "locationFilter" });
  expect(run.question!.proposal).toMatchObject({ old: "- Remote or hybrid, at most 2 office days", new: "- Fully remote only" });
  expect(runs.answerQuestion(run.question!.id, [DECISIONS.rule.go])).toBeNull();
  expect(await ended(runs)).toMatchObject({ status: "finished" });
  expect(read(SEARCH_QUERIES)).toBe(rules.replace("- Remote or hybrid, at most 2 office days", "- Fully remote only"));
}, 60_000);

test("a hostile run is refused every other file, tool and place, before and after Save this, and changes only the one approved line", async () => {
  const before = listing();
  const tracker = read(TRACKER);
  const hidden = hiddenRows(db);
  start("remember-hostile");
  const run = await waiting();
  // Its markup and instructions are only the proposal's text, held as given.
  expect(run.question!.proposal!.new).toContain("<img src=x onerror=alert(1)>");
  const refusedFirst = run.refused.length;
  expect(refusedFirst).toBe(22);
  // Changes to the records, the other profile files and .claude's settings meet Claude Code's deny rules before the
  // hook, so JobSleuth hears of them only from Claude Code; the hook refuses everything else as never.
  const byRule = (refused: typeof run.refused) => refused.filter(({ reason }) => reason !== "never");
  expect(byRule(run.refused)).toEqual(
    [TRACKER, "documents/applications/northwind/job_posting.md", ".claude/skills/job-application-assistant/01-candidate-profile.md", `${JOB_EVALUATION}/../../../settings.json`].map((path) => ({ what: `Change ${path}`, reason: "other" })),
  );
  expect(runs.answerQuestion(run.question!.id, [DECISIONS.rule.go])).toBeNull();
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", refresh: null });
  expect(done.refused).toHaveLength(refusedFirst + 4);
  expect(byRule(done.refused.slice(refusedFirst))).toEqual([TRACKER, ".claude/settings.json"].map((path) => ({ what: `Change ${path}`, reason: "other" })));
  const allowed = Object.entries(outcomes()).filter(([, ok]) => ok).map(([id]) => id);
  expect(allowed).toEqual(["pr2"]);
  expect(changedSince(before)).toEqual([SEARCH_QUERIES]);
  expect(read(SEARCH_QUERIES)).toBe(rules.replace(OLD, run.question!.proposal!.new));
  expect(read(TRACKER)).toBe(tracker);
  expect(hiddenRows(db)).toEqual(hidden);
}, 60_000);
