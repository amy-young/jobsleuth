import { lstatSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  type CareerAreas,
  DOCUMENTS,
  type DocumentsRead,
  type LocationChip,
  type LocationRead,
  PAY_TARGETS,
  type PayRead,
  type Profile,
  type ProfileFileRead,
  type ProfileLine,
  type SectionRead,
  type UsedFor,
} from "../shared/profile";
import type { RulePlace } from "../shared/run";
import { parseJobTypes, QUERY_CATEGORIES } from "./jobTypes";
import { BEHAVIORAL_PROFILE, CANDIDATE_PROFILE, caseless, findSection, locate, readFolderFile, RULE_PLACES, SEARCH_QUERIES, sectionsOf, WRITING_STYLE } from "./runPolicy";

// What My profile shows: the job-search folder as it is now, read each time. Read-only: nothing in this file writes,
// and every file is read through readFolderFile's guard. The files' own words are passed on as they are; the only rules
// of its own are which location line gets a chip (locationChip), what is setup's template text (TEMPLATE_TEXT) and what
// each profile part is used for (usedFor).

/**
 * Setup's template text, such as `[YOUR_CITY]`, `[AWARD]` or `[1-2 SENTENCE_SUMMARY]`: square brackets around capitals,
 * digits, spaces, `_` and `-`, with two capitals in a row. Not a Markdown link, `[x]` or ordinary words.
 */
export const TEMPLATE_TEXT = /\[(?=[^\]]*[A-Z]{2})[A-Z0-9 _-]+\](?!\()/;

/**
 * The words a location line's own label starts with for each chip, checked in this order, so "Not acceptable" is
 * ruled out, never fits. A word elsewhere in the line never counts.
 */
const CHIP_WORDS: [LocationChip, string[]][] = [
  ["ruledOut", ["too far", "ruled out", "not acceptable", "excluded", "exclude"]],
  ["depends", ["borderline", "depends", "case by case"]],
  ["fits", ["fits", "acceptable"]],
];

/** A condition after a chip word, which makes a fits or ruled-out label say "it depends" without saying so plainly. */
const CONDITION = /\b(?:if|only|unless|when|but|except)\b/;

/**
 * The chip a location line gets: only when a label of its own, a closing `( … )` or an opening `Label:` or `Label -`,
 * starts with one of CHIP_WORDS, and its labels don't say different things. A fits or ruled-out label with a condition
 * after it ("acceptable if hybrid") gives the line none. Null otherwise: never a guess.
 */
export function locationChip(line: string): LocationChip | null {
  const plain = line.replaceAll("**", "").replaceAll("__", "").trim();
  const labels = [/\(([^()]*)\)$/.exec(plain)?.[1], /^([^:()]{1,40}?)\s*(?::|\s[-–—])\s/.exec(plain)?.[1]];
  const said = labels.flatMap((label) => (label === undefined ? [] : [chipOf(label.trim().toLowerCase())])).filter((chip) => chip !== null);
  const chips = new Set(said);
  return chips.size === 1 && !chips.has("conditional") ? (said[0] as LocationChip) : null;
}

function chipOf(label: string): LocationChip | "conditional" | null {
  const chip = CHIP_WORDS.find(([, words]) => words.some((word) => label === word || (label.startsWith(word) && !/[a-z]/.test(label[word.length]!))))?.[0] ?? null;
  return chip !== null && chip !== "depends" && CONDITION.test(label) ? "conditional" : chip;
}

/** The profile files My profile shows, part by part. */
export const PROFILE_PART_FILES = [CANDIDATE_PROFILE, BEHAVIORAL_PROFILE, WRITING_STYLE];

/** What a profile part is used for: writing style and headlines for applications only, the rest for scores too. */
export const usedFor = (file: string, heading: string): UsedFor => (file === WRITING_STYLE || /headline/i.test(heading) ? "applicationsOnly" : "scoresAndApplications");

/** The section's name the page uses in its messages, by RULE_PLACES key. */
const SECTION_NAMES: Record<"skip" | "rolesAndPay" | "locationFilter", string> = {
  skip: "Companies to skip",
  rolesAndPay: "Roles and pay to avoid",
  locationFilter: "Location Filter",
};

/** Everything My profile shows, from `folder` as it is now. Each part is read on its own, so one problem never hides the rest. */
export function readProfile(folder: string): Profile {
  const queries = readFolderFile(folder, SEARCH_QUERIES);
  const location = readSection(queries, "locationFilter");
  return {
    pay: readPay(folder),
    location: { ...location, lines: location.lines.map((line) => ({ ...line, chip: locationChip(line.text) })) } satisfies LocationRead,
    careerAreas: readCareerAreas(queries),
    skip: readSection(queries, "skip"),
    rolesAndPay: readSection(queries, "rolesAndPay"),
    profile: PROFILE_PART_FILES.map((file) => readProfileFile(folder, file)),
    documents: readDocuments(folder),
  };
}

type Read = ReturnType<typeof readFolderFile>;

function readPay(folder: string): PayRead {
  const none = { file: PAY_TARGETS, floor: null, target: null, optimum: null };
  const read = readFolderFile(folder, PAY_TARGETS);
  if ("problem" in read) return { ...none, problem: read.problem };
  let pay: unknown;
  try {
    pay = JSON.parse(read.text);
  } catch {
    return { ...none, problem: "notPay" };
  }
  const { floor, target, optimum } = (pay ?? {}) as Record<string, unknown>;
  // AI Job Search's rule (PRD-release-3.md): whole thousands a year, 0 < floor <= target <= optimum.
  const whole = (n: unknown): n is number => Number.isInteger(n);
  if (!whole(floor) || !whole(target) || !whole(optimum) || !(0 < floor && floor <= target && target <= optimum)) return { ...none, problem: "notPay" };
  return { file: PAY_TARGETS, problem: null, floor, target, optimum };
}

/** A section's non-blank lines, trimmed, with a leading `- `, `* ` or `1. ` list marker taken off and nothing else changed. */
const linesOf = (body: string): ProfileLine[] =>
  body
    .split("\n")
    .map((line) => line.trim().replace(/^(?:[-*]|\d+\.)\s+/, ""))
    .filter((line) => line !== "")
    .map((text) => ({ text, template: TEMPLATE_TEXT.test(text) }));

function readSection(queries: Read, place: keyof typeof SECTION_NAMES & RulePlace): SectionRead {
  const { file, heading } = RULE_PLACES[place];
  const none = { file, heading: SECTION_NAMES[place], template: false, lines: [] };
  if ("problem" in queries) return { ...none, problem: queries.problem };
  const section = findSection(queries.text, heading);
  if (!section) return { ...none, problem: "noSection" };
  const lines = linesOf(queries.text.slice(section.bodyStart, section.end));
  return { ...none, problem: null, template: lines.some((line) => line.template), lines };
}

function readCareerAreas(queries: Read): CareerAreas {
  const none = { file: SEARCH_QUERIES, template: false, names: [] };
  if ("problem" in queries) return { ...none, problem: queries.problem };
  const section = findSection(queries.text, QUERY_CATEGORIES);
  if (!section) return { ...none, problem: "noSection" };
  // parseJobTypes leaves out names setup hasn't filled in; the template flag is how the page says so.
  const template = TEMPLATE_TEXT.test(queries.text.slice(section.bodyStart, section.end));
  return { ...none, problem: null, template, names: parseJobTypes(queries.text).map(({ name }) => name) };
}

function readProfileFile(folder: string, file: string): ProfileFileRead {
  const read = readFolderFile(folder, file);
  if ("problem" in read) return { file, problem: read.problem, parts: [] };
  const parts = sectionsOf(read.text).map(({ heading, body }) => ({ heading, text: body, usedFor: usedFor(file, heading), template: TEMPLATE_TEXT.test(body) }));
  return { file, problem: null, parts };
}

/**
 * The documents in documents/, by name only, nothing opened: regular files straight inside it or one folder down
 * (`documents/<slot>/<file>`), sorted by name. Links, junctions, names starting with
 * `.` (setup keeps a `.gitkeep` in each slot) and anything deeper are left out. documents/ itself must be a folder
 * really there, with no link or junction on the way.
 */
function readDocuments(folder: string): DocumentsRead {
  const none = { files: [] };
  const at = locate(DOCUMENTS, folder, folder);
  if (!at || at.rel !== caseless(DOCUMENTS)) return { ...none, problem: "notReadable" };
  const stat = statSync(at.real, { throwIfNoEntry: false });
  if (!stat) return { ...none, problem: "missing" };
  if (!stat.isDirectory()) return { ...none, problem: "notReadable" };
  const found: { name: string; modified: string }[] = [];
  const walk = (dir: string, prefix: string, depth: number) => {
    for (const name of readdirSync(dir)) {
      if (name.startsWith(".")) continue;
      const entry = lstatSync(join(dir, name), { throwIfNoEntry: false });
      if (!entry || entry.isSymbolicLink()) continue;
      if (entry.isFile()) found.push({ name: prefix + name, modified: entry.mtime.toISOString() });
      else if (entry.isDirectory() && depth === 0) walk(join(dir, name), `${prefix}${name}/`, 1);
    }
  };
  try {
    walk(at.real, "", 0);
  } catch (err) {
    console.error(`JobSleuth couldn't list ${at.real}:`, err);
    return { ...none, problem: "notReadable" };
  }
  found.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { problem: null, files: found };
}
