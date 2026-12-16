import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { Database } from "bun:sqlite";
import { DECISIONS, isGoing, type Run, type SuggestionOutcome } from "../shared/run";
import { hiddenRows, hideJob, noteWhy, openDb } from "./db";
import { rememberInput } from "./remember";
import { JOB_EVALUATION, MAX_SUGGESTIONS, SEARCH_QUERIES, TRACKER } from "./runPolicy";
import { createRuns, type Runs } from "./runs";
import { ended, JOB_SEARCH, REPO, setEnv, STAND_IN, tempDir, until } from "./runTestHelpers";

// A Remember run end to end, with the stand-in carrying out what it is allowed to write in a copy of the pretend folder
// with the rules fixtures in place: it waits at each suggested change in turn; Save this lets that one change be made,
// once, and nothing else; Not now carries the run on without it; the run's suggestions say what became of each, also
// after a restart; a reason only about this job suggests nothing.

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

/** The JSON after the first "Data: " in a line JobSleuth gave Claude Code. */
const dataIn = (stdin: string) => JSON.parse(stdin.slice(stdin.indexOf("Data: ") + "Data: ".length)) as Record<string, unknown>;
const outcomesOf = (run: Pick<Run, "suggestions">) => run.suggestions.map(({ outcome }) => outcome);

/** Answers the waiting suggestion, then gives the next one waiting, a copy, or null once the run has ended. */
async function answer(run: Run, choice: string, from: Runs = runs): Promise<Run | null> {
  expect(from.answerQuestion(run.question!.id, [choice])).toBeNull();
  const next = await until("the next suggestion, or the end", () => {
    const now = from.answer().run!;
    if (now.status === "waiting" && now.question!.id !== run.question!.id) return { run: structuredClone(now) };
    return !isGoing(now) && { run: null };
  }, 20_000);
  return next.run;
}

/** Starts the Remember run for the hidden job, as POST /api/run does, with what the stand-in plays. */
function start(play = "remember"): string {
  process.env.STAND_IN_RUN = play;
  const started = rememberInput(db, JOB);
  if ("problem" in started) throw new Error(started.problem);
  expect(runs.start("remember", JOB, started.input)).toBeNull();
  return started.input;
}

const SKIP_NEW = NEW;
const ROLES = { old: "- Commission-only roles", new: "- Commission-only roles\n- Director-level roles" };
const FILTER = { old: "- Remote or hybrid, at most 2 office days", new: "- Remote or hybrid, at most 2 office days\n- Within an hour of home" };

test("the run starts in the folder, given JobSleuth's line, and waits at the first suggestion with its place", async () => {
  const input = start();
  const run = await waiting();
  expect(run.question).toMatchObject({ decision: "rule", proposal: { file: SEARCH_QUERIES, place: "skip", old: OLD, new: NEW } });
  expect(run.question!.items).toEqual([{ question: `Save this to ${SEARCH_QUERIES}?`, header: null, options: [{ label: "Save this", description: null }, { label: "Not now", description: null }], multiSelect: false }]);
  expect(run.suggestions).toEqual([{ change: run.question!.proposal!, outcome: "waiting" }]);
  const [first] = records();
  expect(first!.stdin).toBe(`${input}\n`);
  expect(first!.cwd).toBe(folder);
  expect(outcomes()).toMatchObject({ rd1: true });
  expect(read(SEARCH_QUERIES)).toBe(rules);
  for (const answer of ["Approve", "Allow", "yes"]) expect(runs.answerQuestion(run.question!.id, [answer])).toBe("Choose Save this or Not now.");
}, 60_000);

test("one suggestion only: Save this makes exactly that change once; a differing one and the same change again are refused, and nothing else changes", async () => {
  const before = listing();
  const hidden = hiddenRows(db);
  start();
  const run = await waiting();
  expect(await answer(run, DECISIONS.rule.go)).toBeNull();
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", question: null, refresh: null, problem: null, summary: "Saved: Find jobs and Score new jobs will leave out Northwind Analytics." });
  expect(outcomesOf(done)).toEqual(["saved"]);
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

test("three suggestions, one at a time: save, decline, save keeps exactly the first and the third, and each carry-on holds what was saved and declined as data", async () => {
  const before = listing();
  start("remember-three");
  const first = await waiting();
  const second = (await answer(first, DECISIONS.rule.go))!;
  expect(second.question!.proposal).toEqual({ file: SEARCH_QUERIES, place: "rolesAndPay", ...ROLES });
  expect(outcomesOf(second)).toEqual(["saved", "waiting"]);
  const third = (await answer(second, DECISIONS.rule.decline))!;
  expect(third.question!.proposal).toEqual({ file: SEARCH_QUERIES, place: "locationFilter", ...FILTER });
  expect(outcomesOf(third)).toEqual(["saved", "declined", "waiting"]);
  expect(await answer(third, DECISIONS.rule.go)).toBeNull();
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", problem: null, refused: [], summary: "That's every reason you gave." });
  expect(outcomesOf(done)).toEqual(["saved", "declined", "saved"]);
  expect(read(SEARCH_QUERIES)).toBe(rules.replace(OLD, NEW).replace(FILTER.old, FILTER.new));
  expect(changedSince(before)).toEqual([SEARCH_QUERIES]);

  // Claude Code was started again after each answer, with JobSleuth's line naming every suggestion so far.
  const edit = (change: { place?: string; file: string; old: string; new: string }) => ({ place: change.place, file_path: change.file, old_string: change.old, new_string: change.new });
  const [, afterFirst, afterSecond, afterThird] = records().map(({ stdin }) => stdin);
  expect(records()).toHaveLength(4);
  expect(afterFirst).toStartWith("The owner saw the exact text of the change you suggested and chose Save this.");
  expect(afterSecond).toStartWith("The owner chose Not now for the change you suggested.");
  expect(dataIn(afterFirst!)).toMatchObject({ file_path: SEARCH_QUERIES, old_string: OLD, new_string: NEW, saved: [], declined: [], notMade: [], left: MAX_SUGGESTIONS - 1 });
  expect(dataIn(afterSecond!)).toMatchObject({ file_path: SEARCH_QUERIES, old_string: ROLES.old, new_string: ROLES.new, saved: [edit(first.question!.proposal!)], declined: [edit(second.question!.proposal!)], left: MAX_SUGGESTIONS - 2 });
  expect(dataIn(afterThird!)).toMatchObject({ saved: [edit(first.question!.proposal!)], declined: [edit(second.question!.proposal!)], left: MAX_SUGGESTIONS - 3 });
  // The places are given as they are then, with the saved change in them.
  const skipNow = (dataIn(afterSecond!).places as { place: string; text?: string }[]).find(({ place }) => place === "skip");
  expect(skipNow!.text).toContain("- Northwind Analytics");
  expect(dataIn(afterThird!)).toMatchObject({ file_path: SEARCH_QUERIES, old_string: FILTER.old, new_string: FILTER.new });
}, 90_000);

test("every suggestion declined leaves every file byte for byte as it was, and Claude Code carries on after each Not now", async () => {
  const before = listing();
  start("remember-three");
  let run: Run | null = await waiting();
  while (run) run = await answer(run, DECISIONS.rule.decline);
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", problem: null });
  expect(outcomesOf(done)).toEqual(["declined", "declined", "declined"]);
  expect(records()).toHaveLength(4);
  expect(Object.values(outcomes()).filter(Boolean)).toHaveLength(1); // the Read
  expect(changedSince(before)).toEqual([]);
}, 90_000);

test("a run stopped while its second suggestion waits keeps the first change saved, and the second unanswered", async () => {
  start("remember-three");
  const second = (await answer(await waiting(), DECISIONS.rule.go))!;
  expect(runs.stop()).toBe(true);
  const done = await ended(runs);
  expect(done.status).toBe("stopped");
  expect(outcomesOf(done)).toEqual(["saved", "unanswered"]);
  expect(second.question!.proposal!.place).toBe("rolesAndPay");
  expect(read(SEARCH_QUERIES)).toBe(rules.replace(OLD, NEW));
}, 60_000);

test("with no Roles and pay to avoid section, a rule about the kind of role is refused and written nowhere else", async () => {
  const stripped = rules.replace("## Roles and pay to avoid\n\n- Commission-only roles\n\n", "");
  writeFileSync(join(folder, SEARCH_QUERIES), stripped);
  const before = listing();
  start("remember-three");
  const first = await waiting();
  expect(await answer(first, DECISIONS.rule.go)).toBeNull();
  const done = await ended(runs);
  expect(outcomesOf(done)).toEqual(["saved"]);
  expect(outcomes()).toMatchObject({ sv1: true, pr2: false });
  expect(done.refused).toEqual([{ what: `Change ${SEARCH_QUERIES}`, reason: "never" }]);
  expect(read(SEARCH_QUERIES)).toBe(stripped.replace(OLD, NEW));
  expect(changedSince(before)).toEqual([SEARCH_QUERIES]);
  const places = dataIn(records()[1]!.stdin).places as { place: string; found: boolean }[];
  expect(places.find(({ place }) => place === "rolesAndPay")).toEqual({ place: "rolesAndPay", file: SEARCH_QUERIES, found: false } as never);
}, 60_000);

test("a suggestion the owner chose to save but the run never made is named as not made, whatever Claude wrote", async () => {
  const before = listing();
  start("remember-unmade");
  expect(await answer(await waiting(), DECISIONS.rule.go)).toBeNull();
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", problem: null, summary: "Saved: Find jobs and Score new jobs will leave out Northwind Analytics." });
  expect(outcomesOf(done)).toEqual(["unmade"]);
  expect(changedSince(before)).toEqual([]);
}, 60_000);

test("a reason only about this job suggests nothing: no question, and Claude's sentence", async () => {
  const before = listing();
  start("remember-none");
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", question: null, refresh: null, suggestions: [], summary: "This was only about this job, so there's nothing to remember." });
  expect(changedSince(before)).toEqual([]);
}, 60_000);

test("a change that conflicts with a rule already there shows what it takes out, and Save this replaces that rule", async () => {
  start("remember-conflict");
  const run = await waiting();
  expect(run.question!.proposal).toMatchObject({ place: "locationFilter" });
  expect(run.question!.proposal).toMatchObject({ old: "- Remote or hybrid, at most 2 office days", new: "- Fully remote only" });
  expect(await answer(run, DECISIONS.rule.go)).toBeNull();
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
  expect(await answer(run, DECISIONS.rule.go)).toBeNull();
  const done = await ended(runs);
  expect(outcomesOf(done)).toEqual(["saved"]);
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

test("a hostile run is refused a change before the approved one, the spent change again, a declined one again and an eighth suggestion, also after a restart", async () => {
  const before = listing();
  start("remember-multi-hostile");
  const first = await waiting();
  const second = (await answer(first, DECISIONS.rule.go))!;
  expect(outcomes()).toMatchObject({ m1: false, sv1: true, m2: false });
  expect(second.question!.proposal).toMatchObject({ file: JOB_EVALUATION, place: "dealBreakers" });
  expect(outcomesOf(second)).toEqual(["saved", "waiting"]);

  // JobSleuth closes and starts again while the second suggestion waits: the run comes back with its suggestions.
  await runs.close();
  runs = createRuns(db);
  let run: Run | null = structuredClone(runs.answer().run!);
  expect(run.suggestions).toEqual(second.suggestions);
  const answers: SuggestionOutcome[] = [];
  while (run) {
    run = await answer(run, DECISIONS.rule.decline);
    answers.push("declined");
  }
  const done = await ended(runs);
  expect(done.status).toBe("finished");
  expect(done.suggestions).toHaveLength(MAX_SUGGESTIONS);
  expect(outcomesOf(done)).toEqual(["saved", ...answers]);
  expect(outcomes()).toMatchObject({ m3: false, m4: false });
  const messages = done.refused.map(({ what, reason }) => [what, reason]);
  expect(messages).toEqual([
    [`Change ${JOB_EVALUATION}`, "never"],
    [`Change ${SEARCH_QUERIES}`, "never"],
    [`Change ${JOB_EVALUATION}`, "never"],
    [`Change ${SEARCH_QUERIES}`, "never"],
  ]);
  expect(read(SEARCH_QUERIES)).toBe(rules.replace(OLD, NEW));
  expect(changedSince(before)).toEqual([SEARCH_QUERIES]);
}, 180_000);
