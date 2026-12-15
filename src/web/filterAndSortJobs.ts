import type { Job, Pay } from "../shared/snapshot";
import { descending } from "./compare";
import { ARRANGEMENT_WORDS, arrangementOf } from "./location";
import { rankJobs } from "./rankJobs";

// The match list's search, Work style choice and sort, as one plain function the screen renders from, with the
// choice's options, counts and wording.

export type SortKey = "fit" | "pay" | "newest";

/** The sorts the match list offers, in the order the select lists them. Fit is the default. */
export const SORTS: { key: SortKey; label: string }[] = [
  { key: "fit", label: "Fit" },
  { key: "pay", label: "Pay" },
  { key: "newest", label: "Newest" },
];

export type WorkStyle = "any" | "fits" | "remote" | "hybrid" | "onsite";

/**
 * The Work style options, in the order the choice lists them: each one's label, and what the no-matches notice says
 * when it is chosen. Any, the default, shows every job and says nothing.
 */
export const WORK_STYLES: { key: WorkStyle; label: string; phrase: string }[] = [
  { key: "any", label: "Any", phrase: "" },
  { key: "fits", label: "Fits my preferences", phrase: "that fit your preferences" },
  { key: "remote", label: ARRANGEMENT_WORDS.remote, phrase: "that are remote" },
  { key: "hybrid", label: ARRANGEMENT_WORDS.hybrid, phrase: "that are hybrid" },
  { key: "onsite", label: ARRANGEMENT_WORDS.onsite, phrase: "that are in office" },
];

/** What the Work style choice says when no job in the snapshot states its work arrangement. */
export const WORK_STYLE_NOTE = "Work style comes from your next Rank. Jobs ranked before it show under Any.";

/** Whether a job shows under a work style: Fits my preferences is a passed location, the others its arrangement. */
function fitsWorkStyle(job: Job, style: WorkStyle): boolean {
  if (style === "any") return true;
  if (style === "fits") return job.locationVerdict === "PASS";
  return arrangementOf(job) === style;
}

/**
 * Whether any job states its work arrangement (remote, hybrid or onsite), so the arrangement options can find
 * something. A snapshot ranked before AI Job Search exported the field has none, and neither does one where AI Job
 * Search wrote "unstated" on every job.
 */
export function hasArrangements(jobs: readonly Job[]): boolean {
  return jobs.some((job) => arrangementOf(job) !== "unstated");
}

/**
 * Whether the work style looks for an arrangement that no job states (Remote, Hybrid or In office, when hasArrangements
 * is false). The list is then empty, and its notice gives WORK_STYLE_NOTE in place of the note under the controls.
 */
export function seeksMissingArrangement(filters: MatchFilters, arranged: boolean): boolean {
  return !arranged && filters.workStyle !== "any" && filters.workStyle !== "fits";
}

export interface MatchFilters {
  query: string;
  workStyle: WorkStyle;
  sort: SortKey;
}

export const NO_FILTERS: MatchFilters = { query: "", workStyle: "any", sort: "fit" };

/** Any value as a plain record: an object that is not null or an array, else an empty one. */
export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Any stored value as match filters: each field that is not valid falls back to its default. */
export function matchFiltersFrom(value: unknown): MatchFilters {
  const v = asRecord(value);
  return {
    query: typeof v.query === "string" ? v.query : NO_FILTERS.query,
    workStyle: WORK_STYLES.find((w) => w.key === v.workStyle)?.key ?? NO_FILTERS.workStyle,
    sort: SORTS.find((s) => s.key === v.sort)?.key ?? NO_FILTERS.sort,
  };
}

/** How many jobs carry the Top match tag. */
export const TOP_MATCH_COUNT = 5;

/** A job with its fit rank: its place in the whole snapshot by fit, whatever the search, work style or sort. */
export interface RankedJob {
  job: Job;
  rank: number;
  /**
   * Whether it is a Top match: one of the TOP_MATCH_COUNT highest-scored jobs not tracked as an application, in the
   * same fit order as the rank (equal scores keep snapshot order), whatever the search, work style or sort.
   */
  top: boolean;
}

/** The top of the posted pay: the range's maximum, or the single figure. Null when no pay is listed. */
export function payTop(pay: Pay | null): number | null {
  if (!pay) return null;
  const top = pay.single ? pay.min : pay.max;
  return Number.isFinite(top) ? top : null;
}

/** The posted date when it is a YYYY-MM-DD date, which then sorts as text; null otherwise. */
function postedKey(date: string | null): string | null {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}

/** Whether the job's title, company or location contains the query, ignoring case. Missing fields never match. */
function matches(job: Job, needle: string): boolean {
  if (!needle) return true;
  return [job.title, job.company, job.location].some(
    (field) => typeof field === "string" && field.toLowerCase().includes(needle),
  );
}

/**
 * The jobs the match list shows, in the order it shows them, each with its fit rank.
 * Search ignores case and outer spaces; the work style keeps only the jobs fitsWorkStyle allows.
 * Pay sorts by the top of the posted pay, newest by posted date; in every sort, ties keep fit order.
 * The rank and the Top match tag are worked out over the whole snapshot before anything is filtered.
 */
export function filterAndSortJobs(jobs: readonly Job[], filters: MatchFilters): RankedJob[] {
  const needle = filters.query.trim().toLowerCase();
  let tops = 0;
  const shown = rankJobs(jobs)
    .map((job, i) => {
      const top = tops < TOP_MATCH_COUNT && job.score !== null && job.tracked === null;
      if (top) tops++;
      return { job, rank: i + 1, top };
    })
    .filter(({ job }) => matches(job, needle) && fitsWorkStyle(job, filters.workStyle));
  if (filters.sort === "pay") shown.sort((a, b) => descending(payTop(a.job.pay), payTop(b.job.pay)));
  if (filters.sort === "newest") shown.sort((a, b) => descending(postedKey(a.job.postedDate), postedKey(b.job.postedDate)));
  return shown;
}

/** How many jobs each work style would show under the current search: always the number of cards choosing it shows. */
export function workStyleCounts(jobs: readonly Job[], query: string): Record<WorkStyle, number> {
  const needle = query.trim().toLowerCase();
  const found = jobs.filter((job) => matches(job, needle));
  return Object.fromEntries(
    WORK_STYLES.map(({ key }) => [key, found.filter((job) => fitsWorkStyle(job, key)).length]),
  ) as Record<WorkStyle, number>;
}

/** Whether the search or the work style is narrowing the list. */
export function filtersActive(filters: MatchFilters): boolean {
  return filters.query.trim() !== "" || filters.workStyle !== NO_FILTERS.workStyle;
}

/** What Clear filters leaves: no search, work style Any, the same sort. */
export function clearMatchFilters(filters: MatchFilters): MatchFilters {
  return { ...NO_FILTERS, sort: filters.sort };
}

/**
 * What the list says when nothing is left to show: names the search and the work style when they narrow it, or says
 * where work style comes from when the chosen one looks for an arrangement no job states (see hasArrangements).
 */
export function noMatchesText(filters: MatchFilters, arranged = true): string {
  if (seeksMissingArrangement(filters, arranged)) return WORK_STYLE_NOTE;
  if (!filtersActive(filters)) return "No matches in this snapshot.";
  const query = filters.query.trim();
  const parts = [query ? `for “${query}”` : "", WORK_STYLES.find((w) => w.key === filters.workStyle)?.phrase ?? ""].filter(Boolean);
  return `No matches ${parts.join(" ")}.`;
}
