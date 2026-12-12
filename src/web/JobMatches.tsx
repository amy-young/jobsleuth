import { type RefObject, useRef } from "react";
import type { LoadedSnapshot } from "../shared/snapshot";
import {
  clearMatchFilters,
  filterAndSortJobs,
  filtersActive,
  type MatchFilters,
  noMatchesText,
  SORTS,
  type SortKey,
} from "./filterAndSortJobs";
import { MatchCards } from "./MatchCards";
import { NoMatchNotice } from "./NoMatchNotice";
import { RunControls } from "./RunControls";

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

// The job matches screen: the run controls (a focus, Find jobs and Rank), then a search box, a "Location OK only" toggle and a sort above the snapshot's jobs, one card
// each, with the location line and its chip under the title. Each card keeps its fit rank whatever the search or sort.
// The search, toggle and sort are one MatchFilters value owned by the screen above (SnapshotScreen), so they outlive a
// visit to another screen. A search or toggle that leaves nothing offers Clear filters (NoMatchNotice), which turns both
// off, keeps the sort and focuses the search box. Every snapshot string is React text. The frame around it names the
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
      {shown.length === 0 && <NoMatches filters={filters} onFiltersChange={onFiltersChange} searchRef={searchRef} />}
      <MatchCards ranked={shown} targets={snapshot.targets} fallbackFocus={searchRef} />
    </>
  );
}
