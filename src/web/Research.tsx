import { useId } from "react";
import type { Snapshot } from "../shared/snapshot";
import { BenefitsComparison } from "./BenefitsComparison";
import { ExternalLink } from "./chips";
import {
  ageText,
  ALERT_REASONS,
  missingAlerts,
  NO_RESEARCH,
  NOT_RESEARCHED,
  openApplicationsText,
  RESEARCH_GAPS,
  researchAgeText,
  STALE_PILL,
  UNREADABLE_PILL,
} from "./researchText";

// The research screen: the snapshot's research gaps, one collapsible card per researched company with its sources,
// one "Not researched" card per company the gaps say has none, then the benefits comparison. The stale and unreadable
// marks are the snapshot's own verdicts, shown as given. No search or sort. Every snapshot string is React text, and
// every URL goes through ExternalLink (safeLink). Cards are keyed by position too: a broken snapshot may repeat a name.
export function Research({ snapshot }: { snapshot: Snapshot }) {
  const gapsId = useId();
  const companiesId = useId();
  const missing = missingAlerts(snapshot.researchAlerts);
  return (
    <>
      {snapshot.researchAlerts.length > 0 && (
        <section className="notice" role="status" aria-labelledby={gapsId}>
          <h2 id={gapsId}>{RESEARCH_GAPS}</h2>
          <ul>
            {snapshot.researchAlerts.map((alert, i) => (
              <li key={`${alert.company}-${i}`}>
                {alert.company}: {ALERT_REASONS[alert.reason]}
                {alert.ageDays !== null && ` · ${ageText(alert.ageDays)}`}
                {" · "}
                {openApplicationsText(alert.openApplicationIds, snapshot.applications)}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="companies" aria-labelledby={companiesId}>
        <h2 id={companiesId}>Companies</h2>
        {snapshot.research.length === 0 && missing.length === 0 && (
          <p className="notice" role="status">
            {NO_RESEARCH}
          </p>
        )}
        {snapshot.research.map((c, i) => (
          <details key={`${c.company}-${i}`} className="research">
            <summary>
              {c.company}{" "}
              <span className="pills">
                {c.stale && <span className="pill stale">{STALE_PILL}</span>}
                {c.unreadable && <span className="pill unreadable">{UNREADABLE_PILL}</span>}
              </span>
            </summary>
            <p className="age">{researchAgeText(c.fetchedDate, c.ageDays)}</p>
            {c.sources.map((source, j) => (
              <div key={j} className="source">
                <h3>{source.name}</h3>
                {source.notes.trim() !== "" && <p>{source.notes}</p>}
                {source.urls.length > 0 && (
                  <ul>
                    {source.urls.map((url, k) => (
                      <li key={k}>
                        <ExternalLink url={url} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            {c.networkNote.trim() !== "" && <p>Network: {c.networkNote}</p>}
          </details>
        ))}
        {missing.map((alert, i) => (
          <details key={`${alert.company}-${i}`} className="research">
            <summary>
              {alert.company}{" "}
              <span className="pills">
                <span className="pill">{NOT_RESEARCHED}</span>
              </span>
            </summary>
            <p>{openApplicationsText(alert.openApplicationIds, snapshot.applications)}</p>
          </details>
        ))}
      </section>
      <BenefitsComparison research={snapshot.research} />
    </>
  );
}
