import { useRef } from "react";
import type { Snapshot } from "../shared/snapshot";
import { dateLabel, NO_APPLICATIONS, stageText, trackerFitText } from "./applicationText";
import { ClosingSoon } from "./ClosingSoon";
import {
  APP_SORTS,
  type AppFilters,
  type AppSortKey,
  filterAndSortApplications,
  noApplicationsMatchText,
} from "./filterAndSortApplications";
import { formatSnapshotDate } from "./formatSnapshotDate";

// The applications screen: the roles closing soon, then all applications, with a search box and a sort above one card
// per application, with its company, role, stage, tracker fit and dates. The search and sort are one AppFilters value
// owned by the screen above (SnapshotScreen), so they outlive a visit to another screen. A search that leaves nothing
// says so and offers to clear it; clearing puts focus back in the search box, since the button goes away. Every
// snapshot string is React text.
export function Applications({
  snapshot,
  filters,
  onFiltersChange,
}: {
  snapshot: Snapshot;
  filters: AppFilters;
  onFiltersChange: (next: AppFilters) => void;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  const set = (change: Partial<AppFilters>) => onFiltersChange({ ...filters, ...change });
  const shown = filterAndSortApplications(snapshot.applications, filters);

  return (
    <>
      <ClosingSoon snapshot={snapshot} />
      <section aria-labelledby="apps-heading">
        <h2 id="apps-heading">All applications</h2>
        {snapshot.applications.length === 0 ? (
          <p className="notice" role="status">
            {NO_APPLICATIONS}
          </p>
        ) : (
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
              <label className="sort">
                <span>Sort by</span>
                <select value={filters.sort} onChange={(e) => set({ sort: e.target.value as AppSortKey })}>
                  {APP_SORTS.map(({ key, label }) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {shown.length === 0 ? (
              <div className="notice" role="status">
                <p>{noApplicationsMatchText(filters)}</p>
                <button
                  type="button"
                  className="clear"
                  onClick={() => {
                    set({ query: "" });
                    searchRef.current?.focus();
                  }}
                >
                  Clear search
                </button>
              </div>
            ) : (
              <ul className="apps">
                {shown.map((app) => (
                  <li key={app.id} className="app">
                    <span className="company">{app.company}</span>
                    <span className="title">{app.role}</span>
                    <span className="stage">
                      <span className="pill">{stageText(app)}</span>
                      <span className="trackerfit">{trackerFitText(app.fit)}</span>
                    </span>
                    <span className="dates">
                      {app.date === null ? (
                        <span>{dateLabel(app)}, no date</span>
                      ) : (
                        <span>
                          {dateLabel(app)} <time dateTime={app.date}>{formatSnapshotDate(app.date)}</time>
                        </span>
                      )}
                      {app.deadline !== null && (
                        <span>
                          Deadline <time dateTime={app.deadline}>{formatSnapshotDate(app.deadline)}</time>
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </>
  );
}
