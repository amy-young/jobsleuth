import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { localDate } from "../shared/localDate";
import { DOCUMENT_KINDS, type DocumentKind } from "../shared/documents";
import { type CheckResult, isCheckResult } from "../shared/closedCheck";
import { HIDE_REASONS, type HideReason, type HideWhy, isHideReason, isWhyChoice, type WhyChoice } from "../shared/hidden";
import {
  CHANGE_OUTCOMES,
  type ChangeSet,
  DECISIONS,
  decisionFor,
  HISTORY_LENGTH,
  isDrafted,
  isProfileSection,
  isRulePlace,
  type PastRun,
  type ProfileChange,
  type Question,
  REFUSAL_REASONS,
  type Refusal,
  type RulePlace,
  type Run,
  type RunChanges,
  type RunDocuments,
  type Suggestion,
  SUGGESTION_OUTCOMES,
  UNENDED,
  type Waited,
} from "../shared/run";
import { sessionId } from "./claudeStream";
import type { StoredCheck } from "./postingChecks";
import { type Baseline, readBaseline } from "./runChanges";
import { PROFILE_FILES, PROFILE_SECTION_PLACES, RULE_PLACES } from "./runPolicy";

// Every event the app records, named once. The server writes them and `bun run stats` reads them,
// so both import this list instead of typing the strings. Add your product's events here.
export const EVENT_TYPES = ["opened"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/**
 * JobSleuth's own data folder (`DATA_DIR`, default `data/`): its database and the dated copies of job-search files it
 * changed (`backups/`). Read on every call. The one reader of `DATA_DIR`.
 */
export const dataDir = () => resolve(process.env.DATA_DIR ?? "data");

// One SQLite file holds the app's data. Tables are created here, and schema changes
// are additive: add a table or a column, never drop or rename one.
export function openDb(path: string): Database {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true });
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(`CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    at TEXT NOT NULL
  );`);
  // Every run, saved when it starts and again when it ends. Times are toISOString() strings, as in `events`.
  db.exec(`CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    focus TEXT,
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    summary TEXT,
    problem TEXT
  );`);
  // Added later, for a run waiting at Claude's question: the conversation to resume, and the question as JSON; once
  // the owner chose Draft it in an Apply run, the draft's files already there then, as JSON, which a waiting run
  // carries on with; the CV and cover letter a finished Apply run drafted (Run.documents), as JSON; what Claude
  // asked to do and was refused (Run.refused), as JSON; what became of each change a Remember run suggested
  // (Run.suggestions), as JSON; and, for issue-211, for a run whose type counts what it changed (RUN_TYPES' tally), the
  // snapshot before it as runChanges.ts's Baseline, written once as it starts, and what it changed (Run.changes), both
  // JSON; and the time every run waited for the owner (Run.waited), as JSON; and a My profile change run's change set
  // (Run.change), as JSON. All are NULL for runs saved before.
  const columns = new Set((db.query("PRAGMA table_info(runs)").all() as { name: string }[]).map((column) => column.name));
  const added = ["session", "question", "drafting", "documents", "refused", "suggestions", "baseline", "changes", "waiting", "change"];
  for (const [column, type] of added.map((name) => [name, "TEXT"])) {
    if (!columns.has(column!)) db.exec(`ALTER TABLE runs ADD COLUMN ${column} ${type};`);
  }
  // The jobs hidden from Job matches, by job id, with why (a key of HIDE_REASONS in src/shared/hidden.ts, kept as text
  // so later reasons need no change here) and when, a toISOString() string. Only hideJob, noteWhy and putBackJob write it.
  db.exec(`CREATE TABLE IF NOT EXISTS hidden_jobs (
    job_id TEXT PRIMARY KEY,
    reason TEXT NOT NULL,
    hidden_at TEXT NOT NULL
  );`);
  // Added later, for a reason that asks "What didn't work?": the owner's words, and the choices checked (why_choices, a
  // JSON list of keys of WHY_CHOICES in src/shared/hidden.ts, in the order checked). why_choice held the one choice
  // before issue-198; it is copied once into why_choices as a list of that one key, unchanged, and is read nowhere else.
  const hiddenColumns = new Set((db.query("PRAGMA table_info(hidden_jobs)").all() as { name: string }[]).map((column) => column.name));
  for (const column of ["why_choice", "why_words", "why_choices"]) {
    if (!hiddenColumns.has(column)) db.exec(`ALTER TABLE hidden_jobs ADD COLUMN ${column} TEXT;`);
  }
  db.exec("UPDATE hidden_jobs SET why_choices = json_array(why_choice) WHERE why_choice IS NOT NULL AND why_choices IS NULL;");
  // Each job's last result from Check for closed jobs, by job id: one of CHECK_RESULTS (src/shared/closedCheck.ts) and
  // when, a toISOString() string. Only saveClosedCheck writes it; it decides which jobs a check reads, never which show.
  db.exec(`CREATE TABLE IF NOT EXISTS closed_checks (
    job_id TEXT PRIMARY KEY,
    result TEXT NOT NULL,
    checked_at TEXT NOT NULL
  );`);
  // JobSleuth's own checks of job postings (Check them now), by job id, for the posting link checked: clean or flagged,
  // with what the guard found as a JSON list of strings when flagged, and when. Only savePostingCheck
  // writes it; a posting that couldn't be checked is never saved, so its job still needs a check.
  db.exec(`CREATE TABLE IF NOT EXISTS posting_checks (
    job_id TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    result TEXT NOT NULL,
    found TEXT,
    checked_at TEXT NOT NULL
  );`);
  // The pay figures the rules may still hold after a pay save replaced them in pay_targets.json, one row at most: for
  // each of floor, target and optimum the old figure, in thousands, or NULL; when the save was, a toISOString()
  // string; and whether the owner chose Not now (1). Only payRules.ts' notePayChange and Not now (quietPayBehind) write it.
  db.exec(`CREATE TABLE IF NOT EXISTS pay_behind (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    floor INTEGER,
    target INTEGER,
    optimum INTEGER,
    saved_at TEXT NOT NULL,
    quiet INTEGER NOT NULL
  );`);
  return db;
}

/** The pay figures a save left behind, as pay_behind holds them, by pay_targets.json's keys. */
export interface PayBehindRow {
  floor: number | null;
  target: number | null;
  optimum: number | null;
  savedAt: string;
  quiet: boolean;
}

export function readPayBehind(db: Database): PayBehindRow | null {
  const row = db.query("SELECT floor, target, optimum, saved_at, quiet FROM pay_behind WHERE id = 1").get() as
    | { floor: number | null; target: number | null; optimum: number | null; saved_at: string; quiet: number }
    | null;
  return row && { floor: row.floor, target: row.target, optimum: row.optimum, savedAt: row.saved_at, quiet: row.quiet === 1 };
}

export function writePayBehind(db: Database, row: PayBehindRow): void {
  db.query("INSERT OR REPLACE INTO pay_behind (id, floor, target, optimum, saved_at, quiet) VALUES (1, ?, ?, ?, ?, ?)").run(row.floor, row.target, row.optimum, row.savedAt, row.quiet ? 1 : 0);
}

/** Not now: the figures stay noted, and the Pay section says so quietly. Whether there were any to quiet. */
export function quietPayBehind(db: Database): boolean {
  return db.query("UPDATE pay_behind SET quiet = 1").run().changes > 0;
}

export function clearPayBehind(db: Database): void {
  db.query("DELETE FROM pay_behind").run();
}

/**
 * The change set of the latest My profile change run for this section that started at or after `since` (a
 * toISOString() string), as saved (readChangeSet); null when there is none or it isn't known.
 */
export function latestChange(db: Database, section: string, since: string): ChangeSet | null {
  const row = db.query("SELECT change FROM runs WHERE type = 'change' AND focus = ? AND started_at >= ? ORDER BY started_at DESC LIMIT 1").get(section, since) as { change: string | null } | null;
  return row ? readChangeSet(row.change) : null;
}

/** Saves what a check for closed jobs found for a job, in place of what an earlier one found. */
export function saveClosedCheck(db: Database, jobId: string, result: CheckResult, at = new Date()): void {
  db.query("INSERT OR REPLACE INTO closed_checks (job_id, result, checked_at) VALUES (?, ?, ?)").run(jobId, result, at.toISOString());
}

/** Each checked job's last result and its time, by job id; a row with a result this JobSleuth doesn't know is left out. */
export function closedChecks(db: Database): Map<string, { result: CheckResult; checkedAt: string }> {
  const rows = db.query("SELECT job_id, result, checked_at FROM closed_checks").all() as { job_id: string; result: string; checked_at: string }[];
  return new Map(rows.flatMap((row) => (isCheckResult(row.result) ? [[row.job_id, { result: row.result, checkedAt: row.checked_at }] as const] : [])));
}

/** Keeps what JobSleuth's own check of this job's posting found, over any earlier check of it. */
export function savePostingCheck(db: Database, jobId: string, url: string, outcome: StoredCheck["outcome"], at = new Date()): void {
  const flagged = outcome.result === "flagged" ? outcome : null;
  db.query("INSERT OR REPLACE INTO posting_checks (job_id, url, result, found, checked_at) VALUES (?, ?, ?, ?, ?)").run(
    jobId,
    url,
    outcome.result,
    flagged ? JSON.stringify(flagged.found) : null,
    at.toISOString(),
  );
}

/** Every kept posting check; a row this JobSleuth can't read (an unknown result, findings that aren't a list of text) is left out. */
export function postingCheckRows(db: Database): StoredCheck[] {
  const rows = db.query("SELECT job_id, url, result, found, checked_at FROM posting_checks").all() as {
    job_id: string;
    url: string;
    result: string;
    found: string | null;
    checked_at: string;
  }[];
  return rows.flatMap((row): StoredCheck[] => {
    const at = { jobId: row.job_id, url: row.url, checkedAt: row.checked_at };
    if (row.result === "clean") return [{ ...at, outcome: { result: "clean" } }];
    const found = readFound(row.found);
    if (row.result !== "flagged" || found === null) return [];
    return [{ ...at, outcome: { result: "flagged", found } }];
  });
}

function readFound(saved: string | null): string[] | null {
  try {
    const found = JSON.parse(saved ?? "null") as unknown;
    return Array.isArray(found) && found.every((item) => typeof item === "string") ? found : null;
  } catch {
    return null;
  }
}

/** Hides a job from Job matches. A job already hidden keeps the reason and time it was first hidden with. */
export function hideJob(db: Database, jobId: string, reason: HideReason, at = new Date()): void {
  db.query("INSERT OR IGNORE INTO hidden_jobs (job_id, reason, hidden_at) VALUES (?, ?, ?)").run(jobId, reason, at.toISOString());
}

/** Puts a hidden job back on Job matches; false when it wasn't hidden. */
export function putBackJob(db: Database, jobId: string): boolean {
  return db.query("DELETE FROM hidden_jobs WHERE job_id = ?").run(jobId).changes > 0;
}

/** The reasons that ask "What didn't work?", and so the only ones noteWhy saves an answer on. */
const ASKS_WHY = Object.entries(HIDE_REASONS).flatMap(([reason, { asksWhy }]) => (asksWhy ? [reason] : []));

/** Saves what didn't work on a job hidden for a reason that asks it; false when the job isn't hidden for one. */
export function noteWhy(db: Database, jobId: string, why: HideWhy): boolean {
  const asks = ASKS_WHY.map(() => "?").join(", ");
  const choices = why.choices.length === 0 ? null : JSON.stringify(why.choices);
  return db.query(`UPDATE hidden_jobs SET why_choices = ?, why_words = ? WHERE job_id = ? AND reason IN (${asks})`).run(choices, why.words, jobId, ...ASKS_WHY).changes > 0;
}

/**
 * Every hidden job's id, reason and time, newest first, and what didn't work when the owner said; a row with a reason
 * this JobSleuth doesn't know is left out, and a choice it doesn't know (or a list it can't read) reads as none.
 */
export function hiddenRows(db: Database): { jobId: string; reason: HideReason; hiddenAt: string; why?: HideWhy }[] {
  const rows = db.query("SELECT job_id, reason, hidden_at, why_choices, why_words FROM hidden_jobs ORDER BY hidden_at DESC, rowid DESC").all() as {
    job_id: string;
    reason: string;
    hidden_at: string;
    why_choices: string | null;
    why_words: string | null;
  }[];
  return rows.flatMap((row) => {
    if (!isHideReason(row.reason)) return [];
    const found = { jobId: row.job_id, reason: row.reason, hiddenAt: row.hidden_at };
    const why = { choices: readChoices(row.why_choices), words: row.why_words };
    return [why.choices.length === 0 && why.words === null ? found : { ...found, why }];
  });
}

/** The keys of WHY_CHOICES in a saved why_choices list, in order; none when it isn't a JSON list. */
function readChoices(saved: string | null): WhyChoice[] {
  if (saved === null) return [];
  let list: unknown;
  try {
    list = JSON.parse(saved);
  } catch {
    return [];
  }
  return Array.isArray(list) ? list.filter(isWhyChoice) : [];
}

export function recordEvent(db: Database, type: EventType, at = new Date()): void {
  db.query("INSERT INTO events (type, at) VALUES (?, ?)").run(type, at.toISOString());
}

/** Local midnight at the start of the last `days` local days; the Date constructor keeps this right across DST changes. */
function windowStart(now: Date, days: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
}

/**
 * Events of one type over the last `days` local days (today and the `days - 1` before it):
 * how many, on how many distinct local days, and when the latest one was (over all time).
 */
export function summarizeEvents(
  db: Database,
  type: EventType,
  now = new Date(),
  days = 14,
): { count: number; daysUsed: number; last: Date | null } {
  const start = windowStart(now, days);
  // `at` is always written by toISOString() (UTC, same width), so comparing the strings compares the times.
  const rows = db.query("SELECT at FROM events WHERE type = ? AND at >= ?").all(type, start.toISOString()) as { at: string }[];
  const last = db.query("SELECT MAX(at) AS at FROM events WHERE type = ?").get(type) as { at: string | null };
  return {
    count: rows.length,
    daysUsed: new Set(rows.map((r) => localDate(new Date(r.at)))).size,
    last: last.at ? new Date(last.at) : null,
  };
}

/**
 * Saves the run as it is now, over what was saved of it before, with the conversation a waiting run resumes. The
 * baseline, the snapshot before the run, is saved by the first save only, and never replaced. A run
 * that can't be saved is logged and goes on: the history is a record of runs, never something a run or the page
 * depends on. A waiting run that can't be saved is lost when JobSleuth closes, as a running one is.
 */
export function saveRun(db: Database, run: Run, session: string | null = null, baseline: Baseline | null = null): void {
  try {
    db.query(
      `INSERT INTO runs (id, type, focus, status, started_at, ended_at, summary, problem, session, question, drafting, documents, refused, suggestions, baseline, changes, waiting, change)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET status = excluded.status, ended_at = excluded.ended_at, summary = excluded.summary, problem = excluded.problem,
         session = excluded.session, question = excluded.question, drafting = excluded.drafting, documents = excluded.documents, refused = excluded.refused,
         suggestions = excluded.suggestions, changes = excluded.changes, waiting = excluded.waiting, change = excluded.change`,
    ).run(
      run.id,
      run.type,
      run.focus,
      run.status,
      run.startedAt,
      run.endedAt,
      run.summary,
      run.problem,
      session,
      run.question && JSON.stringify(run.question),
      run.drafting && JSON.stringify(run.drafting),
      run.documents && JSON.stringify(run.documents),
      JSON.stringify(run.refused),
      JSON.stringify(run.suggestions),
      baseline && JSON.stringify(baseline),
      run.changes && JSON.stringify(run.changes),
      JSON.stringify(run.waited),
      run.change && JSON.stringify(run.change),
    );
  } catch (err) {
    console.error("JobSleuth couldn't save the run:", err);
  }
}

type RunRow = {
  id: string;
  type: Run["type"];
  focus: string | null;
  status: Run["status"];
  started_at: string;
  ended_at: string | null;
  summary: string | null;
  problem: string | null;
  documents: string | null;
  refused: string | null;
  suggestions: string | null;
  drafting: string | null;
  changes: string | null;
  waiting: string | null;
  change: string | null;
};

/**
 * The run left waiting at a question when JobSleuth last closed, with its conversation; null when there is none. One
 * whose question or conversation can't be read can never be answered, so it is marked interrupted instead; so is one
 * whose suggestions can't be read, since carrying it on without them would let it suggest past its limit, or again. A
 * run saved before suggestions were has none recorded: one waiting at a rule change starts its list with that change,
 * as runs.ts would have. A failed read is logged, and JobSleuth starts with no run.
 */
export function waitingRun(db: Database): { run: Run; session: string; baseline: Baseline | null } | null {
  try {
    return readWaitingRun(db);
  } catch (err) {
    console.error("JobSleuth couldn't read the run left waiting for an answer:", err);
    return null;
  }
}

function readWaitingRun(db: Database): { run: Run; session: string; baseline: Baseline | null } | null {
  const row = db.query("SELECT * FROM runs WHERE status = 'waiting' ORDER BY started_at DESC, rowid DESC LIMIT 1").get() as
    | (RunRow & { session: string | null; question: string | null; baseline: string | null })
    | null;
  if (!row) return null;
  const session = sessionId(row.session);
  const question = readQuestion(row.question);
  const before = question?.decision === "rule" && question.proposal ? [{ change: question.proposal, outcome: "waiting" as const }] : [];
  const suggestions = row.suggestions === null ? before : readSuggestions(row.suggestions);
  if (!session || !question || !suggestions) {
    db.query("UPDATE runs SET status = 'interrupted', session = NULL, question = NULL WHERE id = ?").run(row.id);
    return null;
  }
  const run: Run = {
    id: row.id,
    type: row.type,
    focus: row.focus,
    drafting: readDrafting(row.drafting),
    status: "waiting",
    startedAt: row.started_at,
    endedAt: null,
    step: null,
    asks: [],
    refused: readRefused(row.refused),
    question,
    summary: row.summary,
    problem: row.problem,
    refresh: null,
    documents: null,
    suggestions,
    change: null,
    changes: null,
    waited: readWaited(row.waiting) ?? { ms: null, since: null },
  };
  return { run, session, baseline: readBaseline(row.baseline) };
}

const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

/**
 * A run's saved waiting time, when it has the shape saveRun gave it; otherwise null: a run saved before it was kept, or
 * one saved unreadably, whose waiting time isn't known.
 */
function readWaited(saved: string | null): Waited | null {
  try {
    const waited = JSON.parse(saved ?? "null") as Record<string, unknown> | null;
    const { ms, since } = waited ?? {};
    const fits = (ms === null || isTime(ms)) && (since === null || (typeof since === "string" && !Number.isNaN(Date.parse(since))));
    return fits ? { ms: ms as number | null, since: since as string | null } : null;
  } catch {
    return null;
  }
}

/**
 * A My profile change run's saved change set, when it has the shape saveRun gave it: its section, the request, each
 * held edit in one of that section's places and that place's file, with its whole lines, the places not found, each a
 * place of the section with its file, an outcome and a problem. Otherwise null: not known.
 */
function readChangeSet(saved: string | null): ChangeSet | null {
  try {
    const set = JSON.parse(saved ?? "null") as Record<string, unknown> | null;
    if (!set || !isProfileSection(set.section) || typeof set.request !== "string" || !Array.isArray(set.edits)) return null;
    if (!(CHANGE_OUTCOMES as readonly unknown[]).includes(set.outcome) || (set.problem !== null && typeof set.problem !== "string")) return null;
    const places = PROFILE_SECTION_PLACES[set.section];
    const inPlace = (one: Record<string, unknown> | null) => places.includes(one?.place as RulePlace) && one!.file === RULE_PLACES[one!.place as RulePlace].file;
    const lines = (one: unknown) => typeof (one as Record<string, unknown>)?.old === "string" && typeof (one as Record<string, unknown>)?.new === "string";
    const fits =
      Array.isArray(set.missing) &&
      set.missing.every(inPlace) &&
      set.edits.every((edit: Record<string, unknown>) => inPlace(edit) && [edit.old, edit.new, edit.version].every((text) => typeof text === "string") && lines(edit.lines));
    return fits ? (set as unknown as ChangeSet) : null;
  } catch {
    return null;
  }
}

/** A run's saved changes, when they have the shape saveRun gave them; otherwise null, not known, which is never a count of 0. */
function readChanges(saved: string | null): RunChanges | null {
  try {
    const changes = JSON.parse(saved ?? "null") as Record<string, unknown> | null;
    if (changes?.kind === "found") return isTime(changes.count) ? { kind: "found", count: changes.count } : null;
    const { jobs, ruledOut, nothingWaiting } = changes ?? {};
    const fits = changes?.kind === "scored" && Array.isArray(jobs) && jobs.every((id) => typeof id === "string") && isTime(ruledOut) && typeof nothingWaiting === "boolean";
    return fits ? { kind: "scored", jobs, ruledOut, nothingWaiting } : null;
  } catch {
    return null;
  }
}

/**
 * Whether a run saved before its waiting time was kept is known, from what it did save, to have waited for the owner:
 * an Apply run approved to draft (Draft it), a Remember run with a suggestion, or a card denied or left when Stop was pressed.
 */
function askedBefore(row: RunRow): boolean {
  return row.drafting !== null || (readSuggestions(row.suggestions)?.length ?? 0) > 0 || readRefused(row.refused).some(({ reason }) => reason === "denied" || reason === "stopped");
}

/**
 * How long a run waited for the owner, and whether it is known to have: its saved time; a time not known for a run
 * left waiting by the version before, which asked; else, for a run saved before the time was kept (or unreadably),
 * what else it saved says (askedBefore).
 */
function waitedOf(row: RunRow): Pick<PastRun, "waited" | "asked"> {
  const saved = readWaited(row.waiting);
  if (saved === null) return { waited: null, asked: askedBefore(row) };
  return saved.ms === null ? { waited: null, asked: true } : { waited: saved.ms, asked: saved.ms > 0 };
}

/** A saved drafting approval, when it has the shape saveRun gave it; otherwise none, so nothing more may be written. */
function readDrafting(saved: string | null): string[] | null {
  try {
    const files = JSON.parse(saved ?? "null") as unknown;
    return Array.isArray(files) && files.every((file) => typeof file === "string") ? files : null;
  } catch {
    return null;
  }
}

/** A run's saved documents, when they have the shape saveRun gave them: a path or null for each kind, and nothing else. */
function readDocuments(saved: string | null): RunDocuments | null {
  try {
    const documents = JSON.parse(saved ?? "null") as unknown;
    if (typeof documents !== "object" || documents === null || Array.isArray(documents)) return null;
    const kinds = Object.keys(DOCUMENT_KINDS);
    const entries = Object.entries(documents);
    const fits = entries.length === kinds.length && entries.every(([kind, path]) => kinds.includes(kind) && (path === null || typeof path === "string"));
    return fits ? (documents as RunDocuments) : null;
  } catch {
    return null;
  }
}

/** A run's saved refusals, when they have the shape saveRun gave them; otherwise none (as for a run saved before they were). */
function readRefused(saved: string | null): Refusal[] {
  try {
    const refused = JSON.parse(saved ?? "[]") as unknown;
    const fits =
      Array.isArray(refused) &&
      refused.every((item) => typeof item?.what === "string" && (REFUSAL_REASONS as readonly unknown[]).includes(item?.reason));
    return fits ? (refused as Refusal[]) : [];
  } catch {
    return [];
  }
}

/**
 * Whether a saved change has the shape saveRun gave it: an addition to one of the profile files, or a change to one of
 * the rule places, in that place's file.
 */
function isChange(change: unknown): change is ProfileChange {
  if (typeof change !== "object" || change === null) return false;
  const { file, place, old, new: next } = change as Record<string, unknown>;
  const where = place === undefined ? PROFILE_FILES.includes(file as string) : isRulePlace(place) && file === RULE_PLACES[place].file;
  return where && typeof old === "string" && typeof next === "string";
}

/**
 * A run's saved suggestions, when they have the shape saveRun gave them: a list of rule changes, each with an outcome.
 * Null when none were recorded (a run saved before they were) or they can't be read: not known, which is not none.
 */
function readSuggestions(saved: string | null): Suggestion[] | null {
  if (saved === null) return null;
  try {
    const list = JSON.parse(saved) as unknown;
    const fits =
      Array.isArray(list) &&
      list.every((one) => isChange(one?.change) && one.change.place !== undefined && (SUGGESTION_OUTCOMES as readonly unknown[]).includes(one?.outcome));
    return fits ? (list as Suggestion[]) : null;
  } catch {
    return null;
  }
}

/**
 * A saved question, when it has the shape saveRun gave it: a profile decision with an addition to one of the profile
 * files, or a rule decision with a change to one of the rule places, in that place's file.
 */
function readQuestion(saved: string | null): Question | null {
  try {
    const question = JSON.parse(saved ?? "null") as Question | null;
    const decision = question?.decision;
    const known = decision === undefined || (typeof decision === "string" && Object.hasOwn(DECISIONS, decision));
    const proposal = question?.proposal;
    const proposed = proposal === undefined || isChange(proposal);
    const waitsFor = proposal === undefined ? undefined : decisionFor(proposal);
    const shaped = known && proposed && (decision === "profile" || decision === "rule" ? decision === waitsFor : waitsFor === undefined);
    return typeof question?.id === "string" && Array.isArray(question.items) && question.items.length > 0 && shaped ? question : null;
  } catch {
    return null;
  }
}

/**
 * Marks every run saved as running or stopping as interrupted: called once as JobSleuth starts, when none of them can
 * be. A waiting run has no program to have lost, so it stays waiting. A change set still being suggested or waiting
 * for an answer can't be answered any more (only the run JobSleuth holds can be): it was never answered.
 */
export function interruptLeftovers(db: Database): void {
  try {
    db.query("UPDATE runs SET status = 'interrupted' WHERE status IN ('running', 'stopping')").run();
    db.query(
      "UPDATE runs SET change = json_set(change, '$.outcome', 'unanswered') WHERE json_valid(change) AND json_extract(change, '$.outcome') IN ('suggesting', 'waiting')",
    ).run();
  } catch (err) {
    console.error("JobSleuth couldn't mark the runs cut off last time as interrupted:", err);
  }
}

/** The history holds only runs that have ended: the one yet to end, going on or waiting, is the run panel's. */
const ENDED = `status NOT IN (${UNENDED.map(() => "?").join(", ")})`;
/** The history's one order: newest start first, and of two that started at once, the one saved later first. */
const HISTORY_ORDER = "ORDER BY started_at DESC, rowid DESC";

/** A saved run as the history gives it. The one mapping from a row. */
function pastRunOf(row: RunRow): PastRun {
  return {
    id: row.id,
    type: row.type,
    focus: row.focus,
    status: row.status as PastRun["status"],
    startedAt: row.started_at,
    endedAt: row.ended_at,
    summary: row.summary,
    problem: row.problem,
    documents: readDocuments(row.documents),
    refused: readRefused(row.refused),
    suggestions: readSuggestions(row.suggestions),
    change: readChangeSet(row.change),
    changes: readChanges(row.changes),
    ...waitedOf(row),
  };
}

/** One entry of the history's index: as much of an ended run as its place, its type and whether it needs attention read. */
export type IndexedRun = Pick<PastRun, "id" | "type" | "status" | "startedAt" | "changes">;

/** Every run to have ended, in the history's order, with only what its index needs. */
export function runIndex(db: Database): IndexedRun[] {
  const rows = db.query(`SELECT id, type, status, started_at, changes FROM runs WHERE ${ENDED} ${HISTORY_ORDER}`).all(...UNENDED) as Pick<
    RunRow,
    "id" | "type" | "status" | "started_at" | "changes"
  >[];
  return rows.map((row) => ({ id: row.id, type: row.type, status: row.status as PastRun["status"], startedAt: row.started_at, changes: readChanges(row.changes) }));
}

/** The ended runs with these ids, in the order given; an id that names none is left out. */
export function pastRuns(db: Database, ids: readonly string[]): PastRun[] {
  if (ids.length === 0) return [];
  const rows = db.query(`SELECT * FROM runs WHERE id IN (${ids.map(() => "?").join(", ")}) AND ${ENDED}`).all(...ids, ...UNENDED) as RunRow[];
  const byId = new Map(rows.map((row) => [row.id, pastRunOf(row)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** The latest runs to have ended, newest first, up to `limit`: the history's first page under no choice. */
export const recentRuns = (db: Database, limit = HISTORY_LENGTH): PastRun[] => pastRuns(db, runIndex(db).slice(0, limit).map(({ id }) => id));

/**
 * The path of the document of this kind that an ended run drafted, as saved: null when it drafted none of that kind,
 * undefined when there is no such run.
 */
export function runDocument(db: Database, id: string, kind: DocumentKind): string | null | undefined {
  const row = db.query(`SELECT documents FROM runs WHERE id = ? AND ${ENDED}`).get(id, ...UNENDED) as
    | { documents: string | null }
    | null;
  if (!row) return undefined;
  return readDocuments(row.documents)?.[kind] ?? null;
}

/**
 * How many runs ended finished over the last `days` local days, by when they ended. Only the run's own status counts,
 * so a run whose snapshot export failed afterwards is still finished.
 */
export function countFinished(db: Database, now = new Date(), days = 14): number {
  const row = db.query("SELECT COUNT(*) AS n FROM runs WHERE status = 'finished' AND ended_at >= ?").get(windowStart(now, days).toISOString()) as { n: number };
  return row.n;
}

/**
 * How many Apply runs ended finished with both a CV and a cover letter (isDrafted) over the last `days` local days, by
 * when they ended.
 */
export function countDrafted(db: Database, now = new Date(), days = 14): number {
  const rows = db
    .query("SELECT documents FROM runs WHERE type = 'apply' AND status = 'finished' AND ended_at >= ?")
    .all(windowStart(now, days).toISOString()) as { documents: string | null }[];
  return rows.filter((row) => isDrafted({ documents: readDocuments(row.documents) })).length;
}
