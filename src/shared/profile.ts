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
}

export type LocationRead = SectionRead<ProfileLine & { chip: LocationChip | null }>;

/** pay_targets.json: whole thousands a year. "notPay": not floor, target and optimum, whole and going up. */
export interface PayRead {
  file: string;
  problem: FileProblem | "notPay" | null;
  floor: number | null;
  target: number | null;
  optimum: number | null;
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

/** GET /api/profile: the profile, or why there is none (JOB_SEARCH_DIR unset). */
export interface ProfileAnswer {
  unavailable: string | null;
  profile: Profile | null;
}

/** Where AI Job Search keeps pay, at the top of the job-search folder. */
export const PAY_TARGETS = "pay_targets.json";
/** Where the owner's own documents are, at the top of the job-search folder. */
export const DOCUMENTS = "documents";
/** The largest job-search file JobSleuth reads; a markdown file of profile or search rules is far smaller. */
export const MAX_FILE_BYTES = 256 * 1024;
