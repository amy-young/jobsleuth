// `bun run stats`: prints the bets' signals, five lines: distinct local days with an open in the
// last 14, opens in the last 14, the date of the latest open, runs that ended finished in the last 14
// and applications drafted in the last 14 (Apply runs that finished with both a CV and a cover
// letter). It prints the same format with no data (zeros and `none` on a fresh clone) and creates
// nothing when the database does not exist.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { countDrafted, countFinished, openDb, summarizeEvents } from "../src/server/db";
import { localDate } from "../src/shared/localDate";

const DAYS = 14;
const path = join(process.env.DATA_DIR ?? "data", "app.db");

let summary: ReturnType<typeof summarizeEvents> = { count: 0, daysUsed: 0, last: null };
let finished = 0;
let drafted = 0;
if (existsSync(path)) {
  const db = openDb(path);
  try {
    const now = new Date();
    summary = summarizeEvents(db, "opened", now, DAYS);
    finished = countFinished(db, now, DAYS);
    drafted = countDrafted(db, now, DAYS);
  } finally {
    db.close();
  }
}

console.log(`days used (last ${DAYS}): ${summary.daysUsed} of ${DAYS}`);
console.log(`opens (last ${DAYS}): ${summary.count}`);
console.log(`last opened: ${summary.last ? localDate(summary.last) : "none"}`);
console.log(`runs finished (last ${DAYS}): ${finished}`);
console.log(`applications drafted (last ${DAYS}): ${drafted}`);
