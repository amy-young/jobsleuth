import type { Job, Snapshot } from "../shared/snapshot";
import { PayChip, PlaceLine, ScoreChip } from "./chips";
import { languageNote } from "./language";
import { locationReason } from "./location";
import { payNotes } from "./pay";
import { safeLink } from "./safeLink";

// The content of a job's details dialog, in the order design-reference/README.md ("Details dialog") lays out.
// Every snapshot string is React text; the only attribute that takes one is the posting link's href, and only from safeLink.
export function JobDetails({ job, targets }: { job: Job; targets: Snapshot["targets"] }) {
  const language = languageNote(job.languageFlag);
  const reason = locationReason(job);
  const href = safeLink(job.url);
  return (
    <div id="detail">
      <form method="dialog">
        <button id="close" type="submit" aria-label="Close">
          ×
        </button>
      </form>
      <h2 id="detail-title">
        {job.company} — {job.title}
      </h2>
      <p className="fit">
        <ScoreChip score={job.score} />
        {job.verdict && <span>{job.verdict}</span>}
      </p>
      <section>
        <h4>Pay</h4>
        <PayChip pay={job.pay} targets={targets} />
        {payNotes(job.pay, targets).map((note) => (
          <p key={note}>{note}</p>
        ))}
      </section>
      <section>
        <h4>Location</h4>
        <PlaceLine job={job} />
        {reason && <p>{reason}</p>}
      </section>
      {language && (
        <section>
          <h4>Language</h4>
          <p>{language}</p>
        </section>
      )}
      <div className="sg">
        <List heading="Strengths" items={job.strengths} />
        <List heading="Gaps" items={job.gaps} />
      </div>
      <p className="posting">
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer">
            View posting
          </a>
        ) : job.url ? (
          <>Posting link (not a web address): {job.url}</>
        ) : (
          "No posting link"
        )}
      </p>
    </div>
  );
}

function List({ heading, items }: { heading: string; items: string[] }) {
  return (
    <>
      <h4>{heading}</h4>
      {items.length ? (
        <ul>
          {items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      ) : (
        <p>None listed</p>
      )}
    </>
  );
}
