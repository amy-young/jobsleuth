import { afterAll, afterEach, beforeAll, beforeEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { countDrafted, countFinished, hiddenRows, hideJob, interruptLeftovers, noteWhy, openDb, postingCheckRows, putBackJob, recentRuns, recordEvent, runDocument, savePostingCheck, saveRun, summarizeEvents, waitingRun } from "./db";
import { localDate } from "../shared/localDate";
import type { HideWhy } from "../shared/hidden";
import type { Run } from "../shared/run";
import { JOB_EVALUATION, PROFILE_FILES, SEARCH_QUERIES } from "./runPolicy";

// Days are local days. Run in a zone far from UTC so a summary that used UTC dates would give wrong answers.
const savedTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Pacific/Auckland";
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

let db: Database;
beforeEach(() => {
  db = openDb(":memory:");
});
afterEach(() => db.close());

// Noon on 15 June 2026, local time. Times below are local too: (day of June, hour, minute).
// Functions, not constants: local times must be built after beforeAll sets the zone.
const now = () => new Date(2026, 5, 15, 12);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 5, day, hour, minute);
const open = (...times: Date[]) => times.forEach((t) => recordEvent(db, "opened", t));

test("the zone is not UTC, so local and UTC dates differ", () => {
  expect(localDate(at(15, 1))).toBe("2026-06-15");
  expect(at(15, 1).toISOString().slice(0, 10)).toBe("2026-06-14");
});

test("no opens is zero days, zero opens and no last open", () => {
  expect(summarizeEvents(db, "opened", now())).toEqual({ count: 0, daysUsed: 0, last: null });
});

test("opens just after midnight and just before the next are one day", () => {
  open(at(10, 0, 1), at(10, 23, 59));
  expect(summarizeEvents(db, "opened", now())).toEqual({ count: 2, daysUsed: 1, last: at(10, 23, 59) });
});

test("opens either side of local midnight are two days", () => {
  open(at(10, 23, 59), at(11, 0, 1));
  expect(summarizeEvents(db, "opened", now()).daysUsed).toBe(2);
});

test("the window is today and the 13 local days before it", () => {
  open(at(1, 23, 59)); // 14 days before today: outside
  expect(summarizeEvents(db, "opened", now())).toEqual({ count: 0, daysUsed: 0, last: at(1, 23, 59) });
  open(at(2, 0, 0)); // local midnight 13 days before today: inside
  expect(summarizeEvents(db, "opened", now())).toEqual({ count: 1, daysUsed: 1, last: at(2, 0, 0) });
});

test("opens across several days count each day once", () => {
  open(at(3, 9), at(3, 18), at(8, 7), at(15, 8), at(15, 11));
  expect(summarizeEvents(db, "opened", now())).toEqual({ count: 5, daysUsed: 3, last: at(15, 11) });
});

/** A run as runs.ts keeps it; only what is saved matters here. */
const run = (id: string, change: Partial<Run> = {}): Run => ({
  id, type: "rank", focus: null, drafting: null, status: "finished", startedAt: at(15, 9).toISOString(), endedAt: at(15, 10).toISOString(), step: null, asks: [], refused: [], question: null, summary: null, problem: null, refresh: null, documents: null, suggestions: [], change: null, changes: null, waited: { ms: 0, since: null }, ...change,
});

test("a database from before run history keeps its opens and gains an empty runs table", () => {
  const dir = mkdtempSync(join(tmpdir(), "db-test-"));
  const path = join(dir, "app.db");
  const old = new Database(path);
  old.exec("CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, at TEXT NOT NULL);");
  old.query("INSERT INTO events (type, at) VALUES ('opened', ?)").run(at(10, 9).toISOString());
  old.close();
  const reopened = openDb(path);
  try {
    expect(summarizeEvents(reopened, "opened", now())).toEqual({ count: 1, daysUsed: 1, last: at(10, 9) });
    expect(recentRuns(reopened)).toEqual([]);
  } finally {
    reopened.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a runs table from before questions gains their columns and keeps its runs, which can then wait", () => {
  const dir = mkdtempSync(join(tmpdir(), "db-test-"));
  const path = join(dir, "app.db");
  const old = new Database(path);
  old.exec("CREATE TABLE runs (id TEXT PRIMARY KEY, type TEXT NOT NULL, focus TEXT, status TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT, summary TEXT, problem TEXT);");
  old.query("INSERT INTO runs VALUES ('old', 'rank', NULL, 'finished', ?, ?, 'Ranked.', NULL)").run(at(10, 9).toISOString(), at(10, 10).toISOString());
  old.close();
  const reopened = openDb(path);
  try {
    expect(recentRuns(reopened).map(({ id, summary, refused }) => [id, summary, refused])).toEqual([["old", "Ranked.", []]]);
    saveRun(reopened, run("r1", WAITING), "s-1");
    expect(waitingRun(reopened)?.session).toBe("s-1");
  } finally {
    reopened.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

const QUESTION = { id: "q1", items: [{ question: "Remote first?", header: null, options: [{ label: "Yes", description: null }], multiSelect: false }] };
const WAITING: Partial<Run> = { status: "waiting", endedAt: null, question: QUESTION, step: "Asking you a question", summary: null };

test("a run waiting at a question is read back with its question and conversation, stays out of the history, and is never interrupted", () => {
  saveRun(db, run("r1", WAITING), "s-1");
  interruptLeftovers(db);
  expect(recentRuns(db)).toEqual([]);
  expect(waitingRun(db)).toEqual({ run: run("r1", { ...WAITING, step: null }), session: "s-1", baseline: null });
  // Once it ends, the question and conversation go with it.
  saveRun(db, run("r1", { status: "stopped", problem: "Ended." }));
  expect(waitingRun(db)).toBeNull();
  expect(db.query("SELECT session, question FROM runs").get()).toEqual({ session: null, question: null });
});

test("an Apply run waiting at one of JobSleuth's decisions is read back with the decision and its Draft it approval", () => {
  const decided = { ...WAITING, type: "apply" as const, focus: "https://jobs.example.com/a", drafting: ["job_search_tracker.csv"], question: { ...QUESTION, decision: "posting" as const } };
  saveRun(db, run("r1", decided), "s-1");
  expect(waitingRun(db)).toEqual({ run: run("r1", { ...decided, step: null }), session: "s-1", baseline: null });
  saveRun(db, run("r1", { ...decided, drafting: null }), "s-1");
  expect(waitingRun(db)?.run.drafting).toBeNull();
  // An approval that can't be read is none, so nothing more may be written.
  db.query(`UPDATE runs SET drafting = '{"all":true}'`).run();
  expect(waitingRun(db)?.run.drafting).toBeNull();
  // A decision JobSleuth doesn't know can't be answered.
  db.query(`UPDATE runs SET question = '{"id":"q1","items":[{}],"decision":"submit"}'`).run();
  expect(waitingRun(db)).toBeNull();
});

test("an Apply run waiting at a profile change is read back with the exact change; one without a readable change to a profile file can't be answered", () => {
  const proposal = { file: PROFILE_FILES[0]!, old: "- Leads", new: "- Leads\n- Ran a pilot" };
  const decided = { ...WAITING, type: "apply" as const, focus: "https://jobs.example.com/a", question: { ...QUESTION, decision: "profile" as const, proposal } };
  saveRun(db, run("r1", decided), "s-1");
  expect(waitingRun(db)).toEqual({ run: run("r1", { ...decided, step: null }), session: "s-1", baseline: null });
  for (const wrong of [undefined, null, { ...proposal, file: ".claude/settings.json" }, { ...proposal, old: 1 }, { file: proposal.file, old: proposal.old }]) {
    saveRun(db, run("r1", { ...decided, question: { ...decided.question, proposal: wrong as never } }), "s-1");
    expect({ wrong, read: waitingRun(db) }).toEqual({ wrong, read: null });
  }
  // A change belongs only to a profile decision.
  saveRun(db, run("r2", { ...decided, question: { ...QUESTION, decision: "draft", proposal } }), "s-1");
  expect(waitingRun(db)).toBeNull();
});

test("a Remember run waiting at a rule change is read back with its place; one naming a place it isn't in, or another kind of decision, can't be answered", () => {
  const proposal = { file: SEARCH_QUERIES, place: "skip" as const, old: "- Quillmoor Staffing", new: "- Quillmoor Staffing\n- Northwind Analytics" };
  const decided = { ...WAITING, type: "remember" as const, focus: "job-1", question: { ...QUESTION, decision: "rule" as const, proposal } };
  saveRun(db, run("r1", decided), "s-1");
  expect(waitingRun(db)).toEqual({ run: run("r1", { ...decided, step: null }), session: "s-1", baseline: null });
  for (const wrong of [{ ...proposal, file: JOB_EVALUATION }, { ...proposal, file: PROFILE_FILES[0] }, { ...proposal, place: "anywhere" }, { ...proposal, place: undefined }]) {
    saveRun(db, run("r1", { ...decided, question: { ...decided.question, proposal: wrong as never } }), "s-1");
    expect({ wrong, read: waitingRun(db) }).toEqual({ wrong, read: null });
  }
  // A rule change waits only at a rule decision, and a profile change only at a profile one.
  saveRun(db, run("r2", { ...decided, question: { ...QUESTION, decision: "profile", proposal } }), "s-1");
  expect(waitingRun(db)).toBeNull();
  saveRun(db, run("r3", { ...decided, question: { ...QUESTION, decision: "rule", proposal: { file: PROFILE_FILES[0]!, old: "a", new: "ab" } } }), "s-1");
  expect(waitingRun(db)).toBeNull();
});

test("a waiting run whose question or conversation can't be read is interrupted, since it can never be answered", () => {
  saveRun(db, run("no-session", { ...WAITING, startedAt: at(15, 8).toISOString() }), null);
  saveRun(db, run("bad-session", { ...WAITING, startedAt: at(15, 7).toISOString() }), "--x");
  saveRun(db, run("bad-question", { ...WAITING, startedAt: at(15, 6).toISOString() }), "s-1");
  db.query("UPDATE runs SET question = 'not json' WHERE id = 'bad-question'").run();
  for (let i = 0; i < 3; i++) expect(waitingRun(db)).toBeNull();
  expect(recentRuns(db).map(({ id, status }) => [id, status])).toEqual([["no-session", "interrupted"], ["bad-session", "interrupted"], ["bad-question", "interrupted"]]);
});

test("a run saved again replaces what was saved of it, and keeps its type, focus and start", () => {
  saveRun(db, run("r1", { type: "scrape", focus: "product", status: "running", endedAt: null }));
  saveRun(db, run("r1", { type: "scrape", focus: "product", status: "failed", summary: "Some of it.", problem: "It broke." }));
  expect(recentRuns(db)).toEqual([
    { id: "r1", type: "scrape", focus: "product", status: "failed", startedAt: at(15, 9).toISOString(), endedAt: at(15, 10).toISOString(), summary: "Some of it.", problem: "It broke.", documents: null, refused: [], suggestions: [], change: null, changes: null, waited: 0, asked: false },
  ]);
});

test("the history is the latest 20 runs to have ended, newest first, without the one going on", () => {
  for (let i = 1; i <= 21; i++) saveRun(db, run(`r${i}`, { startedAt: at(14, 0, i).toISOString() }));
  for (const status of ["running", "stopping", "waiting"] as const) saveRun(db, run(status, { status, startedAt: at(15, 11).toISOString(), endedAt: null }));
  expect(recentRuns(db).map(({ id }) => id)).toEqual(Array.from({ length: 20 }, (_, i) => `r${21 - i}`));
});

test("runs left going are interrupted, and runs that ended stay as they ended", () => {
  saveRun(db, run("running", { status: "running", endedAt: null }));
  saveRun(db, run("stopping", { status: "stopping", endedAt: null }));
  saveRun(db, run("stopped", { status: "stopped" }));
  interruptLeftovers(db);
  expect(Object.fromEntries(recentRuns(db).map(({ id, status, endedAt }) => [id, [status, endedAt]]))).toEqual({
    running: ["interrupted", null],
    stopping: ["interrupted", null],
    stopped: ["stopped", at(15, 10).toISOString()],
  });
});

test("runs finished counts only finished runs, by when they ended, over the same local days as the opens", () => {
  expect(countFinished(db, now())).toBe(0);
  saveRun(db, run("old", { endedAt: at(1, 23, 59).toISOString() })); // 14 days before today: outside
  saveRun(db, run("first", { endedAt: at(2, 0, 0).toISOString() })); // local midnight 13 days before today: inside
  saveRun(db, run("today"));
  for (const status of ["stopped", "failed", "interrupted", "running"] as const) saveRun(db, run(status, { status }));
  expect(countFinished(db, now())).toBe(2);
});

const REFUSED: Run["refused"] = [
  { what: "Run curl https://apply.example.com/submit", reason: "never" },
  { what: "Run ls && pwd", reason: "denied" },
];

test("what a run was refused is saved with it, denied steps included; an older row, or one saved in another shape, has none", () => {
  saveRun(db, run("none"));
  saveRun(db, run("refused", { refused: REFUSED }));
  for (const [id, saved] of [["old", null], ["not-json", "["], ["object", "{}"], ["unknown", '[{"what":"Run x","reason":"blocked"}]'], ["no-what", '[{"reason":"never"}]']] as const) {
    saveRun(db, run(id));
    db.query("UPDATE runs SET refused = ? WHERE id = ?").run(saved, id);
  }
  const refused = Object.fromEntries(recentRuns(db).map(({ id, refused }) => [id, refused]));
  expect(refused).toEqual({ refused: REFUSED, none: [], old: [], "not-json": [], object: [], unknown: [], "no-what": [] });
});

test("a waiting run keeps what it was refused, so ending after a restart saves the whole list", () => {
  saveRun(db, run("r1", { ...WAITING, refused: REFUSED }), "s-1");
  expect(waitingRun(db)?.run.refused).toEqual(REFUSED);
});

const SKIP = { file: SEARCH_QUERIES, place: "skip" as const, old: "- Quillmoor Staffing", new: "- Quillmoor Staffing\n- Northwind Analytics" };
const SUGGESTIONS: Run["suggestions"] = [
  { change: SKIP, outcome: "saved" },
  { change: { ...SKIP, place: "rolesAndPay", old: "- Commission-only roles", new: "- Commission-only roles\n- Director-level roles" }, outcome: "waiting" },
];

test("a Remember run's suggestions are saved with it, waiting or ended; in the history, an older row's or one in another shape aren't known", () => {
  const remembering = { ...WAITING, type: "remember" as const, focus: "job-1", question: { ...QUESTION, decision: "rule" as const, proposal: SUGGESTIONS[1]!.change } };
  saveRun(db, run("waiting", { ...remembering, suggestions: SUGGESTIONS }), "s-1");
  expect(waitingRun(db)?.run.suggestions).toEqual(SUGGESTIONS);
  saveRun(db, run("ended", { type: "remember", suggestions: SUGGESTIONS }));
  for (const [id, saved] of [["not-json", "["], ["object", "{}"], ["outcome", JSON.stringify([{ change: SKIP, outcome: "kept" }])], ["profile", JSON.stringify([{ change: { file: PROFILE_FILES[0], old: "a", new: "ab" }, outcome: "saved" }])]] as const) {
    saveRun(db, run(id));
    db.query("UPDATE runs SET suggestions = ? WHERE id = ?").run(saved, id);
  }
  expect(Object.fromEntries(recentRuns(db).map(({ id, suggestions }) => [id, suggestions]))).toEqual({ ended: SUGGESTIONS, "not-json": null, object: null, outcome: null, profile: null });
});

/** A Remember run as JobSleuth saved it before suggestions were recorded: no value in the suggestions column. */
const savedBefore = (id: string, status: string, question: unknown, session: string | null) =>
  db
    .query("INSERT INTO runs (id, type, focus, status, started_at, ended_at, summary, problem, session, question, drafting, documents, refused) VALUES (?, 'remember', 'job-1', ?, ?, ?, ?, NULL, ?, ?, NULL, NULL, '[]')")
    .run(id, status, at(15, 9).toISOString(), status === "waiting" ? null : at(15, 10).toISOString(), status === "waiting" ? null : "Saved Northwind Analytics to Companies to skip.", session, question === null ? null : JSON.stringify(question));

test("a Remember run saved before suggestions were recorded: ended, its suggestions aren't known; waiting at a rule change, that change is its first suggestion", () => {
  savedBefore("ended", "finished", null, null);
  expect(recentRuns(db).map(({ id, summary, suggestions }) => [id, summary, suggestions])).toEqual([["ended", "Saved Northwind Analytics to Companies to skip.", null]]);
  const proposal = SUGGESTIONS[0]!.change;
  savedBefore("waiting", "waiting", { ...QUESTION, decision: "rule", proposal }, "s-1");
  expect(waitingRun(db)?.run.suggestions).toEqual([{ change: proposal, outcome: "waiting" }]);
});

test("a waiting Remember run whose suggestions can't be read is interrupted, so it can't carry on past its limit or suggest a change again", () => {
  saveRun(db, run("r1", { ...WAITING, suggestions: SUGGESTIONS }), "s-1");
  db.query("UPDATE runs SET suggestions = 'not json'").run();
  expect(waitingRun(db)).toBeNull();
  expect(recentRuns(db).map(({ id, status }) => [id, status])).toEqual([["r1", "interrupted"]]);
});

const BOTH = { cv: "cv/a.pdf", coverLetter: "cover_letters/a.pdf" };

test("a run's documents are saved with it and read back; an older row, or one saved in another shape, has none", () => {
  saveRun(db, run("drafted", { type: "apply", documents: BOTH }));
  saveRun(db, run("half", { type: "apply", documents: { cv: "cv/b.pdf", coverLetter: null } }));
  saveRun(db, run("old"));
  for (const [id, saved] of [["not-json", "{"], ["list", "[]"], ["extra", '{"cv":null,"coverLetter":null,"x":null}'], ["missing", '{"cv":"cv/a.pdf"}'], ["number", '{"cv":1,"coverLetter":null}']]) {
    saveRun(db, run(id!, { type: "apply" }));
    db.query("UPDATE runs SET documents = ? WHERE id = ?").run(saved!, id!);
  }
  const documents = Object.fromEntries(recentRuns(db).map(({ id, documents }) => [id, documents]));
  expect(documents).toEqual({ drafted: BOTH, half: { cv: "cv/b.pdf", coverLetter: null }, old: null, "not-json": null, list: null, extra: null, missing: null, number: null });
  expect(runDocument(db, "drafted", "coverLetter")).toBe("cover_letters/a.pdf");
  expect(runDocument(db, "half", "coverLetter")).toBeNull();
  expect(runDocument(db, "extra", "cv")).toBeNull();
  expect(runDocument(db, "nowhere", "cv")).toBeUndefined();
  saveRun(db, run("going", { type: "apply", status: "running", endedAt: null, documents: BOTH }));
  expect(runDocument(db, "going", "cv")).toBeUndefined();
});

test("applications drafted are the finished Apply runs with both documents, by when they ended over the last 14 local days", () => {
  expect(countDrafted(db, now())).toBe(0);
  saveRun(db, run("old", { type: "apply", documents: BOTH, endedAt: at(1, 23, 59).toISOString() })); // outside
  saveRun(db, run("first", { type: "apply", documents: BOTH, endedAt: at(2, 0, 0).toISOString() })); // inside
  saveRun(db, run("today", { type: "apply", documents: BOTH }));
  saveRun(db, run("half", { type: "apply", documents: { cv: "cv/b.pdf", coverLetter: null } }));
  saveRun(db, run("declined", { type: "apply" }));
  saveRun(db, run("stopped", { type: "apply", status: "stopped", documents: BOTH }));
  saveRun(db, run("rank", { documents: BOTH }));
  expect(countDrafted(db, now())).toBe(2);
});

test("a run that can't be saved, swept or read back is logged and nothing throws", () => {
  db.exec("DROP TABLE runs");
  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(() => saveRun(db, run("r1"))).not.toThrow();
    expect(() => interruptLeftovers(db)).not.toThrow();
    expect(waitingRun(db)).toBeNull();
    expect(logged).toHaveBeenCalledTimes(3);
  } finally {
    logged.mockRestore();
  }
});

test("a hidden job is listed with its reason and time, and put back once", () => {
  hideJob(db, "j1", "marked_closed", at(14, 9));
  hideJob(db, "j2", "marked_closed", at(14, 10));
  expect(hiddenRows(db)).toEqual([
    { jobId: "j2", reason: "marked_closed", hiddenAt: at(14, 10).toISOString() },
    { jobId: "j1", reason: "marked_closed", hiddenAt: at(14, 9).toISOString() },
  ]);
  expect(putBackJob(db, "j1")).toBe(true);
  expect(putBackJob(db, "j1")).toBe(false);
  expect(hiddenRows(db).map((row) => row.jobId)).toEqual(["j2"]);
});

test("hiding a job again keeps when it was first hidden", () => {
  hideJob(db, "j1", "marked_closed", at(14, 9));
  hideJob(db, "j1", "marked_closed", at(15, 9));
  expect(hiddenRows(db)).toEqual([{ jobId: "j1", reason: "marked_closed", hiddenAt: at(14, 9).toISOString() }]);
});

test("a hidden job saved with a reason this JobSleuth doesn't know is left out", () => {
  db.query("INSERT INTO hidden_jobs (job_id, reason, hidden_at) VALUES ('j1', 'later_reason', ?)").run(at(14, 9).toISOString());
  hideJob(db, "j2", "marked_closed", at(14, 10));
  expect(hiddenRows(db).map((row) => row.jobId)).toEqual(["j2"]);
});

test("what didn't work is saved on a job hidden as Not for me, and goes with it on Put back", () => {
  hideJob(db, "j1", "not_for_me", at(14, 9));
  hideJob(db, "j2", "marked_closed", at(14, 10));
  const why = { choices: ["office_days" as const, "seniority" as const], words: "Five days in the office." };
  expect(noteWhy(db, "j1", why)).toBe(true);
  expect(noteWhy(db, "j2", why)).toBe(false);
  expect(noteWhy(db, "jnobody", why)).toBe(false);
  expect(hiddenRows(db)).toEqual([
    { jobId: "j2", reason: "marked_closed", hiddenAt: at(14, 10).toISOString() },
    { jobId: "j1", reason: "not_for_me", hiddenAt: at(14, 9).toISOString(), why },
  ]);
  expect(putBackJob(db, "j1")).toBe(true);
  hideJob(db, "j1", "not_for_me", at(15, 9));
  expect(hiddenRows(db).find((row) => row.jobId === "j1")).toEqual({ jobId: "j1", reason: "not_for_me", hiddenAt: at(15, 9).toISOString() });
});

test("a saved choice this JobSleuth doesn't know reads as none, and so does a list it can't read", () => {
  hideJob(db, "j1", "not_for_me", at(14, 9));
  hideJob(db, "j2", "not_for_me", at(14, 10));
  hideJob(db, "j3", "not_for_me", at(14, 11));
  db.query(`UPDATE hidden_jobs SET why_choices = '["later_choice","pay_low"]', why_words = ? WHERE job_id = 'j1'`).run("Too far.");
  db.query(`UPDATE hidden_jobs SET why_choices = '["later_choice"]' WHERE job_id = 'j2'`).run();
  db.query(`UPDATE hidden_jobs SET why_choices = 'not json' WHERE job_id = 'j3'`).run();
  expect(hiddenRows(db)).toEqual([
    { jobId: "j3", reason: "not_for_me", hiddenAt: at(14, 11).toISOString() },
    { jobId: "j2", reason: "not_for_me", hiddenAt: at(14, 10).toISOString() },
    { jobId: "j1", reason: "not_for_me", hiddenAt: at(14, 9).toISOString(), why: { choices: ["pay_low"], words: "Too far." } },
  ]);
});

test("what didn't work saved as one choice, before check all that apply, reads as that one choice in its own words, across reopening", () => {
  const dir = mkdtempSync(join(tmpdir(), "hidden-why-one-db-"));
  const path = join(dir, "app.db");
  const old = new Database(path, { create: true });
  old.exec("CREATE TABLE hidden_jobs (job_id TEXT PRIMARY KEY, reason TEXT NOT NULL, hidden_at TEXT NOT NULL, why_choice TEXT, why_words TEXT);");
  const insert = old.query("INSERT INTO hidden_jobs (job_id, reason, hidden_at, why_choice, why_words) VALUES (?, 'not_for_me', ?, ?, ?)");
  const saved = [["company", null], ["location", "Five days in the office."], ["pay", null], ["role", null], ["other", null], [null, "Too far."], ["later_choice", null]] as const;
  saved.forEach(([choice, words], i) => insert.run(`j${i}`, at(14, 9 + i).toISOString(), choice, words));
  old.close();
  const expected: { jobId: string; why: HideWhy | undefined }[] = [
    { jobId: "j5", why: { choices: [], words: "Too far." } },
    { jobId: "j4", why: { choices: ["other"], words: null } },
    { jobId: "j3", why: { choices: ["role"], words: null } },
    { jobId: "j2", why: { choices: ["pay"], words: null } },
    { jobId: "j1", why: { choices: ["location"], words: "Five days in the office." } },
    { jobId: "j0", why: { choices: ["company"], words: null } },
  ];
  const first = openDb(path);
  const read = (from: Database) => hiddenRows(from).map(({ jobId, why }) => ({ jobId, why }));
  expect(read(first)).toEqual([{ jobId: "j6", why: undefined }, ...expected]);
  first.close();
  const again = openDb(path);
  expect(read(again)).toEqual([{ jobId: "j6", why: undefined }, ...expected]);
  again.close(); // close before deleting: Windows refuses to delete an open file
  rmSync(dir, { recursive: true, force: true });
});

test("hidden jobs made before what didn't work was kept gain its columns, keep their rows, and keep a why across reopening", () => {
  const dir = mkdtempSync(join(tmpdir(), "hidden-why-db-"));
  const path = join(dir, "app.db");
  const old = new Database(path, { create: true });
  old.exec("CREATE TABLE hidden_jobs (job_id TEXT PRIMARY KEY, reason TEXT NOT NULL, hidden_at TEXT NOT NULL);");
  old.query("INSERT INTO hidden_jobs (job_id, reason, hidden_at) VALUES ('j1', 'marked_closed', ?)").run(at(14, 9).toISOString());
  old.close();
  const first = openDb(path);
  hideJob(first, "j2", "not_for_me", at(14, 10));
  expect(noteWhy(first, "j2", { choices: ["company"], words: null })).toBe(true);
  first.close();
  const again = openDb(path);
  expect(hiddenRows(again)).toEqual([
    { jobId: "j2", reason: "not_for_me", hiddenAt: at(14, 10).toISOString(), why: { choices: ["company"], words: null } },
    { jobId: "j1", reason: "marked_closed", hiddenAt: at(14, 9).toISOString() },
  ]);
  again.close(); // close before deleting: Windows refuses to delete an open file
  rmSync(dir, { recursive: true, force: true });
});

test("hidden jobs survive reopening the file, and the table is added to a file made before it", () => {
  const dir = mkdtempSync(join(tmpdir(), "hidden-db-"));
  const path = join(dir, "app.db");
  const old = new Database(path, { create: true });
  old.exec("CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, at TEXT NOT NULL);");
  old.close();
  const first = openDb(path);
  hideJob(first, "j1", "marked_closed", at(14, 9));
  first.close();
  const again = openDb(path);
  expect(hiddenRows(again)).toEqual([{ jobId: "j1", reason: "marked_closed", hiddenAt: at(14, 9).toISOString() }]);
  again.close(); // close before deleting: Windows refuses to delete an open file
  rmSync(dir, { recursive: true, force: true });
});

test("a posting check is kept clean or flagged with what was found, a later one replaces it, and a row it can't read is left out", () => {
  expect(postingCheckRows(db)).toEqual([]);
  const at = new Date("2026-12-01T10:00:00.000Z");
  savePostingCheck(db, "j1", "https://jobs.example.com/1", { result: "clean" }, at);
  savePostingCheck(db, "j2", "https://jobs.example.com/2", { result: "flagged", found: ["<b>x</b>"] }, at);
  savePostingCheck(db, "j1", "https://jobs.example.com/1b", { result: "clean" }, at);
  db.query("INSERT INTO posting_checks (job_id, url, result, found, checked_at) VALUES ('j3', 'u', 'flagged', '[1]', 'x'), ('j4', 'u', 'odd', null, 'x'), ('j5', 'u', 'flagged', 'not json', 'x')").run();
  const checkedAt = at.toISOString();
  expect(postingCheckRows(db).sort((a, b) => a.jobId.localeCompare(b.jobId))).toEqual([
    { jobId: "j1", url: "https://jobs.example.com/1b", checkedAt, outcome: { result: "clean" } },
    { jobId: "j2", url: "https://jobs.example.com/2", checkedAt, outcome: { result: "flagged", found: ["<b>x</b>"] } },
  ]);
});

test("a database written by the version before counts: its waiting run opens and can be answered; its ended runs have no counts and no waiting time", () => {
  const dir = mkdtempSync(join(tmpdir(), "db-test-"));
  const path = join(dir, "app.db");
  const old = new Database(path);
  // The runs table exactly as the previous version left it.
  old.exec("CREATE TABLE runs (id TEXT PRIMARY KEY, type TEXT NOT NULL, focus TEXT, status TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT, summary TEXT, problem TEXT);");
  for (const column of ["session", "question", "drafting", "documents", "refused", "suggestions"]) old.exec(`ALTER TABLE runs ADD COLUMN ${column} TEXT;`);
  const add = old.query("INSERT INTO runs (id, type, status, started_at, ended_at, session, question, drafting, refused, suggestions) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  add.run("waiting", "rank", "waiting", at(15, 11).toISOString(), null, "s-1", JSON.stringify(QUESTION), null, "[]", "[]");
  add.run("plain", "rank", "finished", at(15, 9).toISOString(), at(15, 10).toISOString(), null, null, null, "[]", "[]");
  add.run("drafted", "apply", "finished", at(15, 8).toISOString(), at(15, 9).toISOString(), null, null, "[]", "[]", "[]");
  add.run("suggested", "remember", "finished", at(15, 7).toISOString(), at(15, 8).toISOString(), null, null, null, "[]", JSON.stringify([{ change: { file: SEARCH_QUERIES, place: "skip", old: "", new: "- A" }, outcome: "declined" }]));
  add.run("denied", "rank", "finished", at(15, 6).toISOString(), at(15, 7).toISOString(), null, null, null, JSON.stringify([{ what: "rm x", reason: "denied" }]), "[]");
  add.run("refused", "rank", "finished", at(15, 5).toISOString(), at(15, 6).toISOString(), null, null, null, JSON.stringify([{ what: "curl x", reason: "never" }]), "[]");
  old.close();
  const reopened = openDb(path);
  try {
    const waiting = waitingRun(reopened)!;
    expect(waiting).toMatchObject({ session: "s-1", baseline: null, run: { id: "waiting", question: QUESTION, changes: null, waited: { ms: null, since: null } } });
    expect(recentRuns(reopened).map(({ id, changes, waited, asked }) => [id, changes, waited, asked])).toEqual([
      ["plain", null, null, false],
      ["drafted", null, null, true],
      ["suggested", null, null, true],
      ["denied", null, null, true],
      ["refused", null, null, false],
    ]);
    // Answered and ended, its waiting time is still not known, and it says it asked.
    saveRun(reopened, { ...waiting.run, status: "finished", question: null, endedAt: at(15, 12).toISOString() });
    expect(recentRuns(reopened)[0]).toMatchObject({ id: "waiting", waited: null, asked: true });
  } finally {
    reopened.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("what a run changed and how long it waited are saved with it; the baseline is saved by its first save only", () => {
  const baseline = { jobs: { j1: { score: 80, rankDate: "2026-06-14" } }, waiting: 3, vetoed: 1 };
  const since = at(15, 9, 30).toISOString();
  saveRun(db, run("r1", { ...WAITING, waited: { ms: 1000, since } }), "s-1", baseline);
  expect(waitingRun(db)).toMatchObject({ baseline, run: { waited: { ms: 1000, since } } });
  // A later save, with no baseline, keeps the first.
  saveRun(db, run("r1", { ...WAITING, waited: { ms: 1000, since } }), "s-1");
  expect(waitingRun(db)?.baseline).toEqual(baseline);
  const changes = { kind: "scored" as const, jobs: ["j1", "j2"], ruledOut: 2, nothingWaiting: false };
  saveRun(db, run("r1", { changes, waited: { ms: 61_000, since: null } }));
  saveRun(db, run("r2", { type: "scrape", changes: { kind: "found", count: 28 }, startedAt: at(15, 8).toISOString() }));
  expect(recentRuns(db).map(({ changes, waited, asked }) => ({ changes, waited, asked }))).toEqual([
    { changes, waited: 61_000, asked: true },
    { changes: { kind: "found", count: 28 }, waited: 0, asked: false },
  ]);
});

test("changes or a waiting time saved in another shape aren't known, never 0; a waiting run's is none known, and it still opens", () => {
  saveRun(db, run("r1"));
  for (const wrong of ["not json", '{"kind":"scored","jobs":[1],"ruledOut":0,"nothingWaiting":false}', '{"kind":"found","count":-1}', '{"kind":"found"}', '{"kind":"other"}']) {
    db.query("UPDATE runs SET changes = ?").run(wrong);
    expect({ wrong, changes: recentRuns(db)[0]!.changes }).toEqual({ wrong, changes: null });
  }
  for (const wrong of ["not json", '{"ms":-5,"since":null}', '{"ms":"5","since":null}', '{"ms":5,"since":"later"}']) {
    db.query("UPDATE runs SET waiting = ?").run(wrong);
    expect({ wrong, read: recentRuns(db)[0]! }).toMatchObject({ wrong, read: { waited: null, asked: false } });
  }
  saveRun(db, run("w", WAITING), "s-1");
  db.query("UPDATE runs SET waiting = 'not json', baseline = 'not json' WHERE id = 'w'").run();
  expect(waitingRun(db)).toMatchObject({ baseline: null, run: { id: "w", waited: { ms: null, since: null } } });
});
