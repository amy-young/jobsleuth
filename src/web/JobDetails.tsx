import { useId, useRef, useState } from "react";
import { RUN_TYPES, visible } from "../shared/run";
import type { Job, PostingFinding, Snapshot } from "../shared/snapshot";
import { PayChip, PlaceLine, PostingLink, ScoreChip } from "./chips";
import { languageNote } from "./language";
import { locationReason } from "./location";
import { payNotes } from "./pay";
import { type RunState, useRun } from "./RunContext";
import { applyReason } from "./runText";
import { HIDE_CLOSED } from "./hiddenText";

// The content of a job's details dialog, in the order design-reference/README.md ("Details dialog") lays out.
// Every snapshot string is React text; the only attribute that takes one is the posting link's href, through PostingLink.
// Then Apply, which starts an Apply run for this match, and last "This job is closed", which hides it (`onHide`, from
// MatchCards, answers why not, or null once it is hidden). What JobSleuth's own posting check found, when it flagged
// this job (`finding`), shows after Location and Language, each line through `visible` so hidden and direction
// characters show as their codes; never markup, and a web address in it is never a link.
export function JobDetails({
  job,
  targets,
  finding,
  onHide,
}: {
  job: Job;
  targets: Snapshot["targets"];
  finding?: PostingFinding;
  onHide: (job: Job) => Promise<string | null>;
}) {
  const language = languageNote(job.languageFlag);
  const reason = locationReason(job);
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
      {finding && (
        <section className="postingcheck">
          <h4>Posting check</h4>
          <p>{visible(finding.verdict)}</p>
          {finding.found.length > 0 && (
            <ul>
              {finding.found.map((line, i) => (
                <li key={i}>{visible(line)}</li>
              ))}
            </ul>
          )}
        </section>
      )}
      <div className="sg">
        <List heading="Strengths" items={job.strengths} />
        <List heading="Gaps" items={job.gaps} />
      </div>
      <p className="posting">
        <PostingLink url={job.url} />
      </p>
      <ApplyToMatch job={job} />
      <HideMatch key={job.id} job={job} onHide={onHide} />
    </div>
  );
}

/** Starts an Apply run for this match, named only by its id: the server looks up its posting link itself. */
export const applyToMatch = (job: Job, start: RunState["start"]) => start("apply", { job: job.id });

/**
 * Apply: starts an Apply run for this match, named by its id; the server looks up its posting link. Off, with the
 * reason beside it, while a run can't start or when the match has no posting link. Once the run has started, the
 * dialog closes, so the run panel shows; a refusal by the server shows beside the button.
 */
function ApplyToMatch({ job }: { job: Job }) {
  const { answer, start } = useRun();
  const [refusal, setRefusal] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const reasonId = useId();
  const reason = applyReason(answer, job.url);
  const apply = async () => {
    setRefusal(null);
    const refused = await applyToMatch(job, start);
    if (refused) setRefusal(refused);
    else button.current?.closest("dialog")?.close();
  };
  return (
    <p className="apply">
      <button ref={button} type="button" className="primary" disabled={reason !== null} aria-describedby={reason === null ? undefined : reasonId} onClick={() => void apply()}>
        {RUN_TYPES.apply.name}
      </button>
      {reason !== null && <span id={reasonId}>{reason}</span>}
      {reason === null && refusal !== null && <span role="alert">{refusal}</span>}
    </p>
  );
}

/** "This job is closed": hides the match. Off while the server is asked; a refusal shows beside the button. */
function HideMatch({ job, onHide }: { job: Job; onHide: (job: Job) => Promise<string | null> }) {
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const hide = async () => {
    setPending(true);
    setRefusal(null);
    const refused = await onHide(job);
    setPending(false);
    setRefusal(refused);
  };
  return (
    <p className="hidejob">
      <button type="button" className="secondary" disabled={pending} onClick={() => void hide()}>
        {HIDE_CLOSED}
      </button>
      {refusal !== null && <span role="alert">{refusal}</span>}
    </p>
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
