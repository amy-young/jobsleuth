import { type ReactNode, useId } from "react";
import type { Snapshot } from "../shared/snapshot";
import { BenefitsComparison } from "./BenefitsComparison";
import { PayChip, ScoreChip } from "./chips";
import { ClosingSoon } from "./ClosingSoon";
import { filterAndSortJobs, NO_FILTERS, noMatchesText } from "./filterAndSortJobs";
import { keywordSearch, type SearchGroup, searchHeading } from "./keywordSearch";
import { targetsText } from "./pay";
import { noReportText, REPORTS, type ReportsBox, reportFor } from "./reportText";

// The reports screen: a question box and one chip per built-in report, then the report the box's text asks for
// (reportFor in reportText.ts). A chip puts its report's name in the box. The box is one ReportsBox value owned by the
// screen above (SnapshotScreen), so it outlives a visit to another screen. Each report is an existing owner: the
// research screen's benefits comparison, the match list's pay sort with its pay chips, and the applications screen's
// closing-soon section. A question that names no report runs a keyword search over the snapshot. No sort. Every
// snapshot string and the typed question are React text.
export function Reports({
  snapshot,
  box,
  onBoxChange,
}: {
  snapshot: Snapshot;
  box: ReportsBox;
  onBoxChange: (next: ReportsBox) => void;
}) {
  const key = reportFor(box.query);
  // Every ReportKey has a case, so a report added to REPORTS without a body here is a type error.
  let body: ReactNode;
  switch (key) {
    case "benefits":
      body = <BenefitsComparison research={snapshot.research} />;
      break;
    case "pay":
      body = <PayRanking snapshot={snapshot} />;
      break;
    case "deadlines":
      body = <ClosingSoon snapshot={snapshot} />;
      break;
    case null:
      body = <NoReportMatched snapshot={snapshot} query={box.query} />;
      break;
    default:
      body = key satisfies never;
  }
  return (
    <>
      <div className="controls">
        <label className="search">
          <span>Ask a question</span>
          <input type="search" value={box.query} onChange={(e) => onBoxChange({ query: e.target.value })} autoComplete="off" />
        </label>
      </div>
      <div className="suggestions" role="group" aria-label="Suggested reports">
        {REPORTS.map((r) => (
          <button key={r.key} type="button" className="chip" aria-pressed={key === r.key} onClick={() => onBoxChange({ query: r.name })}>
            {r.name}
          </button>
        ))}
      </div>
      {body}
    </>
  );
}

/**
 * The snapshot's jobs in the match list's pay order (top of the posted pay first, ties in fit order, no pay last),
 * under the targets, each with its pay chip: the exporter's verdict as given, never recalculated.
 */
function PayRanking({ snapshot }: { snapshot: Snapshot }) {
  const headingId = useId();
  const ranked = filterAndSortJobs(snapshot.jobs, { ...NO_FILTERS, sort: "pay" });
  return (
    <section className="payranking" aria-labelledby={headingId}>
      <h2 id={headingId}>Pay ranking</h2>
      <p className="targets">{targetsText(snapshot.targets)}</p>
      {ranked.length === 0 ? (
        <p className="notice" role="status">
          {noMatchesText(NO_FILTERS)}
        </p>
      ) : (
        <ol className="ranking">
          {ranked.map(({ job }, i) => (
            <li key={`${job.id}-${i}`} className="app">
              <span className="company">{job.company}</span>
              <span className="title">{job.title}</span>
              <span className="chips">
                <PayChip pay={job.pay} targets={snapshot.targets} />
                <ScoreChip score={job.score} />
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/**
 * What the screen shows when no report matched the question, or the box is empty: the keyword search's results
 * (keywordSearch.ts) when the question is found in the snapshot, otherwise says so and lists the reports.
 */
export function NoReportMatched({ snapshot, query }: { snapshot: Snapshot; query: string }) {
  const groups = keywordSearch(snapshot, query);
  if (groups.length > 0) return <KeywordResults query={query} groups={groups} />;
  return (
    <section className="notice" role="status">
      <p>{noReportText(query)}</p>
      <p>Available reports:</p>
      <ul>
        {REPORTS.map((r) => (
          <li key={r.key}>
            {r.name}: ask about {r.keywords.join(", ")}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The search's hits under one heading per kind, each with what the record is and the fields that matched, as text. */
function KeywordResults({ query, groups }: { query: string; groups: SearchGroup[] }) {
  const headingId = useId();
  return (
    <section className="search-results" aria-labelledby={headingId}>
      <h2 id={headingId}>{searchHeading(query)}</h2>
      {groups.map((group) => (
        <section key={group.kind} aria-labelledby={`${headingId}-${group.kind}`}>
          <h3 id={`${headingId}-${group.kind}`}>{group.heading}</h3>
          <ul className="results">
            {group.hits.map((hit, i) => (
              <li key={`${i}-${hit.label}`} className="app">
                <span className="title">{hit.label}</span>
                <ul className="fields">
                  {hit.fields.map((f, j) => (
                    <li key={`${j}-${f.label}`}>
                      {f.label}: {f.text}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}
