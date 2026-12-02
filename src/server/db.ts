import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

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
  return db;
}

export function recordEvent(db: Database, type: EventType, at = new Date()): void {
  db.query("INSERT INTO events (type, at) VALUES (?, ?)").run(type, at.toISOString());
}

/** How many events of each type were recorded. Types with none still appear, with 0. */
export function countEvents(db: Database): Record<EventType, number> {
  const counts = Object.fromEntries(EVENT_TYPES.map((t) => [t, 0])) as Record<EventType, number>;
  const rows = db.query("SELECT type, COUNT(*) AS n FROM events GROUP BY type").all() as { type: string; n: number }[];
  for (const row of rows) {
    if ((EVENT_TYPES as readonly string[]).includes(row.type)) counts[row.type as EventType] = row.n;
  }
  return counts;
}

/** The local calendar day of a time, as `YYYY-MM-DD`. The one place a timestamp becomes a day. */
export function localDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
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
  // Local midnight at the window's start; the Date constructor keeps this right across DST changes.
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
  // `at` is always written by toISOString() (UTC, same width), so comparing the strings compares the times.
  const rows = db.query("SELECT at FROM events WHERE type = ? AND at >= ?").all(type, start.toISOString()) as { at: string }[];
  const last = db.query("SELECT MAX(at) AS at FROM events WHERE type = ?").get(type) as { at: string | null };
  return {
    count: rows.length,
    daysUsed: new Set(rows.map((r) => localDate(new Date(r.at)))).size,
    last: last.at ? new Date(last.at) : null,
  };
}
