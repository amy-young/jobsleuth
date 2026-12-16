import type { Application, IsoDate, Job, Pay } from "../shared/snapshot";
import { descending } from "./compare";
import { ARRANGEMENT_WORDS, arrangementOf } from "./location";
import { rankJobs } from "./rankJobs";
import { TOP_MATCH_RULE, topMatches } from "./topMatch";

// The match list's search, Work style choice, Show buttons (New today, Top matches) and sort, as one plain function the
// screen renders from, with the choices' options, counts and wording.

export type SortKey = "fit" | "pay" | "newest";

/** The sorts the match list offers, in the order the select lists them. Fit is the default. */
export const SORTS: { key: SortKey; label: string }[] = [
  { key: "fit", label: "Fit" },
  { key: "pay", label: "Pay" },
  { key: "newest", label: "Newest" },
];

export type WorkStyle = "any" | "fits" | "remote" | "hybrid" | "onsite";

/**
 * The Work style options, in the order the choice lists them: each one's label, what the no-matches notice says when it
 * is chosen, and the note under the row while it is chosen, when it has one. Any, the default, shows every job and says
 * nothing. The keys are what a saved choice stores, so they stay as they are when the words change.
 */
export const WORK_STYLES: { key: WorkStyle; label: string; phrase: string; note?: string }[] = [
  { key: "any", label: "Any", phrase: "" },
  {
    key: "fits",
    label: "Fits my location rules",
    phrase: "that fit your location rules",
    note: "Jobs that pass your location, office-day and travel rules.",
  },
  { key: "remote", label: ARRANGEMENT_WORDS.remote, phrase: "that are remote" },
  { key: "hybrid", label: ARRANGEMENT_WORDS.hybrid, phrase: "that are hybrid" },
  { key: "onsite", label: ARRANGEMENT_WORDS.onsite, phrase: "that are in office" },
];

/** What the Work style choice says when no job in the snapshot states its work arrangement. */
export const WORK_STYLE_NOTE = "Work style comes from the next time you score new jobs. Jobs scored before then show under Any.";

/** Whether a job shows under a work style: Fits my location rules is a passed location, the others its arrangement. */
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

/**
 * What the muted note under the Work style row says, or null when there is none: the chosen option's note, then
 * WORK_STYLE_NOTE when no job states its arrangement. Each shows once: when the chosen arrangement is one no job
 * states, its sentence moves into the empty list's notice instead (noMatchesText).
 */
export function workStyleNote(filters: MatchFilters, arranged: boolean): string | null {
  const parts = [
    WORK_STYLES.find((w) => w.key === filters.workStyle)?.note,
    !arranged && !seeksMissingArrangement(filters, arranged) ? WORK_STYLE_NOTE : undefined,
  ];
  return parts.filter(Boolean).join(" ") || null;
}

export interface MatchFilters {
  query: string;
  workStyle: WorkStyle;
  /** Show only the jobs new today (isNewToday). */
  newToday: boolean;
  /** Show only the Top matches (RankedJob.top). */
  topOnly: boolean;
  sort: SortKey;
}

export const NO_FILTERS: MatchFilters = { query: "", workStyle: "any", newToday: false, topOnly: false, sort: "fit" };

/** Whether a job is new today: ranked on the snapshot's own day. The header's count and the New today button both use it. */
export function isNewToday(job: Job, today: IsoDate): boolean {
  return job.rankDate === today;
}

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
    newToday: v.newToday === true,
    topOnly: v.topOnly === true,
    sort: SORTS.find((s) => s.key === v.sort)?.key ?? NO_FILTERS.sort,
  };
}

/** A job with its fit rank: its place in the whole snapshot by fit, whatever the search, work style, Show or sort. */
export interface RankedJob {
  job: Job;
  rank: number;
  /** Whether it is a Top match (topMatches, over the whole snapshot), whatever the search, work style, Show or sort. */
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

/**
 * What the match list's search compares: lower case, apostrophes dropped, other punctuation and spaces as one space,
 * + and # kept after a letter or number (C++, C#). Both the typed text and each job field go through it.
 */
function searchText(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/['‘’ʼ]/g, "")
    .replace(/(?:[^\p{L}\p{M}\p{N}+#]|(?<![\p{L}\p{M}\p{N}+#])[+#])+/gu, " ")
    .trim();
}

/**
 * Whether a job's title, company or location contains the query, each field searched on its own after searchText.
 * Missing fields never match; a query with nothing left after searchText keeps every job.
 */
function matcher(query: string): (job: Job) => boolean {
  const needle = searchText(query);
  if (!needle) return () => true;
  return (job) =>
    [job.title, job.company, job.location].some((field) => typeof field === "string" && searchText(field).includes(needle));
}

/** Whether the job states it is worked remotely. */
function isRemote(job: Job): boolean {
  return arrangementOf(job) === "remote";
}

/** What the match list is worked out from: a snapshot's jobs, its own date and its applications (for Top matches). */
export type MatchSource = { jobs: readonly Job[]; today: IsoDate; applications: readonly Application[] };

/** Every job in fit order with its rank and Top match tag, worked out over the whole snapshot. */
function rankAll({ jobs, applications }: MatchSource): RankedJob[] {
  const tops = new Set(topMatches(jobs, applications));
  return rankJobs(jobs).map((job, i) => ({ job, rank: i + 1, top: tops.has(job) }));
}

/** The ranked jobs the search and the work style leave, in fit order. */
function found(snapshot: MatchSource, query: string, workStyle: WorkStyle): RankedJob[] {
  const keep = matcher(query);
  return rankAll(snapshot).filter(({ job }) => keep(job) && fitsWorkStyle(job, workStyle));
}

/**
 * The jobs the match list shows, in the order it shows them, each with its fit rank.
 * Search ignores case, punctuation and extra spaces (searchText); the work style keeps only the jobs fitsWorkStyle allows; New today keeps only
 * the jobs isNewToday allows and Top matches only the Top matches, each narrowing with the rest.
 * Pay sorts by the top of the posted pay, newest by posted date; in every sort, ties keep fit order. Under Fits my
 * location rules with the Fit sort, remote jobs come first, then the rest, each in fit order. Under Top matches with the
 * Fit sort, the cards come in Top match order (topMatches) instead.
 * The rank and the Top match tag are worked out over the whole snapshot before anything is filtered.
 */
export function filterAndSortJobs(snapshot: MatchSource, filters: MatchFilters): RankedJob[] {
  const shown = found(snapshot, filters.query, filters.workStyle).filter(
    ({ job, top }) => (!filters.newToday || isNewToday(job, snapshot.today)) && (!filters.topOnly || top),
  );
  if (filters.sort === "pay") shown.sort((a, b) => descending(payTop(a.job.pay), payTop(b.job.pay)));
  if (filters.sort === "newest") shown.sort((a, b) => descending(postedKey(a.job.postedDate), postedKey(b.job.postedDate)));
  if (filters.sort === "fit" && filters.topOnly) {
    const order = topMatches(snapshot.jobs, snapshot.applications);
    shown.sort((a, b) => order.indexOf(a.job) - order.indexOf(b.job));
  } else if (filters.sort === "fit" && filters.workStyle === "fits") shown.sort((a, b) => Number(isRemote(b.job)) - Number(isRemote(a.job)));
  return shown;
}

/**
 * How many jobs each work style would show under the current search, whatever the Show buttons: with Show on All, the
 * number of cards choosing it shows. New today and Top matches narrow the cards further but not these counts.
 */
export function workStyleCounts(jobs: readonly Job[], query: string): Record<WorkStyle, number> {
  const found = jobs.filter(matcher(query));
  return Object.fromEntries(
    WORK_STYLES.map(({ key }) => [key, found.filter((job) => fitsWorkStyle(job, key)).length]),
  ) as Record<WorkStyle, number>;
}

/**
 * How many jobs each Show button would show under the current search and work style: New today and Top matches each
 * on its own, and All with neither on. Always the number of cards pressing only that button shows.
 */
export function showCounts(
  snapshot: MatchSource,
  query: string,
  workStyle: WorkStyle,
): { all: number; newToday: number; topOnly: number } {
  const list = found(snapshot, query, workStyle);
  return {
    all: list.length,
    newToday: list.filter(({ job }) => isNewToday(job, snapshot.today)).length,
    topOnly: list.filter(({ top }) => top).length,
  };
}

/** Whether the search, the work style or a Show button is narrowing the list. */
export function filtersActive(filters: MatchFilters): boolean {
  return filters.query.trim() !== "" || filters.workStyle !== NO_FILTERS.workStyle || filters.newToday || filters.topOnly;
}

/** What Clear filters leaves: no search, work style Any, Show All, the same sort. */
export function clearMatchFilters(filters: MatchFilters): MatchFilters {
  return { ...NO_FILTERS, sort: filters.sort };
}

/**
 * What the list says when nothing is left to show: names the Show buttons, the search and the work style when they
 * narrow it ("No Top matches new today for “…” that are remote."), or says where work style comes from when the chosen
 * one looks for an arrangement no job states (see hasArrangements). Under Top matches it then says what qualifies.
 */
export function noMatchesText(filters: MatchFilters, arranged = true): string {
  if (seeksMissingArrangement(filters, arranged)) return WORK_STYLE_NOTE;
  if (!filtersActive(filters)) return "No matches in this snapshot.";
  const query = filters.query.trim();
  const parts = [
    filters.topOnly ? "Top matches" : "matches",
    filters.newToday ? "new today" : "",
    query ? `for “${query}”` : "",
    WORK_STYLES.find((w) => w.key === filters.workStyle)?.phrase ?? "",
  ];
  const none = `No ${parts.filter(Boolean).join(" ")}.`;
  return filters.topOnly ? `${none} ${TOP_MATCH_RULE}` : none;
}
