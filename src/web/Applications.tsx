import { useRef } from "react";
import type { Snapshot } from "../shared/snapshot";
import {
  APPLICATION_MISSING,
  dateLabel,
  daysQuietText,
  draftAgeText,
  draftEntries,
  FOLLOWUP_DUE,
  followupsSentText,
  NO_APPLICATIONS,
  NO_DRAFTS,
  NO_FOLLOWUPS,
  stageText,
  staleText,
  trackerFitText,
} from "./applicationText";
import { ClosingSoon } from "./ClosingSoon";
import { DocumentLinks } from "./DocumentLinks";
import {
  APP_SORTS,
  type AppFilters,
  type AppSortKey,
  filterAndSortApplications,
  noApplicationsMatchText,
} from "./filterAndSortApplications";
import { listFollowups } from "./followups";
import { formatSnapshotDate } from "./formatSnapshotDate";
import { NoMatchNotice } from "./NoMatchNotice";

// The applications screen: the roles closing soon, all applications, the drafts, then the follow-ups. All applications
// has a search box and a sort above one card per application, with its company, role, stage, tracker fit, dates and links
// that open its CV and cover letter (DocumentLinks). The search and sort are one AppFilters value owned by the screen
// above (SnapshotScreen), so they outlive a visit to another screen; they do not filter the drafts or the follow-ups. A
// search that leaves nothing says so and offers to clear it (NoMatchNotice). Every snapshot string is React text.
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
              <NoMatchNotice
                text={noApplicationsMatchText(filters)}
                label="Clear search"
                onClear={() => set({ query: "" })}
                searchRef={searchRef}
              />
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
                    <DocumentLinks application={app} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
      <Drafts snapshot={snapshot} />
      <Followups snapshot={snapshot} />
    </>
  );
}

// Each draft names its application (or says it is not in the snapshot, with the id it names) and its age. The stale
// mark is the snapshot's own `stale` verdict, worded with its `thresholds.draftStaleDays`; it is text, not colour alone.
function Drafts({ snapshot }: { snapshot: Snapshot }) {
  return (
    <section className="drafts" aria-labelledby="drafts-heading">
      <h2 id="drafts-heading">Drafts</h2>
      {snapshot.drafts.length === 0 ? (
        <p className="notice" role="status">
          {NO_DRAFTS}
        </p>
      ) : (
        <ul className="apps">
          {draftEntries(snapshot).map(({ draft, app }, i) => (
            <li key={`${draft.applicationId}-${i}`} className="app draft">
              {app === null ? (
                <>
                  <span className="title">{APPLICATION_MISSING}</span>
                  <span className="appid">{draft.applicationId}</span>
                </>
              ) : (
                <>
                  <span className="company">{app.company}</span>
                  <span className="title">{app.role}</span>
                </>
              )}
              <span className="stage">
                <span>{draftAgeText(draft.ageDays)}</span>
                {draft.stale && <span className="pill stale">{staleText(snapshot.thresholds.draftStaleDays)}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Every follow-up, ordered by src/web/followups.ts, naming its application (or saying it is not in the snapshot, with
// the id it names) with its days quiet, follow-ups sent and action. A due one is marked in words, not colour alone.
function Followups({ snapshot }: { snapshot: Snapshot }) {
  const listed = listFollowups(snapshot.followups, snapshot.applications);
  return (
    <section className="followups" aria-labelledby="followups-title">
      <h2 id="followups-title">Follow-ups</h2>
      {listed.length === 0 ? (
        <p className="notice" role="status">
          {NO_FOLLOWUPS}
        </p>
      ) : (
        <ul className="apps">
          {listed.map(({ followup, application }, i) => (
            // Keyed by position too: a broken snapshot may repeat an applicationId.
            <li key={`${followup.applicationId}-${i}`} className="app followup">
              {followup.due && <span className="pill duepill">{FOLLOWUP_DUE}</span>}
              {application === null ? (
                <>
                  <span className="title">{APPLICATION_MISSING}</span>
                  <span className="appid">{followup.applicationId}</span>
                </>
              ) : (
                <>
                  <span className="company">{application.company}</span>
                  <span className="title">{application.role}</span>
                </>
              )}
              <span className="stage">
                <span>{daysQuietText(followup.daysQuiet)}</span>
                <span>{followupsSentText(followup.followupsSent)}</span>
                <span className="action">{followup.action}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
