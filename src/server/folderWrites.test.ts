import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PAY_TARGETS } from "../shared/profile";
import { BACKUPS, STALE, WRITABLE_FILES, writeFolderFile } from "./folderWrites";
import { readFolderRaw, SEARCH_QUERIES } from "./runPolicy";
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
  expect(WRITABLE_FILES).toEqual([PAY_TARGETS, SEARCH_QUERIES]);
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
  ]) {
    expect({ file, said: writeFolderFile(folder, file, version(), () => NEW) }).toEqual({ file, said: { problem: `JobSleuth doesn't change ${file}.` } });
  }
  expect(pay()).toBe(OLD);
  expect(readFileSync(join(folder, SEARCH_QUERIES), "utf8")).toBe(queries);
  expect(backups()).toEqual([]);
});

test("a search-queries.md that is a link to a file outside is refused, and that file is unchanged", () => {
  const outside = join(temp.dir, "outside.md");
  const queries = readFileSync(join(folder, SEARCH_QUERIES), "utf8");
  writeFileSync(outside, queries);
  try {
    rmSync(join(folder, SEARCH_QUERIES));
    symlinkSync(outside, join(folder, SEARCH_QUERIES), "file");
  } catch {
    return console.warn("skipped the file link: this system doesn't let the test make one");
  }
  expect(writeFolderFile(folder, SEARCH_QUERIES, "any", () => "changed")).toEqual({ problem: `JobSleuth couldn't read ${SEARCH_QUERIES} as a regular file in your job-search folder.` });
  expect(readFileSync(outside, "utf8")).toBe(queries);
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
