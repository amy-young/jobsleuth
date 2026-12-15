import { type RefObject, useRef } from "react";
import type { LoadedSnapshot } from "../shared/snapshot";
import {
  clearMatchFilters,
  filterAndSortJobs,
  filtersActive,
  hasArrangements,
  type MatchFilters,
  noMatchesText,
  seeksMissingArrangement,
  SORTS,
  type SortKey,
  WORK_STYLE_NOTE,
  WORK_STYLES,
  workStyleCounts,
} from "./filterAndSortJobs";
import { MatchCards } from "./MatchCards";
import { NoMatchNotice } from "./NoMatchNotice";
import { RunControls } from "./RunControls";

/** What the list says when it is empty: with Clear filters when the search or the work style emptied it. Hook-free. */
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

// The job matches screen: the run controls (a focus, Find jobs and Rank), then a search box, a Work style choice and a
// sort above the snapshot's jobs, one card each, with the location line and its chip under the title. Each card keeps its
// fit rank whatever the search, work style or sort. Work style is a group of native radios, so the arrow keys move
// through it and one option is always chosen; each option shows how many jobs it would show under the search, and a
// snapshot where no job states its arrangement says, once, where work style comes from. The search, work style and sort are one
// MatchFilters value owned by the screen above (SnapshotScreen), so they outlive a visit to another screen. A search or
// work style that leaves nothing offers Clear filters (NoMatchNotice), which empties the search, sets work style back to
// Any, keeps the sort and focuses the search box. Every snapshot string is React text. The frame around it names the
// screen and says when the data is the demo. The cards and their details dialog are MatchCards; closing the dialog
// puts focus back on the card for that job, or on the search box when a search has since hidden it.
export function JobMatches({
  snapshot,
  filters,
  onFiltersChange,
}: LoadedSnapshot & { filters: MatchFilters; onFiltersChange: (next: MatchFilters) => void }) {
  const searchRef = useRef<HTMLInputElement>(null);
  const set = (change: Partial<MatchFilters>) => onFiltersChange({ ...filters, ...change });

  const shown = filterAndSortJobs(snapshot.jobs, filters);
  const counts = workStyleCounts(snapshot.jobs, filters.query);
  const arranged = hasArrangements(snapshot.jobs);
  // The note shows once: under the controls, or in the empty list's notice when the work style chosen needs it.
  const noted = !arranged && !seeksMissingArrangement(filters, arranged);

  return (
    <>
      <RunControls />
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
        <fieldset className="workstyle" aria-describedby={noted ? "workstyle-note" : undefined}>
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
        {noted && (
          <p id="workstyle-note" className="sub">
            {WORK_STYLE_NOTE}
          </p>
        )}
      </div>
      {shown.length === 0 && <NoMatches filters={filters} arranged={arranged} onFiltersChange={onFiltersChange} searchRef={searchRef} />}
      <MatchCards ranked={shown} targets={snapshot.targets} fallbackFocus={searchRef} />
    </>
  );
}
