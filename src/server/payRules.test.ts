import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import type { ChangeOutcome } from "../shared/run";
import { openDb, readPayBehind } from "./db";
import { savePay } from "./paySave";
import { notePayChange, oldPayIn, payBehind, payRequest } from "./payRules";
import { readPay } from "./profile";
import { CANDIDATE_PROFILE, CLAUDE_MD, JOB_EVALUATION, payFigures, SEARCH_QUERIES } from "./runPolicy";
import { placePayFiles, setEnv, tempDir } from "./runTestHelpers";

// Pay the rules still write after a pay save, on a temporary copy of fixtures/pay: pay_targets.json at 85, 105 and
// 125, and the four rule files writing those figures, on lines about the owner's pay and lines that only look like it.

let temp: ReturnType<typeof tempDir>;
let folder: string;
let db: Database;
let restoreEnv: () => void;
beforeEach(() => {
  temp = tempDir();
  folder = join(temp.dir, "job-search");
  mkdirSync(folder);
  placePayFiles(folder);
  db = openDb(":memory:");
  restoreEnv = setEnv({ DATA_DIR: join(temp.dir, "data") });
});
afterEach(() => {
  db.close();
  restoreEnv();
  temp.remove();
});

/** Saves pay as PUT /api/profile/pay does: the file, then what the rules still write from before. */
function save(floor: number, target: number, optimum: number, at = new Date()) {
  const saved = savePay(folder, { floor: String(floor), target: String(target), optimum: String(optimum), version: readPay(folder).version! });
  if (!("written" in saved)) throw new Error(saved.problem);
  notePayChange(db, folder, saved.before, saved.after, at);
}
const behind = () => payBehind(db, folder, readPay(folder));
const noted = () => {
  const row = readPayBehind(db);
  return row && { floor: row.floor, target: row.target, optimum: row.optimum };
};
/** A Pay change run that started `at`, ended with this outcome, as saveRun keeps one. */
const payRun = (id: string, at: Date, outcome: ChangeOutcome) =>
  db
    .query("INSERT INTO runs (id, type, focus, status, started_at, change) VALUES (?, 'change', 'pay', 'finished', ?, ?)")
    .run(id, at.toISOString(), JSON.stringify({ section: "pay", request: "x", missing: [], edits: [], outcome, problem: null }));
const replaceIn = (file: string, from: string, to: string) => writeFileSync(join(folder, file), readFileSync(join(folder, file), "utf8").replaceAll(from, to));

test("a pay figure is $85K, $85k or $85,000, + or not, in whole thousands, and never part of a larger number", () => {
  expect(payFigures("- **Salary:** $85K minimum, $105k target, $125K+ ideal")).toEqual([85, 105, 125]);
  expect(payFigures("$85,000–$125,000+ base")).toEqual([85, 125]);
  expect(payFigures("$1,200K or $1,200,000, and $1,000")).toEqual([1200, 1200, 1]);
  for (const [line, figures] of [["$850K", [850]], ["$1,085,000", [1085]], ["$85.5K", []], ["$85,0001", []], ["$85,000,000", []], ["85K", []], ["$85", []], ["$85000", []], ["$0K", []], ["$1200K", []]] as const) {
    expect({ line, figures: payFigures(line) }).toEqual({ line, figures: [...figures] });
  }
});

test("old pay is found in each of the four files, CLAUDE.md only inside Candidate Profile, by 1-based line", () => {
  expect(oldPayIn(folder, { floor: 85 })).toEqual([
    { place: "payCandidate", file: CLAUDE_MD, line: 11, text: "- **Salary:** $85K minimum, $105K target, $125K+ ideal", keys: ["floor"] },
    { place: "payCandidate", file: CLAUDE_MD, line: 20, text: "- Base pay under $85K", keys: ["floor"] },
    { place: "payProfile", file: CANDIDATE_PROFILE, line: 11, text: "- **Salary:** $85,000–$125,000+ base, aiming for $105,000", keys: ["floor"] },
    { place: "payProfile", file: CANDIDATE_PROFILE, line: 12, text: "- Managed a graphics budget of $85,000 a year at the Lakeport Ledger", keys: ["floor"] },
    { place: "payEvaluation", file: JOB_EVALUATION, line: 7, text: "- Below $85K base: fail", keys: ["floor"] },
    { place: "payEvaluation", file: JOB_EVALUATION, line: 13, text: "- A posting listing $85K–$95K scores as borderline", keys: ["floor"] },
    { place: "paySearch", file: SEARCH_QUERIES, line: 13, text: "- Roles paying under $85K", keys: ["floor"] },
    { place: "paySearch", file: SEARCH_QUERIES, line: 22, text: "- Northwind Analytics lists $85,000–$110,000 for its data desk.", keys: ["floor"] },
  ]);
  expect(oldPayIn(folder, { target: 105, optimum: 125 }).map(({ file, line, keys }) => `${file}:${line} ${keys.join(" ")}`)).toEqual([
    `${CLAUDE_MD}:11 target optimum`,
    `${CLAUDE_MD}:15 target`,
    `${CANDIDATE_PROFILE}:11 target optimum`,
    `${JOB_EVALUATION}:8 target`,
    `${JOB_EVALUATION}:9 optimum`,
  ]);
  expect(oldPayIn(folder, { floor: 90, target: null })).toEqual([]);
});

test("one, two or all three numbers changed: each is noted while the rules still write it, and the request names them", () => {
  save(90, 105, 125);
  expect(noted()).toEqual({ floor: 85, target: null, optimum: null });
  expect(behind()).toMatchObject({ figures: [{ key: "floor", was: 85, now: 90 }], quiet: false });
  expect(behind()!.lines).toHaveLength(8);
  save(90, 105, 140);
  expect(behind()!.figures).toEqual([
    { key: "floor", was: 85, now: 90 },
    { key: "optimum", was: 125, now: 140 },
  ]);
  expect(payRequest(behind()!.figures)).toBe("My minimum pay is now $90K, not $85K; my ideal pay is now $140K, not $125K.");
  save(95, 110, 150);
  expect(behind()!.figures).toEqual([
    { key: "floor", was: 85, now: 95 },
    { key: "target", was: 105, now: 110 },
    { key: "optimum", was: 125, now: 150 },
  ]);
  expect(payRequest(behind()!.figures)).toBe("My minimum pay is now $95K, not $85K; my target pay is now $110K, not $105K; my ideal pay is now $150K, not $125K.");
  expect(payRequest([{ key: "target", was: 1000, now: 1200 }])).toBe("My target pay is now $1,200K, not $1,000K.");
});

test("an earlier save's figure is kept while the rules still write it; going back to it, or the rules no longer writing it, drops it", () => {
  save(90, 105, 125);
  // 85 to 90 to 92, the rules still at 85: 85 is what they still write.
  save(92, 105, 125);
  expect(noted()).toEqual({ floor: 85, target: null, optimum: null });
  expect(behind()!.figures).toEqual([{ key: "floor", was: 85, now: 92 }]);

  // Back to 85: nothing is behind.
  save(85, 105, 125);
  expect(noted()).toBeNull();
  expect(behind()).toBeNull();
  // Once the rules no longer write the earlier figure, the one this save replaced is noted, if they write it.
  save(90, 105, 125);
  for (const file of [CLAUDE_MD, CANDIDATE_PROFILE, JOB_EVALUATION, SEARCH_QUERIES]) replaceIn(file, "$85", "$90");
  save(95, 105, 125);
  expect(noted()).toEqual({ floor: 90, target: null, optimum: null });
});


test("nothing left to update: no figure found, pay changed by hand, or no row", () => {
  expect(behind()).toBeNull();
  for (const file of [CLAUDE_MD, CANDIDATE_PROFILE, JOB_EVALUATION, SEARCH_QUERIES]) replaceIn(file, "$85", "$90");
  save(90, 105, 125);
  expect(noted()).toBeNull();
  expect(behind()).toBeNull();
  for (const file of [CLAUDE_MD, CANDIDATE_PROFILE, JOB_EVALUATION, SEARCH_QUERIES]) replaceIn(file, "$90", "$85");
  save(85, 105, 125);
  save(90, 105, 125);
  expect(behind()).not.toBeNull();
  writeFileSync(join(folder, "pay_targets.json"), '{ "floor": 85, "target": 105, "optimum": 125 }');
  expect(behind()).toBeNull();
  writeFileSync(join(folder, "pay_targets.json"), "{ not pay");
  expect(behind()).toBeNull();
});

test("a Pay change run since the save settles it, for good, when saved or with nothing to change; declined is the quiet note", () => {
  const t = (s: number) => new Date(Date.UTC(2026, 11, 1, 9, 0, s));
  save(90, 105, 125, t(0));
  payRun("before", t(-1), "saved");
  expect(behind()).toMatchObject({ quiet: false });
  for (const [outcome, quiet] of [["unanswered", false], ["stale", false], ["declined", true]] as const) {
    payRun(outcome, t(outcome === "unanswered" ? 1 : outcome === "stale" ? 2 : 3), outcome);
    expect({ outcome, behind: behind()?.quiet }).toEqual({ outcome, behind: quiet });
  }
  payRun("none", t(4), "none");
  expect(behind()).toBeNull();
  // A settled figure isn't kept by the next save; one this save replaced is offered.
  save(95, 110, 125, t(5));
  expect(behind()).toMatchObject({ figures: [{ key: "target", was: 105, now: 110 }], quiet: false });
  payRun("saved", t(6), "saved");
  expect(behind()).toBeNull();

});
