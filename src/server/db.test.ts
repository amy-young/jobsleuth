import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { openDb, recordEvent, summarizeEvents } from "./db";
import { localDate } from "../shared/localDate";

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
