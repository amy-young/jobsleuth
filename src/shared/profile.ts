import type { RulePlace } from "./run";

// What My profile shows: the job-search folder as it is now, read by src/server/profile.ts and answered by GET
// /api/profile. Every string is the files' own text, shown on the page as text, never markup.

/** Why a job-search file wasn't read: not there, not a regular file really inside the folder, or too large. */
export type FileProblem = "missing" | "notReadable" | "tooLarge";

/** What a location line says about itself, only when its own label says so plainly. */
export type LocationChip = "fits" | "depends" | "ruledOut";

/** What a profile part is used for. Headlines and writing style are used for applications only. */
export type UsedFor = "scoresAndApplications" | "applicationsOnly";

/** One list item of a section, as written (only its list marker taken off), and whether it still holds setup's template text. */
export interface ProfileLine {
  text: string;
  template: boolean;
}

/**
 * One section of a file, by its heading: its list items (`- `, `* ` or `1. `), which are its entries, and its other
 * non-blank lines, such as AI Job Search's instruction sentence, as written; or why there are none.
 */
export interface SectionRead<Line extends ProfileLine = ProfileLine> {
  file: string;
  /** The section's name, for the page's messages, such as "Location Filter". */
  heading: string;
  /** "noSection": the file has no such heading, or has it more than once. */
  problem: FileProblem | "noSection" | null;
  template: boolean;
  /** The section's lines that aren't list items, trimmed, in order. */
  notes: string[];
  lines: Line[];
  /** The version of its file as read (readFolderRaw), which a save sends back; null when the section wasn't found. */
  version: string | null;
}

export type LocationRead = SectionRead<ProfileLine & { chip: LocationChip | null }>;

/** pay_targets.json: whole thousands a year. "notPay": not floor, target and optimum as payProblem has them. */
export interface PayRead {
  file: string;
  problem: FileProblem | "notPay" | null;
  floor: number | null;
  target: number | null;
  optimum: number | null;
  /** The file's version as read (readFolderRaw), which a save sends back; null when it wasn't read as pay. */
  version: string | null;
}

/**
 * What's wrong with pay as floor, target and optimum, in the words the page shows; null when it is good. AI Job
 * Search's rule (PRD-release-3.md): whole thousands a year, 0 < floor <= target <= optimum. A number or the digits
 * typed, at most four. The one rule of what pay is, for reading pay_targets.json and for saving it.
 */
export function payProblem(fields: unknown[]): string | null {
  const whole = (n: unknown) => (typeof n === "number" && Number.isInteger(n) && n > 0 && n < 10_000) || (typeof n === "string" && /^\d{1,4}$/.test(n) && Number(n) > 0);
  if (!fields.every(whole)) return "Use whole thousands, such as 90.";
  const n = fields.map(Number);
  return n.every((x, i) => i === 0 || n[i - 1]! <= x) ? null : "Minimum, target and ideal need to go from lowest to highest.";
}

/** PUT /api/profile/pay: the three figures as typed, and the version of pay_targets.json the page read. */
export interface PaySave {
  floor: string;
  target: string;
  optimum: string;
  version: string;
}

/** The sections of search-queries.md My profile changes, by their Profile and RULE_PLACES key: the one list of them. */
export const AVOID_LISTS = ["skip", "rolesAndPay"] as const;
export type AvoidList = (typeof AVOID_LISTS)[number];

/** The most characters an entry added to an avoid list may have. */
export const MAX_ENTRY = 200;

/**
 * PUT /api/profile/avoid: one list's change, against the version of search-queries.md the page read: an entry to add,
 * as typed, or the place of one to remove among the entries the page shows (SectionRead.lines). Exactly one of the two.
 */
export interface AvoidSave {
  list: AvoidList;
  version: string;
  add?: string;
  remove?: number;
}

/** A save's answer (PUT /api/profile/pay or /avoid): the profile as the folder holds it now, and whether it saved or why not. */
export interface ProfileSaved extends ProfileAnswer {
  saved: boolean;
  problem: string | null;
}

/** The job types Find jobs searches, by name (parseJobTypes). */
export interface CareerAreas {
  file: string;
  problem: FileProblem | "noSection" | null;
  template: boolean;
  names: string[];
}

/** One `##` part of a profile file, its body as written. */
export interface ProfilePart {
  heading: string;
  text: string;
  usedFor: UsedFor;
  template: boolean;
}

export interface ProfileFileRead {
  file: string;
  problem: FileProblem | null;
  parts: ProfilePart[];
}

/** The files in documents/, by name only: the path below documents/ with `/`, and when each last changed (ISO). */
export interface DocumentsRead {
  problem: "missing" | "notReadable" | null;
  files: { name: string; modified: string }[];
}

export interface Profile {
  pay: PayRead;
  location: LocationRead;
  careerAreas: CareerAreas;
  skip: SectionRead;
  rolesAndPay: SectionRead;
  profile: ProfileFileRead[];
  documents: DocumentsRead;
}

/** The keys AI Job Search reads pay from in pay_targets.json, in the order the page names them: Minimum, Target and Ideal. */
export const PAY_KEYS = ["floor", "target", "optimum"] as const;
export type PayKey = (typeof PAY_KEYS)[number];

/**
 * The pay a save replaced that the rules still write (payRules.ts' payBehind): each figure still there, as it was and
 * as pay_targets.json has it now, in thousands; each line holding one, by its place, file and 1-based number, as
 * written; when the save that left them was (a toISOString() string); and whether the owner chose Not now.
 */
export interface PayBehind {
  figures: { key: PayKey; was: number; now: number }[];
  lines: { place: RulePlace; file: string; line: number; text: string }[];
  savedAt: string;

  quiet: boolean;
}

/**
 * GET /api/profile: the profile, or why there is none (JOB_SEARCH_DIR unset); and the pay the rules still write from
 * before the latest pay save, null when there is none left to update.
 */
export interface ProfileAnswer {
  unavailable: string | null;
  profile: Profile | null;
  payBehind: PayBehind | null;
}

/** Where AI Job Search keeps pay, at the top of the job-search folder. */
export const PAY_TARGETS = "pay_targets.json";
/** Where the owner's own documents are, at the top of the job-search folder. */
export const DOCUMENTS = "documents";
/** The largest job-search file JobSleuth reads; a markdown file of profile or search rules is far smaller. */
export const MAX_FILE_BYTES = 256 * 1024;
