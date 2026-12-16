import type { Application, Id } from "../shared/snapshot";
import { ascending, descending } from "./compare";
import { asRecord } from "./filterAndSortJobs";

// The applications screen's search and sort, as one plain function the screen renders from.

export type AppSortKey = "recent" | "deadline" | "fit";

/** The sorts the applications screen offers, in the order the select lists them. Most recent is the default. */
export const APP_SORTS: { key: AppSortKey; label: string }[] = [
  { key: "recent", label: "Most recent" },
  { key: "deadline", label: "Deadline soonest" },
  { key: "fit", label: "Reviewed fit" },
];

export interface AppFilters {
  query: string;
  sort: AppSortKey;
}

export const NO_APP_FILTERS: AppFilters = { query: "", sort: "recent" };

/** Any stored value as applications filters: each field that is not valid falls back to its default. */
export function appFiltersFrom(value: unknown): AppFilters {
  const v = asRecord(value);
  return {
    query: typeof v.query === "string" ? v.query : NO_APP_FILTERS.query,
    sort: APP_SORTS.find((s) => s.key === v.sort)?.key ?? NO_APP_FILTERS.sort,
  };
}

/**
 * The applications the screen shows, in the order it shows them.
 * Search matches the company or role, ignoring case and outer spaces. Most recent sorts by the application's date,
 * deadline soonest by its deadline, reviewed fit by its fit; missing values go last and ties keep snapshot order.
 * Dates are YYYY-MM-DD (the schema check holds them to it), so they sort as text.
 * The application with the id `keep` (the one the screen was opened at) is shown whatever the search, in its sorted place.
 */
export function filterAndSortApplications(apps: readonly Application[], filters: AppFilters, keep: Id | null = null): Application[] {
  const needle = filters.query.trim().toLowerCase();
  const shown = apps.filter((app) => app.id === keep || [app.company, app.role].some((field) => field.toLowerCase().includes(needle)));
  if (filters.sort === "recent") shown.sort((a, b) => descending(a.date, b.date));
  if (filters.sort === "deadline") shown.sort((a, b) => ascending(a.deadline, b.deadline));
  if (filters.sort === "fit") shown.sort((a, b) => descending(a.fit, b.fit));
  return shown;
}

/** What the screen says when a search leaves no applications to show. */
export function noApplicationsMatchText(filters: AppFilters): string {
  return `No applications for “${filters.query.trim()}”.`;
}
