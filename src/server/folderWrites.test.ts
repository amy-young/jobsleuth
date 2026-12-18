import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PAY_TARGETS } from "../shared/profile";
import { BACKUPS, STALE, WRITABLE_FILES, writeFolderFile, writeFolderFiles } from "./folderWrites";
import { BEHAVIORAL_PROFILE, CANDIDATE_PROFILE, CLAUDE_MD, JOB_EVALUATION, readFolderRaw, SEARCH_QUERIES, WRITING_STYLE } from "./runPolicy";
import { placeProfile, setEnv, tempDir } from "./runTestHelpers";

// The one writer into the job-search folder, on a temporary copy of the pretend profile.

let temp: ReturnType<typeof tempDir>;
let folder: string;
let restoreEnv: () => void;
let quiet: ReturnType<typeof spyOn>;
beforeEach(() => {
  temp = tempDir();
  folder = join(temp.dir, "job-search");
  mkdirSync(folder);
  placeProfile("full", folder);
  restoreEnv = setEnv({ DATA_DIR: join(temp.dir, "data") });
  quiet = spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  quiet.mockRestore();
  restoreEnv();
  temp.remove();
});

const OLD = '{ "floor": 85, "target": 105, "optimum": 125 }\n';
const NEW = '{ "floor": 90, "target": 110, "optimum": 130 }\n';
const pay = () => readFileSync(join(folder, PAY_TARGETS), "utf8");
const version = () => {
  const read = readFolderRaw(folder, PAY_TARGETS);
  if ("problem" in read) throw new Error(read.problem);
  return read.version;
};
const backups = () => (existsSync(join(temp.dir, "data", BACKUPS)) ? readdirSync(join(temp.dir, "data", BACKUPS)) : []);
/** The folder's files besides the pay file, which no refused write may touch. */
const leftovers = () => readdirSync(folder).filter((name) => name !== PAY_TARGETS && name !== ".claude");

beforeEach(() => writeFileSync(join(folder, PAY_TARGETS), OLD));

test("it writes the file, keeping a dated copy of what it was in JobSleuth's data folder", () => {
  expect(writeFolderFile(folder, PAY_TARGETS, version(), () => NEW)).toEqual({ written: true });
  expect(pay()).toBe(NEW);
  const [copy, ...more] = backups();
  expect(more).toEqual([]);
  expect(copy).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-pay_targets\.json$/);
  expect(readFileSync(join(temp.dir, "data", BACKUPS, copy!), "utf8")).toBe(OLD);
  expect(leftovers()).toEqual([]);
});

test("only WRITABLE_FILES, each at its place as written, can be written", () => {
  expect(WRITABLE_FILES).toEqual([PAY_TARGETS, SEARCH_QUERIES, JOB_EVALUATION, CLAUDE_MD, CANDIDATE_PROFILE, BEHAVIORAL_PROFILE, WRITING_STYLE]);
  const queries = readFileSync(join(folder, SEARCH_QUERIES), "utf8");
  mkdirSync(join(folder, "x"));
  for (const file of [
    "search-queries.md",
    `./${SEARCH_QUERIES}`,
    SEARCH_QUERIES.replaceAll("/", "\\"),
    join(folder, SEARCH_QUERIES),
    `x/../${SEARCH_QUERIES}`,
    `../${PAY_TARGETS}`,
    `./${PAY_TARGETS}`,
    `x/../${PAY_TARGETS}`,
    join(folder, PAY_TARGETS),
    `.\\${PAY_TARGETS}`,
    PAY_TARGETS.toUpperCase(),
    `${PAY_TARGETS}.`,
    ".claude/skills/job-scraper/other.md",
    `./${CLAUDE_MD}`,
    `x/../${CLAUDE_MD}`,
    `${CLAUDE_MD}.`,
    `${CLAUDE_MD}:hidden`,
    "AGENTS.md",
  ]) {
    expect({ file, said: writeFolderFile(folder, file, version(), () => NEW) }).toEqual({ file, said: { problem: `JobSleuth doesn't change ${file}.` } });
  }
  expect(pay()).toBe(OLD);
  expect(readFileSync(join(folder, SEARCH_QUERIES), "utf8")).toBe(queries);
  expect(backups()).toEqual([]);
});

test("a pay file that is a link to a file outside is refused, and that file is unchanged", () => {
  const outside = join(temp.dir, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, PAY_TARGETS), OLD);
  try {
    rmSync(join(folder, PAY_TARGETS));
    symlinkSync(join(outside, PAY_TARGETS), join(folder, PAY_TARGETS), "file");
  } catch {
    return console.warn("skipped the file link: this system doesn't let the test make one");
  }
  const sum = readFolderRaw(outside, PAY_TARGETS);
  expect(writeFolderFile(folder, PAY_TARGETS, "version" in sum ? sum.version : "", () => NEW)).toEqual({ problem: "JobSleuth couldn't read pay_targets.json as a regular file in your job-search folder." });
  expect(readFileSync(join(outside, PAY_TARGETS), "utf8")).toBe(OLD);
  expect(backups()).toEqual([]);
});

test("a missing file is never created", () => {
  const was = version();
  rmSync(join(folder, PAY_TARGETS));
  expect(writeFolderFile(folder, PAY_TARGETS, was, () => NEW)).toMatchObject({ problem: expect.any(String) });
  expect(existsSync(join(folder, PAY_TARGETS))).toBe(false);
});

test("a file changed since it was read is left as it is now, with no copy kept", () => {
  const was = version();
  writeFileSync(join(folder, PAY_TARGETS), OLD.replace("\n", "\r\n")); // line endings alone are a change
  expect(writeFolderFile(folder, PAY_TARGETS, was, () => NEW)).toEqual({ problem: STALE(PAY_TARGETS), stale: true });
  expect(pay()).toBe(OLD.replace("\n", "\r\n"));
  expect(backups()).toEqual([]);
});

test("an edit's refusal writes nothing", () => {
  expect(writeFolderFile(folder, PAY_TARGETS, version(), () => ({ problem: "No." }))).toEqual({ problem: "No." });
  expect(pay()).toBe(OLD);
  expect(backups()).toEqual([]);
});

test("a failed write leaves the old file whole, and no temporary file", () => {
  const halfWritten = { copyFileSync, renameSync, writeFileSync: ((path: string) => {
    writeFileSync(path, NEW.slice(0, 10));
    throw new Error("disk full");
  }) as typeof writeFileSync };
  const failedRename = { copyFileSync, writeFileSync, renameSync: (() => {
    throw new Error("in use");
  }) as typeof renameSync };
  const failedCopy = { writeFileSync, renameSync, copyFileSync: (() => {
    throw new Error("no room");
  }) as typeof copyFileSync };
  for (const io of [halfWritten, failedRename, failedCopy]) {
    expect(writeFolderFile(folder, PAY_TARGETS, version(), () => NEW, io)).toEqual({ problem: "JobSleuth couldn't save pay_targets.json. It is as it was." });
    expect(pay()).toBe(OLD);
    expect(leftovers()).toEqual([]);
  }
});

// Several files at once (an approved My profile change): all of them or none.
const MD = "# Notes\n\n- one\n";
const placeFiles = () => {
  for (const file of [JOB_EVALUATION, CLAUDE_MD]) {
    mkdirSync(join(folder, file, ".."), { recursive: true });
    writeFileSync(join(folder, file), MD);
  }
};
const versionOf = (file: string) => {
  const read = readFolderRaw(folder, file);
  if ("problem" in read) throw new Error(read.problem);
  return read.version;
};
const three = () =>
  [PAY_TARGETS, JOB_EVALUATION, CLAUDE_MD].map((file) => ({ file, version: versionOf(file), edit: (raw: string) => (file === PAY_TARGETS ? NEW : `${raw}- two\n`) }));
const temps = () => [folder, join(folder, JOB_EVALUATION, "..")].flatMap((dir) => readdirSync(dir).filter((name) => name.endsWith(".tmp")));

test("several files are all written, each with its own dated copy", () => {
  placeFiles();
  expect(writeFolderFiles(folder, three())).toEqual({ written: true });
  expect(pay()).toBe(NEW);
  for (const file of [JOB_EVALUATION, CLAUDE_MD]) expect(readFileSync(join(folder, file), "utf8")).toBe(`${MD}- two\n`);
  expect(backups().map((name) => name.replace(/^.*Z-/, "")).sort()).toEqual(["CLAUDE.md", "pay_targets.json", JOB_EVALUATION.replaceAll("/", "-")].sort());
});

test("one stale file among several writes none of them", () => {
  placeFiles();
  const writes = three();
  writeFileSync(join(folder, CLAUDE_MD), `${MD}- changed\n`);
  expect(writeFolderFiles(folder, writes)).toEqual({ problem: STALE(CLAUDE_MD), stale: true });
  expect(pay()).toBe(OLD);
  expect(readFileSync(join(folder, JOB_EVALUATION), "utf8")).toBe(MD);
  expect(backups()).toEqual([]);
});

test("when the second of three files can't be replaced, the first is put back byte for byte, the third is untouched, and the answer names them", () => {
  placeFiles();
  writeFileSync(join(folder, PAY_TARGETS), OLD.replace("\n", "\r\n"));
  let renames = 0;
  const second = { copyFileSync, writeFileSync, renameSync: ((from: string, to: string) => {
    if (++renames === 2) throw new Error("in use");
    renameSync(from, to);
  }) as typeof renameSync };
  expect(writeFolderFiles(folder, three(), second)).toEqual({
    problem: `JobSleuth couldn't save ${JOB_EVALUATION}, so it saved none of the files. pay_targets.json was put back as it was.`,
  });
  expect(pay()).toBe(OLD.replace("\n", "\r\n"));
  for (const file of [JOB_EVALUATION, CLAUDE_MD]) expect(readFileSync(join(folder, file), "utf8")).toBe(MD);
  expect(temps()).toEqual([]);
});

test("a file that can't be put back is named, with its dated copy", () => {
  placeFiles();
  let renames = 0;
  const stuck = { copyFileSync, writeFileSync, renameSync: ((from: string, to: string) => {
    if (++renames >= 2) throw new Error("in use");
    renameSync(from, to);
  }) as typeof renameSync };
  const { problem } = writeFolderFiles(folder, three(), stuck) as { problem: string };
  expect(problem).toStartWith(`JobSleuth couldn't save ${JOB_EVALUATION}, so it saved none of the files. JobSleuth couldn't put pay_targets.json back as it was: its copy from before is ${join(temp.dir, "data", BACKUPS)}`);
  expect(problem).toEndWith("-pay_targets.json.");
});

