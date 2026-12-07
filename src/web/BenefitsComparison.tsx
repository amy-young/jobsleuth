import { useId } from "react";
import type { Company } from "../shared/snapshot";
import { ExternalLink } from "./chips";
import { formatSnapshotDate } from "./formatSnapshotDate";
import {
  BASIS_LABELS,
  BENEFIT_ROWS,
  benefitValueText,
  comparedCompanies,
  NO_BENEFITS,
  NONE_LISTED,
  NOT_IN_SNAPSHOT,
} from "./researchText";

// The benefits comparison: a table with one row per benefit item and one column per company that has benefits on file,
// then one collapsible entry per company with when and where the benefits were checked, their notes and what to ask the
// recruiter. It takes the snapshot's whole research list and picks the companies itself (comparedCompanies), so the
// research screen and any later screen that shows it compare the same companies. No sort. Every snapshot string is
// React text, and every URL goes through ExternalLink (safeLink).
export function BenefitsComparison({ research }: { research: Company[] }) {
  const headingId = useId();
  const companies = comparedCompanies(research);
  return (
    <section className="benefits" aria-labelledby={headingId}>
      <h2 id={headingId}>Benefits</h2>
      {companies.length === 0 ? (
        <p className="notice" role="status">
          {NO_BENEFITS}
        </p>
      ) : (
        <>
          {/* Focusable, so a keyboard can scroll the table sideways when it is wider than the screen. */}
          <div className="tablewrap" tabIndex={0} role="region" aria-labelledby={headingId}>
            <table>
              <thead>
                <tr>
                  <td />
                  {companies.map((c, i) => (
                    <th key={`${c.company}-${i}`} scope="col">
                      {c.company}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {BENEFIT_ROWS.map(({ key, label }) => (
                  <tr key={key}>
                    <th scope="row">{label}</th>
                    {companies.map((c, i) => {
                      const item = c.benefits.items[key];
                      const basis = BASIS_LABELS[item.basis];
                      return (
                        <td key={`${c.company}-${i}`}>
                          {benefitValueText(item)}
                          <span className="bsrc">
                            {item.url === null ? basis : <ExternalLink url={item.url}>{basis}</ExternalLink>}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="benefitrows">
            {companies.map((c, i) => (
              <details key={`${c.company}-${i}`}>
                <summary>{c.company}</summary>
                <p>
                  Checked{" "}
                  {c.benefits.checkedDate === null ? (
                    NOT_IN_SNAPSHOT
                  ) : (
                    <time dateTime={c.benefits.checkedDate}>{formatSnapshotDate(c.benefits.checkedDate)}</time>
                  )}
                </p>
                <p>Region: {c.benefits.region ?? NOT_IN_SNAPSHOT}</p>
                {c.benefits.notes.trim() !== "" && <p>Notes: {c.benefits.notes}</p>}
                <h4>Ask the recruiter</h4>
                {c.benefits.askRecruiter.length === 0 ? (
                  <p>{NONE_LISTED}</p>
                ) : (
                  <ul>
                    {c.benefits.askRecruiter.map((ask, j) => (
                      <li key={j}>{ask}</li>
                    ))}
                  </ul>
                )}
              </details>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
