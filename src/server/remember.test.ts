import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Database } from "bun:sqlite";
import { hideJob, noteWhy, openDb } from "./db";
import { rememberInput, SAY_WHY_FIRST } from "./remember";
import { JOB_EVALUATION, SEARCH_QUERIES } from "./runPolicy";
import { JOB_SEARCH, REPO, setEnv, tempDir } from "./runTestHelpers";

// What a Remember run starts with: refused for a job not hidden as Not for me with a reason; otherwise one line with
// each rule place as it is now, a missing one listed as not found.

const JOB = "j434bc92c9f58"; // Northwind Analytics, in the demo snapshot
let temp: ReturnType<typeof tempDir>;
let folder: string;
let db: Database;
let restoreEnv: () => void;

beforeEach(() => {
  temp = tempDir();
  folder = join(temp.dir, "job-search");
  cpSync(JOB_SEARCH, folder, { recursive: true });
  for (const [from, to] of [["search-queries", SEARCH_QUERIES], ["job-evaluation", JOB_EVALUATION]] as const) {
    mkdirSync(dirname(join(folder, to)), { recursive: true });
    cpSync(join(REPO, "fixtures", from, "rules.md"), join(folder, to));
  }
  db = openDb(":memory:");
  restoreEnv = setEnv({ JOB_SEARCH_DIR: folder, SNAPSHOT_PATH: join(REPO, "fixtures/demo-snapshot.json") });
});
afterEach(() => {
  db.close();
  restoreEnv();
  temp.remove();
});

type Data = { job: Record<string, unknown>; reason: Record<string, unknown>; places: { place: string; file: string; found: boolean; offset?: number; limit?: number; text?: string }[] };
const dataOf = (answer: ReturnType<typeof rememberInput>): Data => {
  if (!("input" in answer)) throw new Error(answer.problem);
  return JSON.parse(answer.input.slice(answer.input.indexOf("Data: ") + 6)) as Data;
};

test("only a job hidden as Not for me, with what didn't work said, can be remembered", () => {
  expect(rememberInput(db, JOB)).toEqual({ problem: SAY_WHY_FIRST });
  hideJob(db, JOB, "marked_closed");
  expect(rememberInput(db, JOB)).toEqual({ problem: SAY_WHY_FIRST });
  hideJob(db, "j-gone", "not_for_me");
  noteWhy(db, "j-gone", { choices: ["pay_low"], words: null });
  expect(rememberInput(db, "j-gone")).toEqual({ problem: "That job isn't in the snapshot." });
});

test("the job, every choice the owner checked and their words, and each place with the lines to read, as one line of JobSleuth's words then data", () => {
  hideJob(db, JOB, "not_for_me");
  noteWhy(db, JOB, { choices: ["office_days", "pay_low", "role_kind"], words: "Five days in the office." });
  const answer = rememberInput(db, JOB);
  expect("input" in answer && answer.input).toStartWith("JobSleuth asks what to remember from a job the owner marked Not for me. Data: ");
  expect("input" in answer && answer.input.includes("\n")).toBe(false);
  const data = dataOf(answer);
  expect(data.job).toMatchObject({ company: "Northwind Analytics", title: "AI Enablement Lead" });
  expect(data.reason).toEqual({ choices: ["Too many office days", "Pay too low", "Wrong kind of role"], words: "Five days in the office." });
  expect(data.places).toEqual([
    { place: "skip", file: SEARCH_QUERIES, found: true, offset: 29, limit: 4, text: "## Companies to skip\n\n- Quillmoor Staffing\n\n" },
    { place: "rolesAndPay", file: SEARCH_QUERIES, found: true, offset: 37, limit: 4, text: "## Roles and pay to avoid\n\n- Commission-only roles\n\n" },
    { place: "locationFilter", file: SEARCH_QUERIES, found: true, offset: 33, limit: 4, text: "## Location Filter\n\n- Remote or hybrid, at most 2 office days\n\n" },
    { place: "locationRules", file: JOB_EVALUATION, found: true, offset: 9, limit: 4, text: "## Location rules\n\n- Remote or hybrid, within a day's travel of home\n\n" },
    { place: "dealBreakers", file: JOB_EVALUATION, found: true, offset: 13, limit: 4, text: "## Deal-breakers\n\n- Unpaid trial work\n\n" },
  ]);
});

test("a choice saved before check all that apply goes in its own words", () => {
  hideJob(db, JOB, "not_for_me");
  db.query(`UPDATE hidden_jobs SET why_choices = '["location"]' WHERE job_id = ?`).run(JOB);
  expect(dataOf(rememberInput(db, JOB)).reason).toEqual({ choices: ["Location or office days"], words: null });
});

test("a folder with no Companies to skip or Roles and pay to avoid section lists them as not found, and a rules file reached through a link isn't read", () => {
  hideJob(db, JOB, "not_for_me");
  noteWhy(db, JOB, { choices: ["company"], words: null });
  const queries = join(folder, SEARCH_QUERIES);
  writeFileSync(queries, readFileSync(queries, "utf8").replace("## Companies to skip", "## Companies we like").replace("## Roles and pay to avoid", "## Roles we like"));
  expect(dataOf(rememberInput(db, JOB)).places.map(({ place, found }) => [place, found])).toEqual([["skip", false], ["rolesAndPay", false], ["locationFilter", true], ["locationRules", true], ["dealBreakers", true]]);

  // The evaluation rules' folder, swapped for a link to a copy elsewhere.
  const away = join(temp.dir, "away");
  const skill = dirname(join(folder, JOB_EVALUATION));
  cpSync(skill, away, { recursive: true });
  rmSync(skill, { recursive: true });
  symlinkSync(away, skill, "junction");
  expect(dataOf(rememberInput(db, JOB)).places.filter(({ found }) => found).map(({ place }) => place)).toEqual(["locationFilter"]);
});
