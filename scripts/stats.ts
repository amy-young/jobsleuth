// `bun run stats`: prints the PRD's bet signal, three lines: distinct local days with an open in the
// last 14, opens in the last 14, and the date of the latest open. It prints the same format with no
// data (zeros and `none` on a fresh clone) and creates nothing when the database does not exist.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { openDb, summarizeEvents } from "../src/server/db";
import { localDate } from "../src/shared/localDate";

const DAYS = 14;
const path = join(process.env.DATA_DIR ?? "data", "app.db");

let summary: ReturnType<typeof summarizeEvents> = { count: 0, daysUsed: 0, last: null };
if (existsSync(path)) {
  const db = openDb(path);
  try {
    summary = summarizeEvents(db, "opened", new Date(), DAYS);
  } finally {
    db.close();
  }
}

console.log(`days used (last ${DAYS}): ${summary.daysUsed} of ${DAYS}`);
console.log(`opens (last ${DAYS}): ${summary.count}`);
console.log(`last opened: ${summary.last ? localDate(summary.last) : "none"}`);
