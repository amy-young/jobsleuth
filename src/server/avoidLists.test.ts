import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type AvoidList, MAX_ENTRY } from "../shared/profile";
import { entryProblem, listText, NO_HEADING, NO_SECTION, NOT_A_LIST, NOT_THERE, ONE_LINE, saveAvoidList } from "./avoidLists";
import { BACKUPS } from "./folderWrites";
import { readProfile } from "./profile";
import { readFolderRaw, SEARCH_QUERIES } from "./runPolicy";
import { placeProfile, REPO, setEnv, tempDir } from "./runTestHelpers";

// Adding and removing avoid-list entries on temporary copies of the pretend search rules: only the one line changes,
// Windows line endings or not, and AI Job Search's instruction sentence stays where it is.

let temp: ReturnType<typeof tempDir>;
let folder: string;
let restoreEnv: () => void;
beforeEach(() => {
  temp = tempDir();
  folder = join(temp.dir, "job-search");
  mkdirSync(folder);
  placeProfile("full", folder);
  restoreEnv = setEnv({ DATA_DIR: join(temp.dir, "data") });
});
afterEach(() => {
  restoreEnv();
  temp.remove();
});

const FULL = readFileSync(join(REPO, "fixtures/profile/full/search-queries.md"), "utf8");
const BLANK = readFileSync(join(REPO, "fixtures/profile/blank/search-queries.md"), "utf8");
const RULES = readFileSync(join(REPO, "fixtures/search-queries/rules.md"), "utf8");
const crlf = (text: string) => text.replaceAll("\n", "\r\n");
const ENDINGS = [
  ["LF", (text: string) => text],
  ["CRLF", crlf],
] as const;

const path = () => join(folder, SEARCH_QUERIES);
const file = () => readFileSync(path(), "utf8");
const put = (text: string) => writeFileSync(path(), text);
const version = () => {
  const read = readFolderRaw(folder, SEARCH_QUERIES);
  if ("problem" in read) throw new Error(read.problem);
  return read.version;
};
const backups = () => (existsSync(join(temp.dir, "data", BACKUPS)) ? readdirSync(join(temp.dir, "data", BACKUPS)) : []);
const add = (list: AvoidList, text: string) => saveAvoidList(folder, { list, version: version(), add: text });
const remove = (list: AvoidList, n: number) => saveAvoidList(folder, { list, version: version(), remove: n });

test("an entry goes after the list's last entry, and nothing else in the file changes", () => {
  for (const [name, eol] of ENDINGS) {
    put(eol(FULL));
    expect({ name, said: add("skip", "  Northgate Talent  ") }).toEqual({ name, said: { written: true } });
    expect({ name, file: file() }).toEqual({ name, file: eol(FULL.replace("- Brightwater Recruiting\n", "- Brightwater Recruiting\n- Northgate Talent\n")) });
    expect(readProfile(folder).skip.lines.map(({ text }) => text)).toEqual(["Quillmoor Staffing: staffing agency", "Brightwater Recruiting", "Northgate Talent"]);
  }
});

test("a list marker typed before the entry, as the instruction sentence asks, is not written twice", () => {
  for (const typed of ["- Acme", "* Acme", "1. Acme"]) {
    put(FULL);
    expect({ typed, said: add("skip", typed) }).toEqual({ typed, said: { written: true } });
    expect({ typed, file: file() }).toEqual({ typed, file: FULL.replace("- Brightwater Recruiting\n", "- Brightwater Recruiting\n- Acme\n") });
  }
});

test("the first entry goes after AI Job Search's instruction sentence, one blank line between, the sentence as it was", () => {
  for (const [name, eol] of ENDINGS) {
    put(eol(BLANK));
    expect(add("rolesAndPay", "Commission-only roles")).toEqual({ written: true });
    expect({ name, file: file() }).toEqual({ name, file: eol(`${BLANK}\n- Commission-only roles\n`) });
    put(eol(BLANK));
    expect(add("skip", "Quillmoor Staffing")).toEqual({ written: true });
    expect({ name, file: file() }).toEqual({ name, file: eol(BLANK.replace("Empty to start with.\n\n## Location Filter", "Empty to start with.\n\n- Quillmoor Staffing\n\n## Location Filter")) });
    expect(readProfile(folder).skip).toMatchObject({ notes: [expect.stringMatching(/^Leave these out/)], lines: [{ text: "Quillmoor Staffing" }] });
  }
});

test("Remove takes out the entry the page shows at that place, never the instruction sentence", () => {
  for (const [name, eol] of ENDINGS) {
    put(eol(FULL));
    expect(remove("skip", 0)).toEqual({ written: true });
    expect({ name, file: file() }).toEqual({ name, file: eol(FULL.replace("- Quillmoor Staffing: staffing agency\n", "")) });
    expect(remove("skip", 1)).toEqual({ problem: NOT_THERE });
    expect(remove("skip", 0)).toEqual({ written: true });
    // The last entry goes with the blank line before it: the sentence is left as the file started out.
    expect({ name, file: file() }).toEqual({ name, file: eol(FULL.replace("\n- Quillmoor Staffing: staffing agency\n- Brightwater Recruiting\n", "")) });
    expect(readProfile(folder).skip).toMatchObject({ notes: [expect.stringMatching(/^Leave these out/)], lines: [] });
  }
});

test("adding then removing, and removing the only entry then adding it back, give back the file byte for byte", () => {
  for (const [name, eol] of ENDINGS) {
    for (const start of [FULL, BLANK, RULES]) {
      put(eol(start));
      for (const list of ["skip", "rolesAndPay"] as const) {
        expect(add(list, "Northgate Talent")).toEqual({ written: true });
        const added = readProfile(folder)[list].lines.length - 1;
        expect(remove(list, added)).toEqual({ written: true });
        expect({ name, list, same: file() === eol(start) }).toEqual({ name, list, same: true });
      }
    }
    put(eol(RULES));
    expect(remove("skip", 0)).toEqual({ written: true });
    expect({ name, file: file() }).toEqual({ name, file: eol(RULES.replace("## Companies to skip\n\n- Quillmoor Staffing\n", "## Companies to skip\n")) });
    expect(add("skip", "Quillmoor Staffing")).toEqual({ written: true });
    expect({ name, same: file() === eol(RULES) }).toEqual({ name, same: true });
  }
});

test("a list at the very end of a file with no final line ending: the new line gets the file's ending", () => {
  const raw = crlf(FULL).trimEnd();
  expect(listText(raw, "rolesAndPay", { add: "Unpaid roles" })).toBe(`${raw}\r\n- Unpaid roles\r\n`);
  expect(listText("## Roles and pay to avoid", "rolesAndPay", { add: "Unpaid roles" })).toBe("## Roles and pay to avoid\n\n- Unpaid roles\n");
});

test("a list that isn't there, or is there twice, is left as it is, with nothing saved and no copy kept", () => {
  for (const text of [FULL.replace("## Companies to skip", "## Skip"), `${FULL}\n## Companies to skip\n\n- Another\n`]) {
    put(text);
    expect(add("skip", "Northgate Talent")).toEqual({ problem: NO_SECTION("skip") });
    expect(remove("skip", 0)).toEqual({ problem: NO_SECTION("skip") });
    expect(file()).toBe(text);
  }
  expect(NO_SECTION("skip")).toContain("Companies to skip");
  expect(backups()).toEqual([]);
});

test("an entry is one line of plain text, at most MAX_ENTRY characters, that can't start a heading; anything else saves nothing", () => {
  const was = file();
  for (const [bad, problem] of [
    ["#x", NO_HEADING],
    [" # x", NO_HEADING],
    ["a\nb", ONE_LINE],
    ["a\r\nb", ONE_LINE],
    ["a b", ONE_LINE],
    ["\u0007", ONE_LINE],
    ["a‮b", ONE_LINE],
    ["", ONE_LINE],
    ["   ", ONE_LINE],
    ["x".repeat(MAX_ENTRY + 1), ONE_LINE],
    // One list marker typed before it is taken off first, so what is left is checked.
    ["- # Acme", NO_HEADING],
    ["-", ONE_LINE],
    ["1.", ONE_LINE],
    ["- \n Acme", ONE_LINE],
  ] as const) {
    expect({ bad, said: entryProblem(bad) }).toEqual({ bad, said: problem });
    expect({ bad, said: add("skip", bad) }).toEqual({ bad, said: { problem } });
  }
  expect(entryProblem("x".repeat(MAX_ENTRY))).toBeNull();
  expect(entryProblem("C# developer roles")).toBeNull();
  expect(file()).toBe(was);
  expect(backups()).toEqual([]);
});

test("only Companies to skip and Roles and pay to avoid can be changed", () => {
  const was = file();
  for (const list of ["locationFilter", "careerAreas", "locationRules"]) {
    expect(saveAvoidList(folder, { list: list as AvoidList, version: version(), add: "Anywhere" })).toEqual({ problem: NOT_A_LIST });
  }
  expect(file()).toBe(was);
  expect(backups()).toEqual([]);
});

test("a saved change keeps a dated copy of the file as it was, flat inside backups/", () => {
  expect(add("skip", "Northgate Talent")).toEqual({ written: true });
  const [copy, ...more] = backups();
  expect(more).toEqual([]);
  expect(copy).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-\.claude-skills-job-scraper-search-queries\.md$/);
  expect(readFileSync(join(temp.dir, "data", BACKUPS, copy!), "utf8")).toBe(FULL);
});

test("a failed write leaves the file whole, and no temporary file", () => {
  const quiet = spyOn(console, "error").mockImplementation(() => {});
  try {
    const failedRename = { copyFileSync, writeFileSync, renameSync: (() => {
      throw new Error("in use");
    }) as typeof renameSync };
    expect(saveAvoidList(folder, { list: "skip", version: version(), add: "Northgate Talent" }, failedRename)).toEqual({ problem: `JobSleuth couldn't save ${SEARCH_QUERIES}. It is as it was.` });
    expect(file()).toBe(FULL);
    expect(readdirSync(join(folder, ".claude/skills/job-scraper"))).toEqual(["search-queries.md"]);
  } finally {
    quiet.mockRestore();
  }
});
