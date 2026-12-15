import type { Job, Pay } from "../shared/snapshot";
import { descending } from "./compare";
import { rankJobs } from "./rankJobs";

// The match list's search, "Location OK only" toggle and sort, as one plain function the screen renders from.

export type SortKey = "fit" | "pay" | "newest";

/** The sorts the match list offers, in the order the select lists them. Fit is the default. */
export const SORTS: { key: SortKey; label: string }[] = [
  { key: "fit", label: "Fit" },
  { key: "pay", label: "Pay" },
  { key: "newest", label: "Newest" },
];

export interface MatchFilters {
  query: string;
  locationOkOnly: boolean;
  sort: SortKey;
}

export const NO_FILTERS: MatchFilters = { query: "", locationOkOnly: false, sort: "fit" };

/** Any value as a plain record: an object that is not null or an array, else an empty one. */
export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Any stored value as match filters: each field that is not valid falls back to its default. */
export function matchFiltersFrom(value: unknown): MatchFilters {
  const v = asRecord(value);
  return {
    query: typeof v.query === "string" ? v.query : NO_FILTERS.query,
    locationOkOnly: typeof v.locationOkOnly === "boolean" ? v.locationOkOnly : NO_FILTERS.locationOkOnly,
    sort: SORTS.find((s) => s.key === v.sort)?.key ?? NO_FILTERS.sort,
  };
}

/** How many jobs carry the Top match tag. */
export const TOP_MATCH_COUNT = 5;

/** A job with its fit rank: its place in the whole snapshot by fit, whatever the search, toggle or sort. */
export interface RankedJob {
  job: Job;
  rank: number;
  /**
   * Whether it is a Top match: one of the TOP_MATCH_COUNT highest-scored jobs not tracked as an application, in the
   * same fit order as the rank (equal scores keep snapshot order), whatever the search, toggle or sort.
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
 * Search ignores case and outer spaces. The toggle hides only flagged locations; unchecked ones stay.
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
    .filter(({ job }) => matches(job, needle) && !(filters.locationOkOnly && job.locationVerdict === "FLAG"));
  if (filters.sort === "pay") shown.sort((a, b) => descending(payTop(a.job.pay), payTop(b.job.pay)));
  if (filters.sort === "newest") shown.sort((a, b) => descending(postedKey(a.job.postedDate), postedKey(b.job.postedDate)));
  return shown;
}

/** Whether the search or the toggle is narrowing the list. */
export function filtersActive(filters: MatchFilters): boolean {
  return filters.query.trim() !== "" || filters.locationOkOnly;
}

/** What Clear filters leaves: no search, the toggle off, the same sort. */
export function clearMatchFilters(filters: MatchFilters): MatchFilters {
  return { ...NO_FILTERS, sort: filters.sort };
}

/** What the list says when nothing is left to show: names the search and the toggle when they are on. */
export function noMatchesText(filters: MatchFilters): string {
  if (!filtersActive(filters)) return "No matches in this snapshot.";
  const query = filters.query.trim();
  const parts = [query ? `for “${query}”` : "", filters.locationOkOnly ? "with Location OK only" : ""].filter(Boolean);
  return `No matches ${parts.join(" ")}.`;
}
