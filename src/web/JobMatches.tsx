import { type MutableRefObject, type RefObject, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { HIDE_REASONS, type HiddenJob } from "../shared/hidden";
import type { PastRun } from "../shared/run";
import { type Id, type LoadedSnapshot, waitingToScore } from "../shared/snapshot";
import {
  clearMatchFilters,
  filterAndSortJobs,
  filtersActive,
  hasArrangements,
  type MatchFilters,
  NO_FILTERS,
  noMatchesText,
  showCounts,
  SORTS,
  type SortKey,
  WORK_STYLES,
  workStyleCounts,
  workStyleNote,
} from "./filterAndSortJobs";
import { putBack } from "./hiddenClient";
import { afterPutBackFocus, HIDDEN_JOBS, hiddenJobsLink, hiddenName, hiddenWhen, PUT_BACK, putBackNotice, whyLine } from "./hiddenText";
import { ClosedCheck } from "./ClosedCheck";
import { type Cards, focusTarget, MatchCards, type Opener } from "./MatchCards";
import { NoMatchNotice } from "./NoMatchNotice";
import { PostingCheck } from "./PostingCheck";
import { fetchPastRun } from "./runClient";
import { ALL_JOBS, fromRunText, JOB_GONE, notListedText, RUN_GONE } from "./runText";
import { screenHref } from "./screens";
import { useSnapshotChange } from "./snapshotChange";

/** The Score jobs run Job matches shows the jobs of: still being read, found, not among Activity's runs, or unreadable. */
export type RunLookup = "loading" | { run: PastRun | null } | { problem: string };

/** The run, when it is one that scored jobs; else null. */
export const scoredRun = (run: PastRun | null): PastRun | null => (run?.changes?.kind === "scored" ? run : null);

/**
 * The Score jobs run a "#jobs/run/<id>" route names, read by its id from the history (GET /api/run/history/:id), so a
 * run from any page of Activity opens: scoredRun's; null when the route names no run. Read again when the route names
 * another.
 */
export function useScoredRun(id: string | null): RunLookup | null {
  const [found, setFound] = useState<{ id: string; lookup: RunLookup } | null>(null);
  useEffect(() => {
    if (id === null) return;
    let current = true;
    fetchPastRun(id).then(
      (run) => current && setFound({ id, lookup: { run: scoredRun(run) } }),
      (err: Error) => current && setFound({ id, lookup: { problem: err.message } }),
    );
    return () => {
      current = false;
    };
  }, [id]);
  if (id === null) return null;
  return found?.id === id ? found.lookup : "loading";
}

/**
 * Over the jobs one Score jobs run scored, in place of the search and sorts: which run they are from, how many of them
 * aren't shown (gone from the snapshot or hidden since), and Show all jobs; or why they can't be shown. Hook-free.
 */
export function FromRun({ lookup, shown, allRef }: { lookup: RunLookup; shown: number; allRef?: RefObject<HTMLAnchorElement> }) {
  const all = (
    <a ref={allRef} className="link" href={screenHref("jobs")}>
      {ALL_JOBS}
    </a>
  );
  if (lookup === "loading") return <p>Loading…</p>;
  if ("problem" in lookup || lookup.run === null) {
    return (
      <div className="fromrun">
        <p className="notice" role={"problem" in lookup ? "alert" : undefined}>
          {"problem" in lookup ? `The run history couldn't be read. ${lookup.problem}` : RUN_GONE}
        </p>
        {all}
      </div>
    );
  }
  const { run } = lookup;
  const total = run.changes?.kind === "scored" ? run.changes.jobs.length : 0;
  return (
    <div className="fromrun">
      <p>
        {fromRunText(run, total)}
        {total > shown && ` ${notListedText(total - shown)}`}
      </p>
      {all}
    </div>
  );
}

/** The jobs a run scored that are on Job matches now: every match filter off, so each keeps its fit rank, Top match tag and fit order. */
function runJobs(snapshot: LoadedSnapshot["snapshot"], lookup: RunLookup) {
  if (lookup === "loading" || "problem" in lookup || lookup.run?.changes?.kind !== "scored") return [];
  const ids = new Set(lookup.run.changes.jobs);
  return filterAndSortJobs(snapshot, NO_FILTERS).filter(({ job }) => ids.has(job.id));
}

/** What the list says when it is empty: with Clear filters when the search, work style or Show emptied it. Hook-free. */
export function NoMatches({
  filters,
  arranged,
  onFiltersChange,
  searchRef,
}: {
  filters: MatchFilters;
  /** Whether any job states its work arrangement (hasArrangements). */
  arranged: boolean;
  onFiltersChange: (next: MatchFilters) => void;
  searchRef: RefObject<HTMLInputElement>;
}) {
  if (!filtersActive(filters)) {
    return (
      <p className="notice" role="status">
        {noMatchesText(filters, arranged)}
      </p>
    );
  }
  return (
    <NoMatchNotice
      text={noMatchesText(filters, arranged)}
      label="Clear filters"
      onClear={() => onFiltersChange(clearMatchFilters(filters))}
      searchRef={searchRef}
    />
  );
}

/**
 * The Show row: All, New today and Top matches as toggle buttons with their counts (showCounts). New today and Top
 * matches each toggle their own flag; All turns both off and is pressed when neither is on. Hook-free.
 */
export function ShowRow({
  filters,
  counts,
  onFiltersChange,
}: {
  filters: MatchFilters;
  counts: ReturnType<typeof showCounts>;
  onFiltersChange: (next: MatchFilters) => void;
}) {
  const set = (change: Partial<MatchFilters>) => onFiltersChange({ ...filters, ...change });
  return (
    <div className="show" role="group" aria-label="Show">
      <button
        type="button"
        aria-pressed={!filters.newToday && !filters.topOnly}
        onClick={() => set({ newToday: false, topOnly: false })}
      >
        All <span className="count">{counts.all}</span>
      </button>
      <button type="button" aria-pressed={filters.newToday} onClick={() => set({ newToday: !filters.newToday })}>
        New today <span className="count">{counts.newToday}</span>
      </button>
      <button type="button" aria-pressed={filters.topOnly} onClick={() => set({ topOnly: !filters.topOnly })}>
        Top matches <span className="count">{counts.topOnly}</span>
      </button>
    </div>
  );
}

// The job matches screen: first, when some postings still need the hidden-text check, a notice saying how many
// (UncheckedPostings, counted over every visible job so a search never changes it), with Check them now under it
// (PostingCheck), whose ending stays until it is closed, even once none need a check; then Check for closed jobs
// (ClosedCheck), which moves the jobs whose postings say they have closed to Hidden jobs; then a search box, a Work style
// choice, a sort and a row of Show buttons above the snapshot's jobs, one card each, with the location line and its chip
// under the title. Each card keeps its fit rank and Top match tag
// whatever the search, work style, Show or sort. The Show row (role=group, "Show") is All, New today and Top matches as
// aria-pressed toggle buttons, each with how many jobs pressing only it shows under the search and work style: New today
// and Top matches each narrow the list and combine, and All turns both off.
// Work style is a group of native radios, so the arrow keys move through it and one option is always chosen; each option
// shows how many jobs it would show under the search with Show on All, and a snapshot where no job states its
// arrangement says, once, where work style comes from. The search, work style, Show and sort are one MatchFilters value owned by the screen
// above (SnapshotScreen), so they outlive a visit to another screen. A search, work style or Show that leaves nothing
// offers Clear filters (NoMatchNotice), which empties the search, sets work style back to Any and Show to All, keeps the
// sort and focuses the search box. Every snapshot string is React text. The frame around it names the screen, sums up
// its jobs and holds the run buttons. The cards and their details dialog are MatchCards; closing the dialog puts focus
// back on the card for that job, or on the search box when a search has since hidden it.
// Under the cards, when any job is hidden, "Hidden jobs (N)" opens the list of them (HiddenJobs).
// Opened from a Score jobs run (See the N jobs on Activity, `fromRun`), the cards are exactly the jobs it scored that are
// on Job matches now, and FromRun takes the place of the search, work style, sort and Show row, which keep their values.
// Opened at one job (Open the job, after Add a job, `openJob`), its details open once, through the cards' opener, and
// closing them puts focus on its card, or on the fallback when none shows it; a job not among the visible jobs gets a
// plain line instead.
export function JobMatches({
  snapshot,
  hidden = [],
  postingChecks = [],
  filters,
  onFiltersChange,
  fromRun = null,
  openJob = null,
}: LoadedSnapshot & { filters: MatchFilters; onFiltersChange: (next: MatchFilters) => void; fromRun?: RunLookup | null; openJob?: Id | null }) {
  const searchRef = useRef<HTMLInputElement>(null);
  const allRef = useRef<HTMLAnchorElement>(null);
  // Where focus goes when what had it goes: the search box, or over a run's jobs, Show all jobs.
  const fallback = fromRun ? allRef : searchRef;
  const cards: Cards = useRef(new Map());
  const opener: Opener = useRef(null);
  const set = (change: Partial<MatchFilters>) => onFiltersChange({ ...filters, ...change });
  const opening = openJob === null ? undefined : snapshot.jobs.find(({ id }) => id === openJob);
  useEffect(() => {
    if (!opening) return;
    const from = focusTarget<HTMLElement>(cards.current, opening.id, fallback.current);
    // After the effects, since opening the dialog renders its content at once (flushSync).
    if (from) queueMicrotask(() => opener.current?.(opening, from));
    // Once for each job the route names, once it is there, and not again when the snapshot is fetched again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openJob, opening?.id]);

  const shown = fromRun ? runJobs(snapshot, fromRun) : filterAndSortJobs(snapshot, filters);
  const counts = workStyleCounts(snapshot.jobs, filters.query);
  const arranged = hasArrangements(snapshot.jobs);
  const note = workStyleNote(filters, arranged);

  return (
    <>
      <PostingCheck jobs={snapshot.jobs} onOpen={(job, from) => opener.current?.(job, from)} fallbackFocus={fallback} />
      <ClosedCheck jobs={snapshot.jobs} onOpen={(job, from) => opener.current?.(job, from)} />
      {openJob !== null && !opening && <p className="notice">{JOB_GONE}</p>}
      {fromRun && <FromRun lookup={fromRun} shown={shown.length} allRef={allRef} />}
      {!fromRun && (
        <div className="controls">
          <label className="search">
            <span>Filter this list</span>
            <input
              ref={searchRef}
              type="search"
              placeholder="Job title, company or location"
              value={filters.query}
              onChange={(e) => set({ query: e.target.value })}
              autoComplete="off"
            />
          </label>
          <fieldset className="workstyle" aria-describedby={note ? "workstyle-note" : undefined}>
            <legend>Work style</legend>
            {WORK_STYLES.map(({ key, label }) => (
              <label key={key}>
                <input
                  type="radio"
                  name="workstyle"
                  value={key}
                  checked={filters.workStyle === key}
                  onChange={() => set({ workStyle: key })}
                />
                {label} <span className="count">({counts[key]})</span>
              </label>
            ))}
          </fieldset>
          <label className="sort">
            <span>Sort by</span>
            <select value={filters.sort} onChange={(e) => set({ sort: e.target.value as SortKey })}>
              {SORTS.map(({ key, label }) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {note && (
            <p id="workstyle-note" className="sub">
              {note}
            </p>
          )}
          <ShowRow filters={filters} counts={showCounts(snapshot, filters.query, filters.workStyle)} onFiltersChange={onFiltersChange} />
        </div>
      )}
      {!fromRun && shown.length === 0 && <NoMatches filters={filters} arranged={arranged} onFiltersChange={onFiltersChange} searchRef={searchRef} />}
      <MatchCards ranked={shown} jobs={snapshot.jobs} applications={snapshot.applications} targets={snapshot.targets} today={snapshot.today} waiting={waitingToScore(snapshot)} findings={postingChecks} fallbackFocus={fallback} cards={cards} opener={opener} />
      <HiddenJobs hidden={hidden} cards={cards} fallbackFocus={fallback} />
    </>
  );
}

/**
 * "Hidden jobs (N)", a link-styled disclosure button under the cards, shown when any job is hidden; it opens the list
 * of them. Put back returns the job to the cards, announces it, and moves focus to the next entry's Put back, else the
 * one before, else the job's card (or the fallback when a search hides it), and the list closes.
 */
function HiddenJobs({ hidden, cards, fallbackFocus }: { hidden: HiddenJob[]; cards: Cards; fallbackFocus: RefObject<HTMLElement> }) {
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const change = useSnapshotChange();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const listId = useId();
  const back = async ({ job }: HiddenJob) => {
    const done = await putBack(job.id);
    if ("problem" in done) {
      setProblem(done.problem);
      return;
    }
    const next = afterPutBackFocus(hidden.map((entry) => entry.job.id), job.id);
    flushSync(() => {
      setProblem(null);
      setSaid(putBackNotice(job));
      if (next === null) setOpen(false);
      change(done.answer);
    });
    (next !== null ? buttons.current.get(next) : focusTarget<HTMLElement>(cards.current, job.id, fallbackFocus.current))?.focus();
  };
  return (
    <>
      <p className="sr-only" role="status">
        {said}
      </p>
      {hidden.length > 0 && (
        <div className="hiddenjobs">
          <button type="button" className="toggle" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
            {hiddenJobsLink(hidden.length)}
          </button>
          <section id={listId} hidden={!open}>
            <h2>{HIDDEN_JOBS}</h2>
            {problem !== null && <p role="alert">{problem}</p>}
            <HiddenList hidden={hidden} buttons={buttons} onPutBack={(entry) => void back(entry)} />
          </section>
        </div>
      )}
    </>
  );
}

/** The hidden jobs, newest first: each named as text, why and when it was hidden or checked, what didn't work when said, and Put back. Hook-free. */
export function HiddenList({
  hidden,
  buttons,
  onPutBack,
}: {
  hidden: HiddenJob[];
  buttons?: MutableRefObject<Map<string, HTMLButtonElement>>;
  onPutBack: (entry: HiddenJob) => void;
}) {
  return (
    <ul>
      {hidden.map((entry) => (
        <li key={entry.job.id}>
          <span className="name">{hiddenName(entry.job)}</span>
          <span className="why">
            {HIDE_REASONS[entry.reason].words} · <time dateTime={entry.hiddenAt}>{hiddenWhen(entry.reason, entry.hiddenAt)}</time>
          </span>
          {entry.why && <span className="said">{whyLine(entry.why)}</span>}
          <button
            type="button"
            className="secondary"
            ref={(el) => {
              if (el) buttons?.current.set(entry.job.id, el);
              else buttons?.current.delete(entry.job.id);
            }}
            onClick={() => onPutBack(entry)}
          >
            {PUT_BACK}
          </button>
        </li>
      ))}
    </ul>
  );
}
