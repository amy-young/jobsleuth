import type { Application, Company, Job, Snapshot } from "../shared/snapshot";
import { rankJobs } from "./rankJobs";
import { BENEFIT_ROWS } from "./researchText";

// The reports screen's keyword search: what a question that names no report finds in the snapshot's research, job
// matches and applications. Matching is plain and ignores case: a field matches when the question, trimmed, starts at
// the beginning of a word in it, as the report keywords match whole words, so "ai" finds "AI tooling" but not "paid".
// The labels here are UI wording; every text is the snapshot's own string, shown by the screen as React text.

export type SearchKind = "research" | "jobs" | "applications";

/** One searched field: what it is, in words, and the snapshot's text as given. */
export interface SearchField {
  label: string;
  text: string;
}

/** One record that matched: what the record is, and only its fields that matched. */
export interface SearchHit {
  label: string;
  fields: SearchField[];
}

export interface SearchGroup {
  kind: SearchKind;
  heading: string;
  hits: SearchHit[];
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Whether the needle (already lower case) occurs in the text at the start of a word, ignoring case. */
function startsAWordIn(text: string, needle: string): boolean {
  const hay = text.toLowerCase();
  for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + 1))
    if (at === 0 || !WORD_CHAR.test(hay[at - 1]!)) return true;
  return false;
}

const field = (label: string, text: string | null | undefined): SearchField[] => (text ? [{ label, text }] : []);
const each = (label: string, texts: string[]): SearchField[] => texts.flatMap((t) => field(label, t));

function researchFields(c: Company): SearchField[] {
  return [
    ...field("Company", c.company),
    ...c.sources.flatMap((s) => [...field("Source", s.name), ...field("Source notes", s.notes)]),
    ...field("Network note", c.networkNote),
    ...(c.benefits === null
      ? []
      : [
          ...field("Benefit notes", c.benefits.notes),
          ...BENEFIT_ROWS.flatMap((row) => field(row.label, c.benefits!.items[row.key].value)),
          ...each("Ask the recruiter", c.benefits.askRecruiter),
        ]),
  ];
}

function jobFields(j: Job): SearchField[] {
  return [
    ...field("Title", j.title),
    ...field("Company", j.company),
    ...field("Location", j.location),
    ...field("Fit verdict", j.verdict),
    ...field("Portal", j.portal),
    ...each("Strength", j.strengths),
    ...each("Gap", j.gaps),
    ...field("Location flag", j.locationFlag?.reason),
    ...field("Language note", j.languageFlag?.note),
  ];
}

function applicationFields(a: Application): SearchField[] {
  return [
    ...field("Role", a.role),
    ...field("Company", a.company),
    ...field("Sector", a.sector),
    ...field("Role type", a.roleType),
    ...field("Channel", a.channel),
    ...field("Status", a.status),
    ...field("Contact", a.contact),
    ...field("Notes", a.notes),
  ];
}

/** Each kind the search covers, in the order its group shows: its heading, its records and how each is searched. */
const KINDS = [
  {
    kind: "research",
    heading: "Research",
    records: (s: Snapshot) => s.research.map((c) => ({ label: c.company, fields: researchFields(c) })),
  },
  {
    kind: "jobs",
    heading: "Job matches",
    records: (s: Snapshot) => rankJobs(s.jobs).map((j) => ({ label: `${j.title} · ${j.company}`, fields: jobFields(j) })),
  },
  {
    kind: "applications",
    heading: "Applications",
    records: (s: Snapshot) => s.applications.map((a) => ({ label: `${a.role} · ${a.company}`, fields: applicationFields(a) })),
  },
] satisfies { kind: SearchKind; heading: string; records: (s: Snapshot) => SearchHit[] }[];

/**
 * The records with a field where the question starts a word, ignoring case and outer spaces, grouped by kind (research, job
 * matches in fit order, applications); each hit keeps only the fields that matched. Kinds with no hits are left out,
 * so a blank question or one found nowhere gives [].
 */
export function keywordSearch(snapshot: Snapshot, query: string): SearchGroup[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return [];
  return KINDS.map(({ kind, heading, records }) => ({
    kind,
    heading,
    hits: records(snapshot)
      .map((r) => ({ label: r.label, fields: r.fields.filter((f) => startsAWordIn(f.text, needle)) }))
      .filter((r) => r.fields.length > 0),
  })).filter((g) => g.hits.length > 0);
}

/** The heading over the search results. */
export function searchHeading(query: string): string {
  return `Results for “${query.trim()}”`;
}
