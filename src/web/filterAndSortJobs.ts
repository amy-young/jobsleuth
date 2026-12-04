import type { Job, Pay } from "../shared/snapshot";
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

/** A job with its fit rank: its place in the whole snapshot by fit, whatever the search, toggle or sort. */
export interface RankedJob {
  job: Job;
  rank: number;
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

/** Highest first, missing last. Equal keys compare as 0, so the stable sort keeps fit order. */
function descending<T extends number | string>(a: T | null, b: T | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a > b ? -1 : a < b ? 1 : 0;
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
 */
export function filterAndSortJobs(jobs: readonly Job[], filters: MatchFilters): RankedJob[] {
  const needle = filters.query.trim().toLowerCase();
  const shown = rankJobs(jobs)
    .map((job, i) => ({ job, rank: i + 1 }))
    .filter(({ job }) => matches(job, needle) && !(filters.locationOkOnly && job.locationVerdict === "FLAG"));
  if (filters.sort === "pay") shown.sort((a, b) => descending(payTop(a.job.pay), payTop(b.job.pay)));
  if (filters.sort === "newest") shown.sort((a, b) => descending(postedKey(a.job.postedDate), postedKey(b.job.postedDate)));
  return shown;
}

/** What the list says when nothing is left to show: names the search and the toggle when they are on. */
export function noMatchesText(filters: MatchFilters): string {
  const query = filters.query.trim();
  const parts = [query ? `for “${query}”` : "", filters.locationOkOnly ? "with Location OK only" : ""].filter(Boolean);
  return parts.length ? `No matches ${parts.join(" ")}.` : "No matches in this snapshot.";
}
