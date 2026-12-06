import type { Snapshot } from "../shared/snapshot";
import { dateLabel, NO_APPLICATIONS, stageText, trackerFitText } from "./applicationText";
import { ClosingSoon } from "./ClosingSoon";
import { formatSnapshotDate } from "./formatSnapshotDate";

// The applications screen: the roles closing soon, then one card per entry of the snapshot's applications, in snapshot
// order, with its company, role, stage, tracker fit and dates. Every snapshot string is React text.
export function Applications({ snapshot }: { snapshot: Snapshot }) {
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
          <ul className="apps">
            {snapshot.applications.map((app) => (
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
      </section>
    </>
  );
}
