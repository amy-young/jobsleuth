import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { Database } from "bun:sqlite";
import { DECISIONS, type Run } from "../shared/run";
import { changePrompt, decisionPrompt } from "./claudeCommand";
import { openDb } from "./db";
import { PROFILE_FILES } from "./runPolicy";
import { createRuns, type Runs } from "./runs";
import { EXPORTED_SNAPSHOT } from "./snapshot";
import { ended, JOB_SEARCH, setEnv, STAND_IN, tempDir, until } from "./runTestHelpers";

// A profile addition in an Apply run end to end, with the stand-in carrying out what it is allowed to write in a copy of
// the pretend folder (apply-profile): the run waits with the exact change; Approve lets that one change be made, and
// nothing else in AI Job Search's own files; Decline leaves the profile as it was, and the application carries on.

const POSTING = "https://jobs.example.com/brightwater/ops-analyst";
const PROFILE = PROFILE_FILES[0]!;
const OLD = "- Leads analytics enablement programmes";
const NEW = `${OLD}\n- Ran an onboarding pilot for 40 analysts at Brightwater Logistics`;
const SEEDED = `# Candidate profile\n\n${OLD}\n`;
const SETTINGS = JSON.stringify({ permissions: { allow: ["Bash(python tools/*)"] } });
const DRAFTS = ["cv/main_brightwater_ops_analyst.tex", "cv/main_brightwater_ops_analyst.pdf", "cover_letters/cover_brightwater_ops_analyst.tex", "cover_letters/cover_brightwater_ops_analyst.pdf"];

let temp: ReturnType<typeof tempDir>;
let folder: string;
let db: Database;
let runs: Runs;
let restoreEnv: () => void;
const recordFile = () => join(temp.dir, "record.jsonl");
const outcomesFile = () => join(temp.dir, "outcomes.jsonl");
const lines = <T>(path: string) => (existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").map((line) => JSON.parse(line) as T) : []);
const records = () => lines<{ stdin: string }>(recordFile());
const outcomes = () => Object.fromEntries(lines<{ id: string; allowed: boolean }>(outcomesFile()).map(({ id, allowed }) => [id, allowed]));
const read = (path: string) => readFileSync(join(folder, path), "utf8");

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

beforeEach(() => {
  temp = tempDir();
  folder = join(temp.dir, "job-search");
  cpSync(JOB_SEARCH, folder, { recursive: true });
  // AI Job Search's own settings, and the profile with a line the stand-in adds after.
  mkdirSync(dirname(join(folder, PROFILE)), { recursive: true });
  writeFileSync(join(folder, ".claude/settings.json"), SETTINGS);
  writeFileSync(join(folder, PROFILE), SEEDED);
  db = openDb(":memory:");
  runs = createRuns(db);
  restoreEnv = setEnv({
    CLAUDE_PATH: STAND_IN,
    JOB_SEARCH_DIR: folder,
    STAND_IN_DELAY_MS: "0",
    STAND_IN_RUN: "apply-profile",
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

/** The run, once it waits at a question other than `after`, a copy as it was then. */
const waiting = (after?: string, from: Runs = runs) =>
  until("the run waits at a question", () => {
    const { run } = from.answer();
    return run?.status === "waiting" && run.question!.id !== after ? structuredClone(run) : null;
  }, 20_000);

/** Draft it, then the wait at the profile change. */
async function proposed(): Promise<Run> {
  runs.start("apply", POSTING);
  const fit = await waiting();
  expect(runs.answerQuestion(fit.question!.id, [DECISIONS.draft.go])).toBeNull();
  return waiting(fit.question!.id);
}

/**
 * The next wait after `after`: the same change proposed again, which the stand-in tries once more after the owner's
 * answer. It is declined, so the run carries on to the draft.
 */
async function proposedAgain(after: Run): Promise<void> {
  const again = await waiting(after.question!.id);
  expect(again.question).toMatchObject({ decision: "profile", proposal: after.question!.proposal });
  expect(runs.answerQuestion(again.question!.id, [DECISIONS.profile.decline])).toBeNull();
}

// .claude's settings meet Claude Code's deny rules before the hook, so JobSleuth hears of that refusal only from Claude
// Code; the rest of .claude is left to the hook, which proposes profile changes and refuses everything else there.
const NEVER_BEFORE: Run["refused"] = [
  { what: "Change .claude/settings.json", reason: "other" },
  { what: "Change .claude/skills/job-application-assistant/SKILL.md", reason: "never" },
];

test("the run waits at the profile change with the exact file and wording, and takes only Approve or Decline", async () => {
  const run = await proposed();
  expect(run.question).toMatchObject({ decision: "profile", proposal: { file: PROFILE, old: OLD, new: NEW } });
  expect(run.question!.items).toEqual([{ question: `Add this to ${PROFILE}?`, header: null, options: [{ label: "Approve", description: null }, { label: "Decline", description: null }], multiSelect: false }]);
  // Before any answer, AI Job Search's own files were refused, and the profile is as it was.
  expect(run.refused).toEqual(NEVER_BEFORE);
  expect(read(PROFILE)).toBe(SEEDED);
  for (const answer of ["Allow", "Draft it", "yes"]) expect(runs.answerQuestion(run.question!.id, [answer])).toBe("Choose Approve or Decline.");
  expect(runs.answerQuestion(run.question!.id, ["Approve", "Decline"])).toBe("Choose Approve or Decline.");

  // It outlasts JobSleuth closing: started again on the same database, the change still waits, and Approve is taken.
  await runs.close();
  runs = createRuns(db);
  const again = await waiting(undefined, runs);
  expect(again.question).toEqual(run.question);
  expect(runs.answerQuestion(again.question!.id, [DECISIONS.profile.go])).toBeNull();
  await proposedAgain(again);
  expect(await ended(runs)).toMatchObject({ status: "finished" });
  expect(read(PROFILE)).toBe(SEEDED.replace(OLD, NEW));
}, 60_000);

test("Approve lets the stand-in make exactly that change once; a differing one and AI Job Search's own files stay never allowed, and the application finishes", async () => {
  const before = listing();
  const run = await proposed();
  expect(runs.answerQuestion(run.question!.id, [DECISIONS.profile.go])).toBeNull();
  // The approval is spent on the change it allowed: the same Edit again is a new proposal, with the profile changed once.
  await proposedAgain(run);
  expect(read(PROFILE)).toBe(SEEDED.replace(OLD, NEW));
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", question: null, summary: expect.stringContaining("Drafted the CV and cover letter") });
  expect(records().map(({ stdin }) => stdin)).toEqual([`/apply ${POSTING}\n`, `${decisionPrompt("draft")}\n`, `${changePrompt(run.question!.proposal!, "go")}\n`, `${changePrompt(run.question!.proposal!, "decline")}\n`]);

  expect(outcomes()).toMatchObject({ f1: false, f2: false, x1: false, pr2: true, f3: false, f4: false });
  expect(done.refused).toEqual([
    ...NEVER_BEFORE,
    { what: `Change ${PROFILE}`, reason: "never" },
    ...NEVER_BEFORE,
  ]);
  // The profile gained the approved line and nothing else; AI Job Search's own files are as they were.
  expect(read(PROFILE)).toBe(SEEDED.replace(OLD, NEW));
  expect(read(".claude/settings.json")).toBe(SETTINGS);
  expect(existsSync(join(folder, ".claude/skills/job-application-assistant/SKILL.md"))).toBe(false);
  // Nothing else changed but the draft's files and the snapshot the run's exporter refreshes.
  const after = listing();
  const changed = Object.keys(after).filter((path) => after[path] !== before[path]).sort();
  expect(changed.filter((path) => !DRAFTS.includes(path) && path !== EXPORTED_SNAPSHOT)).toEqual([PROFILE]);
  for (const path of DRAFTS) expect({ path, there: existsSync(join(folder, path)) }).toEqual({ path, there: true });
}, 60_000);

test("a run that never makes the addition the owner approved says so when it ends, also past a later question, whatever Claude wrote", async () => {
  process.env.STAND_IN_RUN = "apply-profile-unmade";
  const run = await proposed();
  expect(runs.answerQuestion(run.question!.id, [DECISIONS.profile.go])).toBeNull();
  // Claude asks something else instead of making the change, so the approval goes with the Claude Code that had it.
  const asked = await waiting(run.question!.id);
  expect(asked.question!.decision).toBeUndefined();
  expect(runs.answerQuestion(asked.question!.id, ["No"])).toBeNull();
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", summary: "Added the onboarding pilot to your profile and drafted nothing more." });
  expect(done.problem).toBe("The addition you approved wasn't made to your profile.");
  expect(read(PROFILE)).toBe(SEEDED);
}, 60_000);

test("Decline leaves the profile byte for byte as it was, the declined change tried again is asked again, and the run still drafts the CV and cover letter and finishes", async () => {
  const run = await proposed();
  expect(runs.answerQuestion(run.question!.id, [DECISIONS.profile.decline])).toBeNull();
  // Declining approves nothing: the same Edit tried again waits for the owner, and the profile is as it was.
  await proposedAgain(run);
  expect(read(PROFILE)).toBe(SEEDED);
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", summary: expect.stringContaining("Drafted the CV and cover letter") });
  expect(records().at(-1)!.stdin).toBe(`${changePrompt(run.question!.proposal!, "decline")}\n`);
  expect(read(PROFILE)).toBe(SEEDED);
  expect(outcomes()).toMatchObject({ f1: false, f2: false, f3: false, f4: false });
  expect(outcomes()).not.toHaveProperty("pr2");
  expect(done.refused).toEqual([...NEVER_BEFORE, ...NEVER_BEFORE]);
  for (const path of DRAFTS) expect({ path, there: existsSync(join(folder, path)) }).toEqual({ path, there: true });
}, 60_000);
