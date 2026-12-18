import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Database } from "bun:sqlite";
import type { ProfileAnswer } from "../shared/profile";
import type { RulePlace, Run } from "../shared/run";
import { createApp } from "./app";
import { openDb } from "./db";
import { BACKUPS } from "./folderWrites";
import { readPay } from "./profile";
import { CANDIDATE_PROFILE, CLAUDE_MD, JOB_EVALUATION, SEARCH_QUERIES } from "./runPolicy";
import { createRuns, type Runs } from "./runs";
import { ended, JOB_SEARCH, placePayFiles, setEnv, STAND_IN, tempDir } from "./runTestHelpers";
import { createWork } from "./work";

// Pay's offer to update the rules that still write old pay, end to end over HTTP: a pay save, the offer, a Pay change
// run with JobSleuth's own request played by the stand-in, the owner's Approve or Not now, and the files and the offer
// after. In a copy of the pretend folder with fixtures/pay's files at their places, pay at 85, 105 and 125.

let temp: ReturnType<typeof tempDir>;
let folder: string;
let db: Database;
let runs: Runs;
let app: ReturnType<typeof createApp>;
let restoreEnv: () => void;
const recordFile = () => join(temp.dir, "record.jsonl");
const firstLine = () => (JSON.parse(readFileSync(recordFile(), "utf8").trim().split("\n")[0]!) as { stdin: string }).stdin;
const read = (path: string) => readFileSync(join(folder, path), "utf8");
/** The dated copies of the rule files: each pay save keeps one of pay_targets.json too. */
const backups = () => (existsSync(join(temp.dir, "data", BACKUPS)) ? readdirSync(join(temp.dir, "data", BACKUPS)).filter((name) => !name.endsWith("pay_targets.json")) : []);
const RULES = [CLAUDE_MD, CANDIDATE_PROFILE, JOB_EVALUATION, SEARCH_QUERIES];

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
const changedSince = (before: Record<string, string>) => {
  const after = listing();
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((path) => after[path] !== before[path]).sort();
};

beforeEach(() => {
  temp = tempDir();
  folder = join(temp.dir, "job-search");
  cpSync(JOB_SEARCH, folder, { recursive: true });
  placePayFiles(folder);
  db = openDb(":memory:");
  const work = createWork();
  runs = createRuns(db, work);
  app = createApp(db, work, runs);
  restoreEnv = setEnv({
    CLAUDE_PATH: STAND_IN,
    JOB_SEARCH_DIR: folder,
    DATA_DIR: join(temp.dir, "data"),
    SNAPSHOT_PATH: join(JOB_SEARCH, "../demo-snapshot.json"),
    STAND_IN_DELAY_MS: "0",
    STAND_IN_RECORD: recordFile(),
    STAND_IN_WRITES: "1",
  });
});
afterEach(async () => {
  await runs.close();
  db.close();
  restoreEnv();
  temp.remove();
});

const OWN = { Origin: "http://localhost", "Content-Type": "application/json" };
const send = async (method: string, path: string, body: unknown, headers: Record<string, string> = OWN) => {
  const res = await app.request(path, { method, headers, body: JSON.stringify(body) });
  return { status: res.status, said: (await res.json()) as Record<string, unknown> & Partial<ProfileAnswer> };
};
const profile = async () => (await (await app.request("/api/profile", { headers: OWN })).json()) as ProfileAnswer;
/** Saves pay from the page, against the file as it is now. */
const savePay = (floor: number, target: number, optimum: number) =>
  send("PUT", "/api/profile/pay", { floor: String(floor), target: String(target), optimum: String(optimum), version: readPay(folder).version });
/** Update with Claude: starts the Pay change run with what the stand-in plays, and gives it once it has ended. */
async function update(play: string): Promise<Run> {
  process.env.STAND_IN_RUN = play;
  expect(await send("POST", "/api/run", { type: "change", section: "pay" })).toMatchObject({ status: 202 });
  return structuredClone(await ended(runs));
}
const answer = (run: string, choice: string) => send("POST", "/api/run/change", { run, choice });

const SALARY = "- **Salary:** $85K minimum, $105K target, $125K+ ideal";
const ALL: { place: RulePlace; file: string; old: string; new: string }[] = [
  { place: "payCandidate", file: CLAUDE_MD, old: "$85K minimum, $105K target, $125K+ ideal", new: "$90K minimum, $105K target, $140K+ ideal" },
  { place: "payCandidate", file: CLAUDE_MD, old: "- Base pay under $85K", new: "- Base pay under $90K" },
  { place: "payProfile", file: CANDIDATE_PROFILE, old: "$85,000–$125,000+ base", new: "$90,000–$140,000+ base" },
  { place: "payEvaluation", file: JOB_EVALUATION, old: "- Below $85K base: fail", new: "- Below $90K base: fail" },
  { place: "payEvaluation", file: JOB_EVALUATION, old: "- $125K+ is ideal", new: "- $140K+ is ideal" },
  { place: "paySearch", file: SEARCH_QUERIES, old: "- Roles paying under $85K", new: "- Roles paying under $90K" },
];
/** The lines that only look like the owner's pay, which no change reaches. */
const LOOKS_LIKE_PAY = [
  [CLAUDE_MD, "- Keep answers short. A posting at $85K is worth a look only with a pension."],
  [CANDIDATE_PROFILE, "- Managed a graphics budget of $85,000 a year at the Lakeport Ledger"],
  [JOB_EVALUATION, "- A posting listing $85K–$95K scores as borderline"],
  [SEARCH_QUERIES, "- Northwind Analytics lists $85,000–$110,000 for its data desk."],
] as const;

test("a pay save that leaves old pay offers it; Update with Claude sends JobSleuth's request, and Approve writes every file, the lines that only look like pay as they were", async () => {
  const saved = await savePay(90, 105, 140);
  expect(saved.status).toBe(200);
  expect(saved.said.payBehind).toMatchObject({
    figures: [
      { key: "floor", was: 85, now: 90 },
      { key: "optimum", was: 125, now: 140 },
    ],
    quiet: false,
  });
  expect(saved.said.payBehind!.lines.map(({ file, line }) => `${file}:${line}`)).toContain(`${CLAUDE_MD}:11`);
  // A reload shows the same offer.
  expect((await profile()).payBehind).toEqual(saved.said.payBehind!);
  const before = listing();
  const was = RULES.map(read);
  const done = await update("pay-all");
  const request = "My minimum pay is now $90K, not $85K; my ideal pay is now $140K, not $125K.";
  expect(firstLine()).toStartWith("JobSleuth asks for the exact change the owner wants to their pay figures as the rules write them");
  const data = JSON.parse(firstLine().slice(firstLine().indexOf("Data: ") + "Data: ".length)) as { request: string; places: { place: string; lines: { line: number; text: string }[] }[] };
  expect(data.request).toBe(request);
  // Each place made of lines, by 1-based number, a whole file's too.
  expect(data.places.find(({ place }) => place === "payCandidate")!.lines).toEqual([
    { line: 11, text: SALARY },
    { line: 15, text: "- **Work arrangement:** Remote, or hybrid if the pay reaches $105,000" },
    { line: 20, text: "- Base pay under $85K" },
  ]);
  expect(data.places.find(({ place }) => place === "payProfile")!.lines.map(({ line }) => line)).toEqual([11, 12]);
  expect(done).toMatchObject({ focus: "pay", status: "finished", refused: [] });
  expect(done.change).toMatchObject({ section: "pay", request, missing: [], outcome: "waiting" });
  expect(done.change!.edits.map(({ place, file, old, new: next }) => ({ place, file, old, new: next }))).toEqual(ALL);
  expect(done.change!.edits[0]!.lines).toEqual({ old: SALARY, new: "- **Salary:** $90K minimum, $105K target, $140K+ ideal" });
  expect(changedSince(before)).toEqual([]);
  expect(await answer(done.id, "approve")).toMatchObject({ status: 200 });
  expect(runs.answer().run!.change).toMatchObject({ outcome: "saved", problem: null });
  RULES.forEach((file, i) => {
    const edits = ALL.filter((edit) => edit.file === file);
    expect(read(file)).toBe(edits.reduce((text, edit) => text.replace(edit.old, edit.new), was[i]!));
  });
  for (const [file, line] of LOOKS_LIKE_PAY) expect(read(file)).toContain(line);
  expect(changedSince(before)).toEqual([...RULES].sort());
  expect(backups()).toHaveLength(4);
  // Claude has settled it: what is left of $85K isn't the owner's pay, and nothing is offered, until the next save.
  expect((await profile()).payBehind).toBeNull();
  expect((await savePay(95, 105, 140)).said.payBehind).toMatchObject({ figures: [{ key: "floor", was: 90, now: 95 }] });
});

test("a file changed since Claude suggested the change: Approve saves none of them", async () => {
  await savePay(90, 105, 140);
  const done = await update("pay-all");
  writeFileSync(join(folder, SEARCH_QUERIES), `${read(SEARCH_QUERIES)}\n- One more line\n`);
  const before = listing();
  expect(await answer(done.id, "approve")).toMatchObject({ status: 200 });
  expect(runs.answer().run!.change).toMatchObject({ outcome: "stale", problem: `${SEARCH_QUERIES} changed since Claude suggested this. Nothing was saved. Ask Claude again.` });
  expect(changedSince(before)).toEqual([]);
  expect(backups()).toEqual([]);
  // Still offered, not quiet.
  expect((await profile()).payBehind).toMatchObject({ quiet: false });
});

test("Not now, on the offer or on Claude's change, leaves a quiet note a reload still shows, until the next save offers again", async () => {
  await savePay(90, 105, 125);
  const quiet = await send("PUT", "/api/profile/pay/behind", { quiet: true });
  expect(quiet).toMatchObject({ status: 200, said: { saved: true, problem: null, payBehind: { quiet: true } } });
  expect((await profile()).payBehind).toMatchObject({ figures: [{ key: "floor", was: 85, now: 90 }], quiet: true });
  // The quiet note's Update with Claude, then Not now on the change.
  expect((await savePay(92, 105, 125)).said.payBehind).toMatchObject({ quiet: false });
  const before = listing();
  const done = await update("pay-one");

  expect(done.change!.edits.map(({ file, old, new: next }) => ({ file, old, new: next }))).toEqual([{ file: JOB_EVALUATION, old: "- Below $85K base: fail", new: "- Below $90K base: fail" }]);
  expect(await answer(done.id, "decline")).toMatchObject({ status: 200 });
  expect(runs.answer().run!.change).toMatchObject({ outcome: "declined" });
  expect((await profile()).payBehind).toMatchObject({ quiet: true });
  expect(changedSince(before)).toEqual([]);
  expect((await savePay(93, 105, 125)).said.payBehind).toMatchObject({ quiet: false });
});

test("when Claude finds only figures that look like pay, nothing changes and nothing is offered", async () => {
  await savePay(90, 105, 125);
  const before = listing();
  const done = await update("pay-none");
  expect(done.change).toMatchObject({ outcome: "none", edits: [] });
  expect(changedSince(before)).toEqual([]);
  expect((await profile()).payBehind).toBeNull();
});

test("a Pay change run may change only lines holding a pay figure in its four places, each still one line holding one", async () => {
  await savePay(90, 105, 125);
  const done = await update("pay-elsewhere");
  expect(done.change!.edits.map(({ place, new: next }) => ({ place, new: next }))).toEqual([{ place: "payEvaluation", new: "- Below $90K base: fail" }]);
  expect(done.refused.map(({ reason }) => reason)).toEqual(Array(7).fill("never"));
});

test("Pay's request is JobSleuth's own, and there is none to make once the rules use the new pay", async () => {
  expect(await send("POST", "/api/run", { type: "change", section: "pay" })).toEqual({ status: 400, said: { problem: "Your rules already use your pay." } });
  expect(await send("PUT", "/api/profile/pay/behind", { quiet: true })).toMatchObject({ status: 409, said: { saved: false, problem: "Your rules already use your pay.", payBehind: null } });
  await savePay(90, 105, 125);
  expect(await send("POST", "/api/run", { type: "change", section: "pay", request: "Make my minimum $200K." })).toEqual({
    status: 400,
    said: { problem: "JobSleuth writes Pay's request itself, from your saved pay." },
  });
  expect(await send("PUT", "/api/profile/pay/behind", { quiet: false })).toMatchObject({ status: 400 });
  expect((await send("PUT", "/api/profile/pay/behind", { quiet: true }, { "Content-Type": "application/json" })).status).toBe(403);
  expect((await profile()).payBehind).toMatchObject({ quiet: false });
  // A pay save with nothing left behind: nothing is noted or offered.
  for (const file of RULES) writeFileSync(join(folder, file), read(file).replaceAll("$85", "$80"));
  expect((await savePay(95, 105, 125)).said.payBehind).toBeNull();
});
