import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseJobTypes, readJobTypes } from "./jobTypes";
import { REPO, tempDir } from "./runTestHelpers";
import { SEARCH_QUERIES } from "./runPolicy";

const sample = (name: string) => readFileSync(join(REPO, "fixtures/search-queries", name), "utf8");

const names = (text: string) => parseJobTypes(text).map((type) => type.name);
const sendable = (...list: string[]) => list.map((name) => ({ name, focus: true }));

test("the job types are the numbered Priority headings under Query Categories, in priority order", () => {
  // Priority employers has no number, and Priority 9 is under Notes.
  expect(parseJobTypes(sample("four-types.md"))).toEqual(sendable("Data journalism", "Museum education", "Grant writing", "Urban beekeeping"));
  expect(names(sample("three-types.md"))).toEqual(["Data journalism", "Museum education", "Grant writing"]);
  expect(parseJobTypes(sample("placeholders.md"))).toEqual([]);
  expect(parseJobTypes("# Search Queries\n\n### Priority 1: Data journalism\n")).toEqual([]);
  // A heading whose only text is a closing run of `#` names nothing.
  expect(names("## Query Categories\n### Priority 1: ##\n### Priority 2: Grant writing\n")).toEqual(["Grant writing"]);
  // Windows line endings, a closing run of #, an empty name left out, and a tie kept in file order. A repeat still
  // counts, as /job-scraper searches it, but only the first can be sent.
  expect(
    parseJobTypes("## Query Categories\r\n### Priority 2: Grant writing ##\r\n### priority 1: Museum education\r\n### Priority 2: Data journalism\r\n### Priority 3: Grant writing\r\n### Priority 4:\r\n"),
  ).toEqual([...sendable("Museum education", "Grant writing", "Data journalism"), { name: "Grant writing", focus: false }]);
});

test("a hostile job type name is cleaned as a typed focus is, and one too long is kept but can't be sent, never cut", () => {
  // The markup stays a string: only the page decides how it shows, and it shows it as text.
  const long = `Very long job type ${"x".repeat(62)}`;
  expect(parseJobTypes(sample("hostile.md"))).toEqual([
    ...sendable("<img src=x onerror=alert(1)>", "Hidden right to left"),
    { name: long, focus: false },
    ...sendable("Data journalism"),
  ]);
});

let temp: ReturnType<typeof tempDir>;
let folder: string;
beforeEach(() => {
  temp = tempDir();
  folder = join(temp.dir, "job-search");
  mkdirSync(folder);
});
afterEach(() => temp.remove());

const place = (name: string) => {
  const at = join(folder, SEARCH_QUERIES);
  mkdirSync(dirname(at), { recursive: true });
  cpSync(join(REPO, "fixtures/search-queries", name), at);
};

test("the job types are read from search-queries.md in the job-search folder, each time, and none without one", () => {
  expect(readJobTypes(null)).toEqual([]);
  expect(readJobTypes(folder)).toEqual([]);
  place("three-types.md");
  expect(readJobTypes(folder).map((type) => type.name)).toEqual(["Data journalism", "Museum education", "Grant writing"]);
  place("four-types.md");
  expect(readJobTypes(folder)).toHaveLength(4);
  writeFileSync(join(folder, SEARCH_QUERIES), `## Query Categories\n### Priority 1: Data journalism\n${"x".repeat(256 * 1024)}`);
  expect(readJobTypes(folder)).toEqual([]);
});

test("search-queries.md reached through a link or junction is not read, even one that stays inside the folder", () => {
  // Junctions need no privileges on Windows; elsewhere "junction" makes a plain link to a folder.
  mkdirSync(join(folder, "elsewhere/skills/job-scraper"), { recursive: true });
  cpSync(join(REPO, "fixtures/search-queries/four-types.md"), join(folder, "elsewhere/skills/job-scraper/search-queries.md"));
  symlinkSync(join(folder, "elsewhere"), join(folder, ".claude"), "junction");
  expect(readJobTypes(folder)).toEqual([]);
});
