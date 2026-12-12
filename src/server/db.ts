import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { localDate } from "../shared/localDate";
import { HISTORY_LENGTH, type PastRun, type Run } from "../shared/run";

// Every event the app records, named once. The server writes them and `bun run stats` reads them,
// so both import this list instead of typing the strings. Add your product's events here.
export const EVENT_TYPES = ["opened"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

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
  return db;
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
 * Saves the run as it is now, over what was saved of it before. A run that can't be saved is logged and goes on: the
 * history is a record of runs, never something a run or the page depends on.
 */
export function saveRun(db: Database, run: Run): void {
  try {
    db.query(
      `INSERT INTO runs (id, type, focus, status, started_at, ended_at, summary, problem) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET status = excluded.status, ended_at = excluded.ended_at, summary = excluded.summary, problem = excluded.problem`,
    ).run(run.id, run.type, run.focus, run.status, run.startedAt, run.endedAt, run.summary, run.problem);
  } catch (err) {
    console.error("JobSleuth couldn't save the run:", err);
  }
}

/** Marks every run saved as going as interrupted: called once as JobSleuth starts, when none of them can be. */
export function interruptLeftovers(db: Database): void {
  try {
    db.query("UPDATE runs SET status = 'interrupted' WHERE status IN ('running', 'stopping')").run();
  } catch (err) {
    console.error("JobSleuth couldn't mark the runs cut off last time as interrupted:", err);
  }
}

/** The latest runs to have ended, newest first. The one going on now is the run panel's, not the history's. */
export function recentRuns(db: Database, limit = HISTORY_LENGTH): PastRun[] {
  const rows = db
    .query("SELECT * FROM runs WHERE status NOT IN ('running', 'stopping') ORDER BY started_at DESC, rowid DESC LIMIT ?")
    .all(limit) as { id: string; type: PastRun["type"]; focus: string | null; status: PastRun["status"]; started_at: string; ended_at: string | null; summary: string | null; problem: string | null }[];
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    focus: row.focus,
    status: row.status,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    summary: row.summary,
    problem: row.problem,
  }));
}

/**
 * How many runs ended finished over the last `days` local days, by when they ended. Only the run's own status counts,
 * so a run whose snapshot export failed afterwards is still finished.
 */
export function countFinished(db: Database, now = new Date(), days = 14): number {
  const row = db.query("SELECT COUNT(*) AS n FROM runs WHERE status = 'finished' AND ended_at >= ?").get(windowStart(now, days).toISOString()) as { n: number };
  return row.n;
}
