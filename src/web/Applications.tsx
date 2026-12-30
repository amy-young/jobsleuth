import { useEffect, useId, useRef, useState } from "react";
import { documentHref } from "../shared/documents";
import { RUN_TYPES } from "../shared/run";
import type { Id, Snapshot } from "../shared/snapshot";
import { APPLY_VIA_ADD } from "./addJobText";
import {
  APPLICATION_MISSING,
  applicationName,
  appJobLabel,
  appJobText,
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
  reviewedFitText,
} from "./applicationText";
import { ClosingSoon } from "./ClosingSoon";
import { DocumentLinks, kindsWhere } from "./DocumentLinks";
import {
  APP_SORTS,
  type AppFilters,
  type AppSortKey,
  filterAndSortApplications,
  noApplicationsMatchText,
} from "./filterAndSortApplications";
import { jobForApplication } from "./findApplication";
import { listFollowups } from "./followups";
import { formatSnapshotDate } from "./formatSnapshotDate";
import { NoMatchNotice } from "./NoMatchNotice";
import { addLink } from "./RunControls";
import { type RunState, useRun } from "./RunContext";
import { runButtonReason } from "./runText";
import { jobHref } from "./screens";

// The applications screen: Start with a posting link, then the roles closing soon, all applications, the drafts, then the follow-ups. All applications
// has a search box and a sort above one card per application, with its company, role, stage, reviewed fit, dates and links
// that open its CV and cover letter (DocumentLinks), and, when its posting is one of the job matches (jobForApplication), a link
// to that job on Job matches with its fit. The search and sort are one AppFilters value owned by the screen
// above (SnapshotScreen), so they outlive a visit to another screen; they do not filter the drafts or the follow-ups. A
// search that leaves nothing says so and offers to clear it (NoMatchNotice). Every snapshot string is React text.
// Opened at one application (`target`, from the route Review draft sets), its card stays in the list whatever the search
// and takes focus, named by its company and role, so the screen reader says which it is.
export function Applications({
  snapshot,
  filters,
  onFiltersChange,
  target = null,
}: {
  snapshot: Snapshot;
  filters: AppFilters;
  onFiltersChange: (next: AppFilters) => void;
  target?: Id | null;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  const cards = useRef(new Map<Id, HTMLLIElement>());
  const set = (change: Partial<AppFilters>) => onFiltersChange({ ...filters, ...change });
  const shown = filterAndSortApplications(snapshot.applications, filters, target);
  useEffect(() => {
    if (target !== null) cards.current.get(target)?.focus();
  }, [target]);

  return (
    <>
      <ApplyToAnother />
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
                {shown.map((app) => {
                  const job = jobForApplication(app, snapshot.jobs);
                  return (
                    <li
                      key={app.id}
                      className="app"
                      tabIndex={-1}
                      aria-label={applicationName(app)}
                      ref={(el) => {
                        if (el) cards.current.set(app.id, el);
                        else cards.current.delete(app.id);
                      }}
                    >
                      <span className="company">{app.company}</span>
                      <span className="title">{app.role}</span>
                      <span className="stage">
                        <span className="pill">{stageText(app)}</span>
                        <span className="reviewedfit">{reviewedFitText(app.fit)}</span>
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
                      <DocumentLinks kinds={kindsWhere((kind) => app[kind] !== null)} href={(kind) => documentHref(app.id, kind)} />
                      {job && (
                        <span className="appjob">
                          <a href={jobHref(job.id)} aria-label={appJobLabel(job)}>
                            {appJobText(job)}
                          </a>
                        </span>
                      )}
                    </li>
                  );
                })}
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

/** Start with a posting link: its heading over PostingLinkForm, which keeps the link and the refusal here. */
function ApplyToAnother() {
  const { answer, start } = useRun();
  const [link, setLink] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  const id = useId();
  return (
    <section aria-labelledby="apply-heading">
      <h2 id="apply-heading">Start with a posting link</h2>
      <PostingLinkForm
        id={id}
        link={link}
        onLinkChange={setLink}
        reason={runButtonReason(answer)}
        refusal={refusal}
        start={start}
        onDone={(refused) => {
          setRefusal(refused);
          if (refused === null) setLink("");
        }}
      />
    </section>
  );
}

/**
 * The posting link box and Add a job, which starts that run with the link (addLink, as the header's Add a job box does;
 * Enter in the box does the same), then the line saying Review fit and draft follows from its result in the run panel.
 * onDone hears why the link isn't one, or why the server refused it (shown beside the button), or null once it started.
 * The button is off, with the one reason (`reason`, runButtonReason's), while a run can't start. Hook-free, so a test can
 * submit it.
 */
export function PostingLinkForm({
  id,
  link,
  onLinkChange,
  reason,
  refusal,
  start,
  onDone,
}: {
  id: string;
  link: string;
  onLinkChange: (link: string) => void;
  reason: string | null;
  refusal: string | null;
  start: RunState["start"];
  onDone: (refused: string | null) => void;
}) {
  const [reasonId, hintId] = [`${id}-reason`, `${id}-hint`];
  return (
    <form
      className="runbar"
      onSubmit={(e) => {
        e.preventDefault();
        if (reason !== null) return;
        return addLink(link, start).then(onDone);
      }}
    >
      <label className="focus">
        <span>Posting link</span>
        <input type="text" inputMode="url" value={link} autoComplete="off" spellCheck={false} onChange={(e) => onLinkChange(e.target.value)} />
      </label>
      <button type="submit" className="primary" disabled={reason !== null} aria-describedby={reason === null ? hintId : `${reasonId} ${hintId}`}>
        {RUN_TYPES.add.name}
      </button>
      {reason !== null && <span id={reasonId}>{reason}</span>}
      {reason === null && refusal !== null && <span role="alert">{refusal}</span>}
      <p className="sub" id={hintId}>
        {APPLY_VIA_ADD}
      </p>
    </form>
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
