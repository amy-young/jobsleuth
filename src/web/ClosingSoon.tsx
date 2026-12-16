import type { Snapshot } from "../shared/snapshot";
import { PostingLink } from "./chips";
import { closingHeading, closingSourceText, closingWithinWindow, daysLeftText, noDeadlineText, noneClosingText } from "./closingWindow";
import { formatSnapshotDate } from "./formatSnapshotDate";

// The applications screen's closing-soon section: the snapshot's deadlines within its closing window, soonest first,
// each with its days left as the snapshot counts them and where it comes from, then, in muted text, how many open
// applications and scored jobs list no deadline, when any does. Every snapshot string is React text;
// the only attribute that takes one is the posting link's href, through PostingLink.
export function ClosingSoon({ snapshot }: { snapshot: Snapshot }) {
  const windowDays = snapshot.thresholds.closingWindowDays;
  const rows = closingWithinWindow(snapshot);
  const note = noDeadlineText(snapshot);
  return (
    <section className="closing" aria-labelledby="closing-heading">
      <h2 id="closing-heading">{closingHeading(windowDays)}</h2>
      {rows.length === 0 ? (
        <p className="notice" role="status">
          {noneClosingText(windowDays)}
        </p>
      ) : (
        <ul className="closings">
          {rows.map((row, i) => (
            <li key={i} className="closing-item">
              <span className="company">{row.item.company}</span>
              <span className="title">{row.item.title}</span>
              <span className="dates">
                <span>
                  Deadline <time dateTime={row.item.deadline}>{formatSnapshotDate(row.item.deadline)}</time>
                </span>
                <span className="daysleft">{daysLeftText(row.item.days)}</span>
              </span>
              <span className="source">{closingSourceText(row)}</span>
              <span className="posting">
                <PostingLink url={row.item.url} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {note && <p className="closingnote">{note}</p>}
    </section>
  );
}
