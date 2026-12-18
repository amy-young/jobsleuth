import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Database } from "bun:sqlite";
import type { ProfileSection, Run } from "../shared/run";
import { focusChoices } from "../web/runText";
import { openDb, pastRuns } from "./db";
import { BACKUPS } from "./folderWrites";
import { readJobTypes } from "./jobTypes";
import { saveChange } from "./profileChange";
import { readProfile } from "./profile";
import { changeInput } from "./remember";
import { BEHAVIORAL_PROFILE, CANDIDATE_PROFILE, SEARCH_QUERIES, WRITING_STYLE } from "./runPolicy";
import { createRuns, type Runs } from "./runs";
import { ended, JOB_SEARCH, placeLocationFiles, placeProfile, setEnv, STAND_IN, tempDir } from "./runTestHelpers";

// A My profile change run for Career areas and for Professional profile end to end, as runChange.test.ts plays one for
// Location: the same run, held to each section's own places. The stand-in carries out anything it is allowed to write
// (STAND_IN_WRITES), in a copy of the pretend folder with fixtures/profile/full's files and the location runs' files at
// their places. What every section shares (Stop, closing partway, a file changed meanwhile) is runChange.test.ts's.

let temp: ReturnType<typeof tempDir>;
let folder: string;
let db: Database;
let runs: Runs;
let restoreEnv: () => void;
const recordFile = () => join(temp.dir, "record.jsonl");
const firstLine = () => (JSON.parse(readFileSync(recordFile(), "utf8").trim().split("\n")[0]!) as { stdin: string }).stdin;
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
  placeProfile("full", folder);
  placeLocationFiles(folder);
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

/** Starts a change run for the section, as POST /api/run does, with what the stand-in plays; gives the run once it has ended. */
async function run(section: ProfileSection, play: string, request: string): Promise<Run> {
  process.env.STAND_IN_RUN = play;
  expect(runs.start("change", section, changeInput(folder, section, request), request)).toBeNull();
  return structuredClone(await ended(runs));
}

/** A rename that fails on the nth file it replaces, as a file another program holds open would. */
function failingOn(nth: number) {
  let renames = 0;
  return {
    copyFileSync,
    writeFileSync,
    renameSync: ((from: string, to: string) => {
      if (++renames === nth) throw new Error("in use");
      renameSync(from, to);
    }) as typeof renameSync,
  };
}

const AREA_5 = { old: '- "apiary technician"', new: '- "apiary technician"\n\n### Priority 5: Customer success\n\n- "customer success manager"' };
const RENAME_3 = { old: "### Priority 3: Grant writing", new: "### Priority 3: Grant and bid writing" };
const TERM_1 = { old: '- "news graphics developer"', new: '- "news graphics developer"\n- "data reporter"' };

describe("Career areas", () => {
  const REQUEST = "Add customer success roles at AI companies.";
  const areas = (play: string, request = REQUEST) => run("careerAreas", play, request);

  test("starts with Query Categories as data, and one change, approved, is written after a dated copy; Find jobs searches every area, the new one too", async () => {
    const before = listing();
    const queries = read(SEARCH_QUERIES);
    const done = await areas("areas-one");
    expect(firstLine()).toStartWith("JobSleuth asks for the exact change the owner wants to their career areas: each is a `### Priority <number>: <name>` heading");
    expect(firstLine()).toContain("a new one takes the next number, and at least one must stay");
    const data = JSON.parse(firstLine().slice(firstLine().indexOf("Data: ") + "Data: ".length)) as { request: string; places: { place: string; offset: number; limit: number; text: string }[] };
    expect(data.request).toBe(REQUEST);
    expect(data.places.map(({ place, offset, limit }) => ({ place, offset, limit }))).toEqual([{ place: "careerAreas", offset: 5, limit: 24 }]);
    expect(data.places[0]!.text).toStartWith("## Query Categories\n");
    expect(data.places[0]!.text).not.toContain("Companies to skip");
    expect(done).toMatchObject({ focus: "careerAreas", status: "finished", refused: [] });
    expect(done.change!.edits.map(({ place, file, old, new: next }) => ({ place, file, old, new: next }))).toEqual([{ place: "careerAreas", file: SEARCH_QUERIES, ...AREA_5 }]);
    expect(changedSince(before)).toEqual([]);
    expect(runs.answerChange(done.id, "approve")).toBeNull();
    expect(runs.answer().run!.change).toMatchObject({ outcome: "saved", problem: null });
    expect(read(SEARCH_QUERIES)).toBe(queries.replace(AREA_5.old, AREA_5.new));
    expect(changedSince(before)).toEqual([SEARCH_QUERIES]);
    expect(backups().map((copy) => readFileSync(join(temp.dir, "data", BACKUPS, copy), "utf8"))).toEqual([queries]);
    const types = readJobTypes(folder);
    expect(types.map(({ name }) => name)).toEqual(["Data journalism", "Museum education", "Grant writing", "Urban beekeeping", "Customer success"]);
    // With no area chosen, and with All, Find jobs is told of every one.
    expect(focusChoices(types).find(({ key }) => key === "all")!.names).toHaveLength(5);
    expect(readProfile(folder).careerAreas.names).toContain("Customer success");
  });

  test("three changes in the one section are approved once and written together; the renamed area is the only one gone", async () => {
    const queries = read(SEARCH_QUERIES);
    const done = await areas("areas-three", "Call grant writing grant and bid writing, search for data reporters too, and add customer success.");
    expect(done.change!.edits.map(({ place, old, new: next }) => ({ place, old, new: next }))).toEqual([
      { place: "careerAreas", ...RENAME_3 },
      { place: "careerAreas", ...TERM_1 },
      { place: "careerAreas", ...AREA_5 },
    ]);
    expect(runs.answerChange(done.id, "approve")).toBeNull();
    expect(read(SEARCH_QUERIES)).toBe(queries.replace(RENAME_3.old, RENAME_3.new).replace(TERM_1.old, TERM_1.new).replace(AREA_5.old, AREA_5.new));
    expect(backups()).toHaveLength(1);
    expect(readJobTypes(folder).map(({ name }) => name)).toEqual(["Data journalism", "Museum education", "Grant and bid writing", "Urban beekeeping", "Customer success"]);
  });

  test("Decline and Change my request save nothing; Change my request keeps the owner's words", async () => {
    const before = listing();
    expect(runs.answerChange((await areas("areas-three")).id, "decline")).toBeNull();
    expect(runs.answer().run!.change).toMatchObject({ outcome: "declined" });
    const reworded = await areas("areas-one", "Add customer success, but only at AI companies.");
    expect(runs.answerChange(reworded.id, "reword")).toBeNull();
    expect(runs.answer().run!.change).toMatchObject({ outcome: "reworded", request: "Add customer success, but only at AI companies." });
    expect(changedSince(before)).toEqual([]);
    expect(backups()).toEqual([]);
  });

  test("a suggestion anywhere but the career areas, or a heading Find jobs wouldn't search, is refused and never shown for approval", async () => {
    const before = listing();
    const done = await areas("areas-elsewhere");
    expect(done.change!.edits.map(({ place, new: next }) => ({ place, new: next }))).toEqual([{ place: "careerAreas", new: AREA_5.new }]);
    expect(done.refused.map(({ reason }) => reason)).toEqual(Array(7).fill("never"));
    expect(changedSince(before)).toEqual([]);
  });

  test("when the file can't be saved, it is as it was, and the answer says so", async () => {
    const done = await areas("areas-three");
    const before = listing();
    const quiet = spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(saveChange(folder, done.change!, failingOn(1))).toEqual({ problem: `JobSleuth couldn't save ${SEARCH_QUERIES}. It is as it was.` });
    } finally {
      quiet.mockRestore();
    }
    expect(changedSince(before)).toEqual([]);
  });
});

describe("Professional profile", () => {
  const REQUEST = "Add the product management certificate I finished this month.";
  const profile = (play: string, request = REQUEST) => run("profile", play, request);
  const CERT = { old: "- Explainers, grant proposals", new: "- Explainers, grant proposals\n\n### Certificates\n\n- Product management certificate, finished this month" };
  const THREE = [
    { place: "candidateProfile" as const, file: CANDIDATE_PROFILE, old: "- Led a team of three building news graphics", new: "- Led a team of four building news graphics" },
    { place: "behavioralProfile" as const, file: BEHAVIORAL_PROFILE, old: "- Listens first", new: "- Listens first, then sums up what was agreed" },
    { place: "writingStyle" as const, file: WRITING_STYLE, old: "- Warm but direct", new: "- Warm but direct, and brief" },
  ];

  test("starts with the three files, each whole, as data, and one change, approved, is written after a dated copy", async () => {
    const before = listing();
    const was = read(CANDIDATE_PROFILE);
    const done = await profile("profile-one");
    expect(firstLine()).toStartWith("JobSleuth asks for the exact change the owner wants to their professional profile, written in sentences across three files");
    expect(firstLine()).toContain("Pay and location (salary, constraints, relocation, commute, work arrangement) are changed in My profile's Pay and Location and work style sections, never here");
    const data = JSON.parse(firstLine().slice(firstLine().indexOf("Data: ") + "Data: ".length)) as { places: { place: string; file: string; offset: number; limit: number; text: string }[] };
    expect(data.places.map(({ place, file, offset, limit }) => ({ place, file, offset, limit }))).toEqual([
      { place: "candidateProfile", file: CANDIDATE_PROFILE, offset: 1, limit: 29 },
      { place: "behavioralProfile" as const, file: BEHAVIORAL_PROFILE, offset: 1, limit: 6 },
      { place: "writingStyle" as const, file: WRITING_STYLE, offset: 1, limit: 6 },
    ]);
    expect(data.places[0]!.text).toBe(was);
    expect(done.change!.edits.map(({ place, file, old, new: next }) => ({ place, file, old, new: next }))).toEqual([{ place: "candidateProfile", file: CANDIDATE_PROFILE, ...CERT }]);
    expect(changedSince(before)).toEqual([]);
    expect(runs.answerChange(done.id, "approve")).toBeNull();
    expect(read(CANDIDATE_PROFILE)).toBe(was.replace(CERT.old, CERT.new));
    expect(changedSince(before)).toEqual([CANDIDATE_PROFILE]);
    expect(backups().map((copy) => readFileSync(join(temp.dir, "data", BACKUPS, copy), "utf8"))).toEqual([was]);
    // My profile shows it in the part it was added to.
    expect(readProfile(folder).profile[0]!.parts.find(({ heading }) => heading === "Skills")!.text).toEndWith("### Certificates\n\n- Product management certificate, finished this month");
  });

  test("a change in all three files is approved once and written in all of them, each after its dated copy", async () => {
    const before = listing();
    const was = THREE.map(({ file }) => read(file));
    const done = await profile("profile-three", "I led a team of four, I sum up what was agreed, and I write briefly.");
    expect(done.change!.edits.map(({ place, file, old, new: next }) => ({ place, file, old, new: next }))).toEqual(THREE);
    expect(runs.answerChange(done.id, "approve")).toBeNull();
    THREE.forEach(({ file, old, new: next }, i) => expect(read(file)).toBe(was[i]!.replace(old, next)));
    expect(changedSince(before)).toEqual(THREE.map(({ file }) => file).sort());
    expect(backups()).toHaveLength(3);
    // The history keeps it; one naming a place that isn't this section's is not known.
    expect(pastRuns(db, [done.id])[0]!.change).toMatchObject({ section: "profile", outcome: "saved", edits: THREE.map(({ place }) => ({ place })) });
    const careerArea = { place: "careerAreas", file: SEARCH_QUERIES, old: "a", new: "b", version: "v", lines: { old: "a", new: "b" } };
    db.query("UPDATE runs SET change = ? WHERE id = ?").run(JSON.stringify({ ...runs.answer().run!.change, edits: [careerArea] }), done.id);
    expect(pastRuns(db, [done.id])[0]!.change).toBeNull();
  });

  test("Decline and Change my request save nothing; Change my request keeps the owner's words", async () => {
    const before = listing();
    expect(runs.answerChange((await profile("profile-three")).id, "decline")).toBeNull();
    expect(runs.answer().run!.change).toMatchObject({ outcome: "declined" });
    const reworded = await profile("profile-one", "Add the certificate, and say it was from Fernhill College.");
    expect(runs.answerChange(reworded.id, "reword")).toBeNull();
    expect(runs.answer().run!.change).toMatchObject({ outcome: "reworded", request: "Add the certificate, and say it was from Fernhill College." });
    expect(changedSince(before)).toEqual([]);
    expect(backups()).toEqual([]);
  });

  test("a suggestion anywhere but the three files, or to their `##` parts, is refused and never shown for approval", async () => {
    const before = listing();
    const done = await profile("profile-elsewhere");
    expect(done.change!.edits.map(({ place, new: next }) => ({ place, new: next }))).toEqual([{ place: "candidateProfile", new: CERT.new }]);
    // 07-interview-prep.md, which only Apply may add to, is in this run's start-up deny rules, so Claude Code refuses it
    // before JobSleuth's hook hears of it.
    expect(done.refused.map(({ reason }) => reason)).toEqual(["never", "never", "never", "never", "other", "never", "never"]);
    expect(changedSince(before)).toEqual([]);
  });

  test("when one file can't be saved, the one already written is put back, and the answer says so", async () => {
    const done = await profile("profile-three");
    const before = listing();
    const quiet = spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(saveChange(folder, done.change!, failingOn(2))).toEqual({
        problem: `JobSleuth couldn't save ${BEHAVIORAL_PROFILE}, so it saved none of the files. ${CANDIDATE_PROFILE} was put back as it was.`,
      });
    } finally {
      quiet.mockRestore();
    }
    expect(changedSince(before)).toEqual([]);
  });
});
