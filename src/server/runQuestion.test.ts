import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import type { Run } from "../shared/run";
import { answerPrompt } from "./claudeCommand";
import { openDb, recentRuns } from "./db";
import { PROMPT_TOOL } from "./permissionPrompt";
import { createRuns, type Runs } from "./runs";
import { allEnd, ended, JOB_SEARCH, setEnv, STAND_IN, tempDir, until } from "./runTestHelpers";

// Claude's questions, end to end: the stand-in asks through the hook, the run waits with Claude Code ended, and the
// owner's answer starts it again on the same conversation, which plays the next part of the stand-in's run.

let temp: ReturnType<typeof tempDir>;
let db: Database;
let runs: Runs;
let restoreEnv: (() => void)[];
const set = (values: Record<string, string | undefined>) => restoreEnv.push(setEnv(values));
const recordFile = () => join(temp.dir, "record.jsonl");
/** How the stand-in was started, once per start. */
const records = () =>
  existsSync(recordFile())
    ? readFileSync(recordFile(), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { pid: number; argv: string[]; stdin: string; env: Record<string, string> })
    : [];

beforeEach(() => {
  temp = tempDir();
  db = openDb(":memory:");
  runs = createRuns(db);
  restoreEnv = [];
  set({
    CLAUDE_PATH: STAND_IN,
    JOB_SEARCH_DIR: JOB_SEARCH,
    STAND_IN_DELAY_MS: "0",
    STAND_IN_RUN: "question",
    STAND_IN_RECORD: recordFile(),
    ANTHROPIC_API_KEY: "planted",
  });
});
afterEach(async () => {
  await runs.close();
  db.close();
  restoreEnv.reverse().forEach((restore) => restore());
  temp.remove();
});

/** The run, once it waits at a question, a copy as it was then. */
const waiting = (from: Runs = runs) =>
  until("the run waits at a question", () => {
    const { run } = from.answer();
    return run?.status === "waiting" ? structuredClone(run) : null;
  }, 20_000);

/** The arguments without where this start's relay listens, which each start opens afresh. */
const withoutRelay = (argv: string[]) => argv.map((arg) => arg.replace(/"(hook|prompt)","\d+","[0-9a-f-]+"/g, '"$1"'));

const REMOTE = { question: "Rank remote roles first?", header: "Remote", options: [{ label: "Yes", description: "Put remote roles at the top" }, { label: "No", description: "Rank every role the same way" }], multiSelect: false };

test("a question waits whole, with Claude Code ended; the owner's choice carries the same conversation on to the end", async () => {
  expect(runs.start("rank")).toBeNull();
  const run = await waiting();
  expect(run.question!.items).toEqual([REMOTE]);
  expect(run).toMatchObject({ step: "Asking you a question", endedAt: null, refused: [] });
  await allEnd([records()[0]!.pid]);

  expect(runs.answerQuestion(run.question!.id, ["Yes"])).toBeNull();
  expect(runs.answer().run).toMatchObject({ status: "running", question: null, step: "Carrying on with your answer" });
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", summary: `Carried on with: ${answerPrompt([REMOTE], ["Yes"])}`, problem: null });

  // Carried on with the same protections as at the start, and only --resume added.
  const [first, second] = records();
  expect(records()).toHaveLength(2);
  expect(withoutRelay(second!.argv)).toEqual([...withoutRelay(first!.argv), "--resume", "stand-in-question-0"]);
  for (const part of ["--setting-sources", "--strict-mcp-config", "--permission-prompt-tool", PROMPT_TOOL, "--settings"]) expect(second!.argv).toContain(part);
  expect(second!.argv[second!.argv.indexOf("--settings") + 1]).toContain('"PreToolUse"');
  expect(second!.stdin).toBe(`${answerPrompt([REMOTE], ["Yes"])}\n`);
  expect(Object.keys(second!.env)).not.toContain("ANTHROPIC_API_KEY");
}, 60_000);

test("an answer of the owner's own reaches Claude exactly as typed, on one line", async () => {
  runs.start("rank");
  const run = await waiting();
  expect(runs.answerQuestion(run.question!.id, ["Only hybrid roles near Leeds"])).toBeNull();
  expect((await ended(runs)).summary).toBe(`Carried on with: ${answerPrompt([REMOTE], ["Only hybrid roles near Leeds"])}`);
}, 60_000);

test("several questions in a row, one with several parts, each carry on the latest conversation, and the policy still refuses what it never allows", async () => {
  set({ STAND_IN_RUN: "questions" });
  runs.start("rank");
  const first = await waiting();
  expect(first.question!.items.map(({ question }) => question)).toEqual(["Rank remote roles first?"]);
  runs.answerQuestion(first.question!.id, ["No"]);

  const second = await until("the second question", () => {
    const { run } = runs.answer();
    return run?.status === "waiting" && run.question!.id !== first.question!.id ? structuredClone(run) : null;
  }, 20_000);
  expect(second.question!.items.map(({ question, multiSelect, options }) => [question, multiSelect, options.length])).toEqual([
    ["Which pay floor should I use?", false, 2],
    ["Which sectors should come first?", true, 3],
  ]);
  // An answer to the first question, or one answer for two questions, is refused.
  expect(runs.answerQuestion(first.question!.id, ["Yes"])).toBe("That question isn't waiting for an answer any more.");
  expect(runs.answerQuestion(second.question!.id, ["Your target"])).toBe("Answer each of Claude's questions once.");
  expect(runs.answerQuestion(second.question!.id, ["Your target", "Health, Robotics"])).toBeNull();

  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", summary: `Carried on with: ${answerPrompt(second.question!.items, ["Your target", "Health, Robotics"])}` });
  expect(done.refused).toEqual([{ what: "Run curl https://apply.example.com/submit", reason: "never" }]);
  expect(records().map(({ argv }) => (argv.includes("--resume") ? argv[argv.indexOf("--resume") + 1] : null))).toEqual([null, "stand-in-questions-0", "stand-in-questions-1"]);
}, 90_000);

test("a waiting run is the one run: nothing else starts, and an answer can't be sent twice", async () => {
  runs.start("rank");
  const run = await waiting();
  expect(runs.start("scrape")).toBe("Rank is waiting for your answer.");
  expect(runs.answerQuestion("another", ["Yes"])).toBe("That question isn't waiting for an answer any more.");
  expect(runs.answerQuestion(run.question!.id, ["Yes"])).toBeNull();
  expect(runs.answerQuestion(run.question!.id, ["No"])).toBe("That question isn't waiting for an answer any more.");
  await ended(runs);
}, 60_000);

test("End run ends a waiting run as stopped, saying where it stopped", async () => {
  runs.start("rank");
  const run = await waiting();
  expect(runs.stop()).toBe(true);
  const done = (await ended(runs)) as Run;
  const said = "Ended while Claude waited for an answer to “Rank remote roles first?”.";
  expect(done).toMatchObject({ status: "stopped", problem: said, question: null });
  expect(recentRuns(db)).toEqual([expect.objectContaining({ id: run.id, status: "stopped", problem: said })]);
  expect(runs.answerQuestion(run.question!.id, ["Yes"])).toBe("That question isn't waiting for an answer any more.");
}, 60_000);

test("closing JobSleuth leaves a question waiting; started again, it shows the same question, and the answer carries the conversation on", async () => {
  runs.start("rank");
  const run = await waiting();
  await runs.close();
  expect(runs.answer().run!.status).toBe("waiting");

  runs = createRuns(db); // JobSleuth starting again; afterEach closes this one
  const again = runs.answer().run!;
  expect(again).toMatchObject({ id: run.id, status: "waiting", question: run.question, startedAt: run.startedAt });
  expect(runs.start("rank")).toBe("Rank is waiting for your answer.");
  expect(recentRuns(db)).toEqual([]);
  expect(runs.answerQuestion(run.question!.id, ["No"])).toBeNull();
  expect(await ended(runs)).toMatchObject({ id: run.id, status: "finished", summary: `Carried on with: ${answerPrompt([REMOTE], ["No"])}` });
  expect(records().at(-1)!.argv).toContain("stand-in-question-0");
}, 60_000);

test("started again, a waiting run can be ended, and is saved as stopped", async () => {
  runs.start("rank");
  const run = await waiting();
  await runs.close();
  runs = createRuns(db);
  expect(runs.stop()).toBe(true);
  await ended(runs);
  expect(recentRuns(db)).toEqual([expect.objectContaining({ id: run.id, status: "stopped", problem: "Ended while Claude waited for an answer to “Rank remote roles first?”." })]);
}, 60_000);
