import { type RefObject, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Job, LoadedSnapshot } from "../shared/snapshot";
import { PayChip, PlaceLine, ScoreChip } from "./chips";
import {
  clearMatchFilters,
  filterAndSortJobs,
  filtersActive,
  type MatchFilters,
  noMatchesText,
  SORTS,
  type SortKey,
} from "./filterAndSortJobs";
import { JobDetails } from "./JobDetails";
import { NoMatchNotice } from "./NoMatchNotice";

/** How full the fit bar is, in percent: empty when the job is not scored. */
export function fitWidth(score: number | null): number {
  return score === null ? 0 : Math.min(100, Math.max(0, score));
}

/** Where focus goes when the dialog closes: the card for the job it showed, else the search box. */
export function focusTarget<T>(cards: ReadonlyMap<string, T>, jobId: string | null, fallback: T | null): T | null {
  return (jobId !== null ? cards.get(jobId) : undefined) ?? fallback;
}

/** What the list says when it is empty: with Clear filters when the search or the toggle emptied it. Hook-free. */
export function NoMatches({
  filters,
  onFiltersChange,
  searchRef,
}: {
  filters: MatchFilters;
  onFiltersChange: (next: MatchFilters) => void;
  searchRef: RefObject<HTMLInputElement>;
}) {
  if (!filtersActive(filters)) {
    return (
      <p className="notice" role="status">
        {noMatchesText(filters)}
      </p>
    );
  }
  return (
    <NoMatchNotice
      text={noMatchesText(filters)}
      label="Clear filters"
      onClear={() => onFiltersChange(clearMatchFilters(filters))}
      searchRef={searchRef}
    />
  );
}

// The job matches screen: a search box, a "Location OK only" toggle and a sort above the snapshot's jobs, one card
// each, with the location line and its chip under the title. Each card keeps its fit rank whatever the search or sort.
// The search, toggle and sort are one MatchFilters value owned by the screen above (SnapshotScreen), so they outlive a
// visit to another screen. A search or toggle that leaves nothing offers Clear filters (NoMatchNotice), which turns both
// off, keeps the sort and focuses the search box. Every snapshot string is React text. The frame around it names the
// screen and says when the data is the demo.
// Each card is a button that opens the job's details in the one modal dialog. Escape and the close button both close
// it through the dialog's close event, which puts focus back on the card for that job: looked up by job id when the
// dialog closes, so it is the card on screen now, wherever a search or sort has moved it. The closed dialog keeps the
// last job's content, hidden, so opening never waits on that event.
export function JobMatches({
  snapshot,
  filters,
  onFiltersChange,
}: LoadedSnapshot & { filters: MatchFilters; onFiltersChange: (next: MatchFilters) => void }) {
  const [openJob, setOpenJob] = useState<Job | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const cards = useRef(new Map<string, HTMLButtonElement>());
  const openId = useRef<string | null>(null);

  const open = (job: Job) => {
    openId.current = job.id;
    // The content is in place before showModal, so the dialog opens with focus on its close button.
    flushSync(() => setOpenJob(job));
    dialogRef.current?.showModal();
  };
  const restoreFocus = () => focusTarget<HTMLElement>(cards.current, openId.current, searchRef.current)?.focus();
  const set = (change: Partial<MatchFilters>) => onFiltersChange({ ...filters, ...change });

  const shown = filterAndSortJobs(snapshot.jobs, filters);

  return (
    <>
      <div className="controls">
        <label className="search">
          <span>Search</span>
          <input
            ref={searchRef}
            type="search"
            value={filters.query}
            onChange={(e) => set({ query: e.target.value })}
            autoComplete="off"
          />
        </label>
        <label className="toggle">
          <input type="checkbox" checked={filters.locationOkOnly} onChange={(e) => set({ locationOkOnly: e.target.checked })} />
          Location OK only
        </label>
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
      </div>
      {shown.length === 0 ? (
        <NoMatches filters={filters} onFiltersChange={onFiltersChange} searchRef={searchRef} />
      ) : (
        <ol className="grid">
          {shown.map(({ job, rank }) => (
            <li key={job.id}>
              <button
                type="button"
                className="job"
                aria-haspopup="dialog"
                ref={(el) => {
                  if (el) cards.current.set(job.id, el);
                  else cards.current.delete(job.id);
                }}
                onClick={() => open(job)}
              >
                <span className="cardtop">
                  <span className="company">
                    <span className="rank">#{rank}</span> {job.company}
                  </span>
                  <ScoreChip score={job.score} />
                </span>
                <span className="title">{job.title}</span>
                <PlaceLine job={job} />
                <span className="track" aria-hidden="true">
                  <i style={{ width: `${fitWidth(job.score)}%` }} />
                </span>
                <PayChip pay={job.pay} targets={snapshot.targets} />
              </button>
            </li>
          ))}
        </ol>
      )}
      <dialog ref={dialogRef} aria-labelledby="detail-title" onClose={restoreFocus}>
        {openJob && <JobDetails job={openJob} targets={snapshot.targets} />}
      </dialog>
    </>
  );
}
