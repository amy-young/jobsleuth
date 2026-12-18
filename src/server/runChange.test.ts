import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { cpSync, existsSync, readdirSync, readFileSync, renameSync, writeFileSync, copyFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Database } from "bun:sqlite";
import { isGoing, type Run } from "../shared/run";
import { createApp } from "./app";
import { openDb, pastRuns } from "./db";
import { BACKUPS } from "./folderWrites";
import { CHANGED_SINCE, NO_LONGER_FITS, saveChange } from "./profileChange";
import { changeInput } from "./remember";
import { CLAUDE_MD, JOB_EVALUATION, SEARCH_QUERIES } from "./runPolicy";
import { createRuns, type Runs } from "./runs";
import { ended, JOB_SEARCH, placeLocationFiles, setEnv, STAND_IN, tempDir, until } from "./runTestHelpers";
import { createWork } from "./work";

// A My profile change run for Location and work style end to end, with the stand-in carrying out anything it is allowed
// to write (STAND_IN_WRITES) in a copy of the pretend folder with the three location files in place: Claude's Edits are
// held, never made; the owner answers the set once; Approve has JobSleuth write every held edit, all or none, each file
// after a dated copy; every other ending leaves the files as they were.

const REQUEST = "I'd take up to 3 office days a week.";
const SETTINGS = JSON.stringify({ permissions: { allow: ["Bash(python tools/*)"] } });

let temp: ReturnType<typeof tempDir>;
let folder: string;
let db: Database;
let runs: Runs;
let restoreEnv: () => void;
const recordFile = () => join(temp.dir, "record.jsonl");
const records = () => (existsSync(recordFile()) ? readFileSync(recordFile(), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { stdin: string }) : []);
const read = (path: string) => readFileSync(join(folder, path), "utf8");
const backups = () => (existsSync(join(temp.dir, "data", BACKUPS)) ? readdirSync(join(temp.dir, "data", BACKUPS)) : []);

/** Every file in the folder, with a hash of what is in it. */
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
  placeLocationFiles(folder);
  writeFileSync(join(folder, ".claude/settings.json"), SETTINGS);
  db = openDb(":memory:");
  runs = createRuns(db);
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

/** Starts a Location change run, as POST /api/run does, with what the stand-in plays; gives the run once it has ended. */
async function run(play: string, request = REQUEST): Promise<Run> {
  process.env.STAND_IN_RUN = play;
  expect(runs.start("change", "location", changeInput(folder, "location", request), request)).toBeNull();
  return structuredClone(await ended(runs));
}

const FILTER = { old: "- Remote or hybrid, at most 2 office days", new: "- Remote or hybrid, at most 3 office days" };
const RULES = { old: "- Remote or hybrid, within a day's travel of home", new: "- Remote or hybrid, at most 3 office days, within a day's travel of home" };
const FLEXIBILITY = { old: "- **Flexibility**: Remote or hybrid, at most 2 office days", new: "- **Flexibility**: Remote or hybrid, at most 3 office days" };
const PROFILE = { old: "- **Work arrangement:** Remote or hybrid, at most 2 office days", new: "- **Work arrangement:** Remote or hybrid, at most 3 office days" };
/** A fragment of a Deal-breakers line: the owner is shown the whole line. */
const DEAL_BREAKER = { old: "5 office days a week", new: "4 or more office days a week" };

test("a change run starts with JobSleuth's words and the request and places as data, never a command, and holds Claude's Edit without making it", async () => {
  const before = listing();
  const done = await run("location-one");
  const [stdin] = records().map((record) => record.stdin);
  expect(stdin).toStartWith("JobSleuth asks for the exact change the owner wants to their location and work style rules.");
  expect(stdin!.trim().split("\n")).toHaveLength(1);
  type Place = { place: string; found: boolean; offset?: number; limit?: number; lines?: { line: number; text: string }[] };
  const data = JSON.parse(stdin!.slice(stdin!.indexOf("Data: ") + "Data: ".length)) as { request: string; places: Place[] };
  expect(data.request).toBe(REQUEST);
  // Each place with where to read it: a section by offset and limit, a place made of lines by each line's number.
  expect(data.places.map(({ place, found, offset, limit, lines }) => ({ place, found, offset, limit, lines: lines?.map(({ line }) => line) }))).toEqual([
    { place: "locationFilter", found: true, offset: 33, limit: 4, lines: undefined },
    { place: "locationRules", found: true, offset: 9, limit: 4, lines: undefined },
    { place: "flexibility", found: true, offset: undefined, limit: undefined, lines: [21] },
    { place: "candidateLocation", found: true, offset: undefined, limit: undefined, lines: [10, 15, 21, 22, 23] },
  ]);
  expect(data.places.at(-1)!.lines![3]).toEqual({ line: 22, text: "- 5 office days a week, at any pay" });
  expect(done).toMatchObject({ type: "change", focus: "location", status: "finished", refused: [] });
  expect(done.change).toMatchObject({ section: "location", request: REQUEST, outcome: "waiting", problem: null });
  expect(done.change!.edits).toEqual([
    {
      place: "locationFilter",
      file: SEARCH_QUERIES,
      old: FILTER.old,
      new: `${FILTER.old}\n- On-site within 5 miles of home`,
      version: expect.any(String),
      lines: { old: FILTER.old, new: `${FILTER.old}\n- On-site within 5 miles of home` },
    },
  ]);
  // Claude Code saw the Edit refused, so even a stand-in that writes what it is allowed wrote nothing.
  expect(changedSince(before)).toEqual([]);
  expect(backups()).toEqual([]);
});

test("one place, then Approve: JobSleuth writes that one change, after a dated copy, and the change can't be answered again", async () => {
  const before = listing();
  const queries = read(SEARCH_QUERIES);
  const done = await run("location-one");
  expect(runs.answerChange(done.id, "approve")).toBeNull();
  expect(runs.answer().run!.change).toMatchObject({ outcome: "saved", problem: null });
  expect(read(SEARCH_QUERIES)).toBe(queries.replace(FILTER.old, `${FILTER.old}\n- On-site within 5 miles of home`));
  expect(changedSince(before)).toEqual([SEARCH_QUERIES]);
  const [copy, ...more] = backups();
  expect(more).toEqual([]);
  expect(readFileSync(join(temp.dir, "data", BACKUPS, copy!), "utf8")).toBe(queries);
  for (const choice of ["approve", "decline", "reword"] as const) expect(runs.answerChange(done.id, choice)).toBe("That change isn't waiting for an answer any more.");
});

test("every place, then Approve: one approval writes every copy of the rule, in three files and in two spots of CLAUDE.md", async () => {
  const before = listing();
  const was = { queries: read(SEARCH_QUERIES), rules: read(JOB_EVALUATION), profile: read(CLAUDE_MD) };
  const done = await run("location-all");
  expect(done.change!.edits.map(({ place, file, old, new: next }) => ({ place, file, old, new: next }))).toEqual([
    { place: "locationFilter", file: SEARCH_QUERIES, ...FILTER },
    { place: "locationRules", file: JOB_EVALUATION, ...RULES },
    { place: "flexibility", file: JOB_EVALUATION, ...FLEXIBILITY },
    { place: "candidateLocation", file: CLAUDE_MD, ...PROFILE },
    { place: "candidateLocation", file: CLAUDE_MD, ...DEAL_BREAKER },
  ]);
  // The owner is shown whole lines, from the file's text.
  expect(done.change!.edits.at(-1)!.lines).toEqual({ old: "- 5 office days a week, at any pay", new: "- 4 or more office days a week, at any pay" });
  expect(done.change!.missing).toEqual([]);
  expect(done.refused).toEqual([]);
  expect(changedSince(before)).toEqual([]);
  expect(runs.answerChange(done.id, "approve")).toBeNull();
  expect(read(SEARCH_QUERIES)).toBe(was.queries.replace(FILTER.old, FILTER.new));
  expect(read(JOB_EVALUATION)).toBe(was.rules.replace(RULES.old, RULES.new).replace(FLEXIBILITY.old, FLEXIBILITY.new));
  expect(read(CLAUDE_MD)).toBe(was.profile.replace(PROFILE.old, PROFILE.new).replace(DEAL_BREAKER.old, DEAL_BREAKER.new));
  expect(changedSince(before)).toEqual([CLAUDE_MD, JOB_EVALUATION, SEARCH_QUERIES].sort());
  expect(backups()).toHaveLength(3);
  // The history keeps what became of it, JobSleuth's own record; one saved unreadably is not known.
  expect(pastRuns(db, [done.id])[0]!.change).toMatchObject({ outcome: "saved", request: REQUEST, edits: [{ place: "locationFilter" }, { place: "locationRules" }, { place: "flexibility" }, { place: "candidateLocation" }, { place: "candidateLocation" }] });
  db.query("UPDATE runs SET change = ? WHERE id = ?").run(JSON.stringify({ ...runs.answer().run!.change, edits: [{ place: "skip", file: SEARCH_QUERIES, old: "a", new: "b", version: "v" }] }), done.id);
  expect(pastRuns(db, [done.id])[0]!.change).toBeNull();
});

test("Decline and Change my request save nothing; Change my request gives the owner's words back", async () => {
  const before = listing();
  const declined = await run("location-all");
  expect(runs.answerChange(declined.id, "decline")).toBeNull();
  expect(runs.answer().run!.change).toMatchObject({ outcome: "declined" });
  const reworded = await run("location-all", "Up to 3 office days, but only in Lakeport.");
  expect(runs.answerChange(reworded.id, "reword")).toBeNull();
  expect(runs.answer().run!.change).toMatchObject({ outcome: "reworded", request: "Up to 3 office days, but only in Lakeport." });
  // The earlier run is no longer the one JobSleuth holds.
  expect(runs.answerChange(declined.id, "approve")).toBe("That change isn't waiting for an answer any more.");
  expect(changedSince(before)).toEqual([]);
  expect(backups()).toEqual([]);
});

test("a suggestion for a place that isn't Location's is refused and never shown for approval", async () => {
  const before = listing();
  const done = await run("location-elsewhere");
  expect(done.change!.edits.map(({ place, new: next }) => ({ place, new: next }))).toEqual([{ place: "locationFilter", new: FILTER.new }]);
  expect(done.refused.map(({ reason }) => reason)).toEqual(["never", "never", "never", "never"]);
  expect(done.refused.map(({ what }) => what).join("\n")).toContain(CLAUDE_MD);
  expect(changedSince(before)).toEqual([]);
});

test("a file changed between the change being shown and Approve: nothing is saved, and the change says why", async () => {
  const done = await run("location-all");
  writeFileSync(join(folder, CLAUDE_MD), `${read(CLAUDE_MD)}\n- Added by hand\n`);
  const before = listing();
  expect(runs.answerChange(done.id, "approve")).toBeNull();
  expect(runs.answer().run!.change).toMatchObject({ outcome: "stale", problem: CHANGED_SINCE(CLAUDE_MD) });
  expect(changedSince(before)).toEqual([]);
  expect(backups()).toEqual([]);
});

test("Stop leaves the change unanswered and the files as they were", async () => {
  process.env.STAND_IN_DELAY_MS = "150";
  const before = listing();
  process.env.STAND_IN_RUN = "location-all";
  expect(runs.start("change", "location", changeInput(folder, "location", REQUEST), REQUEST)).toBeNull();
  await until("an edit is held", () => (runs.answer().run!.change!.edits.length > 0 ? true : null), 20_000);
  expect(runs.stop()).toBe(true);
  const done = await ended(runs);
  expect(done.status).toBe("stopped");
  expect(done.change!.outcome).toBe("unanswered");
  expect(runs.answerChange(done.id, "approve")).toBe("That change isn't waiting for an answer any more.");
  expect(changedSince(before)).toEqual([]);
});

test("a change set left waiting when JobSleuth closes is unanswered the next time it starts", async () => {
  const done = await run("location-all");
  const saved = () => JSON.parse((db.query("SELECT change FROM runs WHERE id = ?").get(done.id) as { change: string }).change) as Run["change"];
  expect(saved()!.outcome).toBe("waiting");
  await runs.close();
  runs = createRuns(db);
  expect(saved()!.outcome).toBe("unanswered");
  expect(runs.answerChange(done.id, "approve")).toBe("That change isn't waiting for an answer any more.");
});

test("when one copy can't be saved, the copies already written are put back and the answer says so", async () => {
  const done = await run("location-all");
  const before = listing();
  const quiet = spyOn(console, "error").mockImplementation(() => {});
  let renames = 0;
  const second = { copyFileSync, writeFileSync, renameSync: ((from: string, to: string) => {
    if (++renames === 2) throw new Error("in use");
    renameSync(from, to);
  }) as typeof renameSync };
  try {
    expect(saveChange(folder, done.change!, second)).toEqual({
      problem: `JobSleuth couldn't save ${JOB_EVALUATION}, so it saved none of the files. ${SEARCH_QUERIES} was put back as it was.`,
    });
  } finally {
    quiet.mockRestore();
  }
  expect(changedSince(before)).toEqual([]);
});

test("a held edit that no longer stays inside its place is refused at Approve, and nothing is written", async () => {
  const done = await run("location-all");
  const before = listing();
  const tampered = { edits: done.change!.edits.map((edit) => (edit.place === "candidateLocation" ? { ...edit, old: "- **Name:** Robin Example", new: "- **Name:** Someone Else" } : edit)) };
  expect(saveChange(folder, tampered)).toEqual({ problem: NO_LONGER_FITS(CLAUDE_MD) });
  expect(changedSince(before)).toEqual([]);
  expect(backups()).toEqual([]);
});

test("Windows line endings are kept in a file JobSleuth changes", async () => {
  writeFileSync(join(folder, CLAUDE_MD), read(CLAUDE_MD).replaceAll("\n", "\r\n"));
  const done = await run("location-all");
  expect(runs.answerChange(done.id, "approve")).toBeNull();
  expect(read(CLAUDE_MD)).toContain(`${PROFILE.new}\r\n`);
  expect(read(CLAUDE_MD).replaceAll("\r\n", "")).not.toContain("\n");
});

test("the API starts a change run only for a section, with a request, and takes the owner's answer to it once", async () => {
  const app = createApp(db, createWork(), runs);
  const OWN = { Origin: "http://localhost" };
  const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: OWN, body: JSON.stringify(body) });
  for (const body of [
    { type: "change", request: REQUEST },
    { type: "change", section: "pay", request: REQUEST },
    { type: "change", section: "location" },
    { type: "change", section: "location", request: " \n " },
    { type: "change", section: "location", request: "x".repeat(1_001) },
    { type: "change", section: "location", request: REQUEST, job: "j1" },
    { type: "rank", section: "location", request: REQUEST },
  ]) {
    expect({ body, status: (await post("/api/run", body)).status }).toEqual({ body, status: 400 });
  }
  process.env.STAND_IN_RUN = "location-one";
  const started = await post("/api/run", { type: "change", section: "location", request: `  ${REQUEST}\n<b>bold</b>  ` });
  expect(started.status).toBe(202);
  const done = await ended(runs);
  expect(done.change!.request).toBe(`${REQUEST} <b>bold</b>`);
  expect((await post("/api/run/change", { run: done.id, choice: "maybe" })).status).toBe(400);
  const answered = await post("/api/run/change", { run: done.id, choice: "decline" });
  expect(answered.status).toBe(200);
  expect(((await answered.json()) as { run: Run }).run.change!.outcome).toBe("declined");
  expect((await post("/api/run/change", { run: done.id, choice: "approve" })).status).toBe(409);
  expect(isGoing(runs.answer().run!)).toBe(false);
});

test("a place JobSleuth didn't find when the run started is recorded as missing, so the review can say that file won't change", async () => {
  writeFileSync(join(folder, JOB_EVALUATION), read(JOB_EVALUATION).replace(`${FLEXIBILITY.old}\n`, ""));
  writeFileSync(join(folder, CLAUDE_MD), read(CLAUDE_MD).replace("## Candidate Profile", "## Someone else's profile"));
  const done = await run("location-all");
  expect(done.change!.missing).toEqual([
    { place: "flexibility", file: JOB_EVALUATION },
    { place: "candidateLocation", file: CLAUDE_MD },
  ]);
  expect(done.change!.edits.map(({ place }) => place)).toEqual(["locationFilter", "locationRules"]);
});
