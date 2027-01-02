import { useId, useRef, useState } from "react";
import type { HideReason } from "../shared/hidden";
import { RUN_TYPES, visible } from "../shared/run";
import type { Application, IsoDate, Job, PostingFinding, Snapshot } from "../shared/snapshot";
import { applicationStageText, isDraft } from "./applicationText";
import { FitChip, FOLDER_STATUS, PayChip, PlaceLine, PostingLink, ScoreChip } from "./chips";
import { applicationForJob } from "./findApplication";
import { FIT_PAIR_NOTE, FIT_PARTS_LINE, fitLabel, fitPair, fitPartLines, INITIAL_FIT_PARTS_LINE, NO_FIT_PARTS } from "./fit";
import { languageNote } from "./language";
import { locationReason } from "./location";
import { payNotes } from "./pay";
import { postedAgeText } from "./postedAge";
import { ReviewDraft } from "./ReviewDraft";
import { topMatchReason } from "./topMatch";
import { type RunState, useRun } from "./RunContext";
import { applyReason } from "./runText";
import { HIDE_CLOSED, NOT_FOR_ME } from "./hiddenText";
import { FLAGGED_POSTING, FOUND_HEADING } from "./uncheckedText";

// The content of a job's details dialog, in the order design-reference/README.md ("Details dialog") lays out.
// The score line carries the card's fit label (fitLabel, through FitChip), never the raw verdict, and none when the card
// has none.
// A Top match among the snapshot's visible `jobs` says why it is one on the line under the score (topMatchReason).
// A job whose posting address is one of the snapshot's `applications` (applicationForJob) gives that application's
// stage after the posted line, with Review draft when it is a draft. When that application has its own fit score, the
// score chip gives way to both scores (fitPair), with the fit label between them so it reads as the initial fit's, and a
// muted note under them, and the fit score parts say they make up the initial one.
// The posting link follows Location, so it shows without scrolling when the dialog opens. The fit score's four parts
// follow the link, so however long they get they never push it down; a scored job without them says they will show.
// Every snapshot string is React text; the only attribute that takes one is the posting link's href, through PostingLink.
// Then Review fit and draft, which starts that run for this match, and last "Not for me" and "This job is closed", each of which
// hides it for that reason (`onHide`, from MatchCards, answers why not, or null once it is hidden).
// When JobSleuth's own posting check flagged this job (`finding`), a Posting check section after Location and Language
// says so in plain words, then what was found, each line through `visible` so hidden and direction characters show as
// their codes; never markup, and a web address in it is never a link.
export function JobDetails({
  job,
  jobs,
  applications,
  targets,
  today,
  finding,
  onHide,
}: {
  job: Job;
  /** The snapshot's visible jobs, which decide whether this one is a Top match. */
  jobs: readonly Job[];
  /** The snapshot's applications: whether this job is already one, and at what stage. */
  applications: readonly Application[];
  targets: Snapshot["targets"];
  today: IsoDate;
  finding?: PostingFinding;
  onHide: Hide;
}) {
  const age = postedAgeText(job.postedDate, today);
  const language = languageNote(job.languageFlag);
  const reason = locationReason(job);
  const why = topMatchReason(job, jobs, applications);
  const app = applicationForJob(job, applications);
  const pair = fitPair(job.score, app?.fit ?? null);
  const fit = fitLabel(job);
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
        {pair === null ? <ScoreChip score={job.score} /> : <span className="fitpair">{pair.initial}</span>}
        {fit && <FitChip label={fit} />}
        {pair !== null && <span className="fitpair">{pair.reviewed}</span>}
        {job.folderStatus && <span className="addedby">{FOLDER_STATUS[job.folderStatus]}</span>}
      </p>
      {pair !== null && <p className="fitnote">{FIT_PAIR_NOTE}</p>}
      {why && <p className="topreason">{why}</p>}
      {age && <p className="posted">{age}</p>}
      {app && (
        <p className="appstage">
          <span>{applicationStageText(app)}</span>
          {isDraft(app) && <ReviewDraft app={app} />}
        </p>
      )}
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
      <p className="posting">
        <PostingLink url={job.url} />
      </p>
      <FitParts job={job} line={pair === null ? FIT_PARTS_LINE : INITIAL_FIT_PARTS_LINE} />
      {language && (
        <section>
          <h4>Language</h4>
          <p>{language}</p>
        </section>
      )}
      {finding && (
        <section className="postingcheck">
          <h4>Posting check</h4>
          <p>{FLAGGED_POSTING}</p>
          {finding.found.length > 0 && (
            <>
              <p>{FOUND_HEADING}</p>
              <ul>
                {finding.found.map((line, i) => (
                  <li key={i}>{visible(line)}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      <div className="sg">
        <List heading="Strengths" items={job.strengths} />
        <List heading="Gaps" items={job.gaps} />
      </div>
      <ApplyToMatch job={job} />
      <p className="hidejob">
        <HideMatch key={`${job.id} not_for_me`} job={job} reason="not_for_me" label={NOT_FOR_ME} onHide={onHide} />
        <HideMatch key={`${job.id} marked_closed`} job={job} reason="marked_closed" label={HIDE_CLOSED} onHide={onHide} />
      </p>
    </div>
  );
}

/** Starts a Review fit and draft run for this match, named only by its id: the server looks up its posting link itself. */
export const applyToMatch = (job: Job, start: RunState["start"]) => start("apply", { job: job.id });

/**
 * Review fit and draft: starts that run for this match, named by its id; the server looks up its posting link. Off, with the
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

type Hide = (job: Job, reason: HideReason) => Promise<string | null>;

/** A button that hides the match for this reason. Off while the server is asked; a refusal shows beside it. */
function HideMatch({ job, reason, label, onHide }: { job: Job; reason: HideReason; label: string; onHide: Hide }) {
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const hide = async () => {
    setPending(true);
    setRefusal(null);
    const refused = await onHide(job, reason);
    setPending(false);
    setRefusal(refused);
  };
  return (
    <>
      <button type="button" className="secondary" disabled={pending} onClick={() => void hide()}>
        {label}
      </button>
      {refusal !== null && <span role="alert">{refusal}</span>}
    </>
  );
}

/**
 * The fit score's four parts with their shares (fit.ts) under `line`, when the snapshot has them; for a scored job
 * without them, a muted line.
 */
function FitParts({ job, line }: { job: Job; line: string }) {
  if (!job.scores && job.score === null) return null;
  return (
    <section className="fitparts">
      <h4>Fit score parts</h4>
      {job.scores ? (
        <>
          <p>{line}</p>
          <ul>
            {fitPartLines(job.scores).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="note">{NO_FIT_PARTS}</p>
      )}
    </section>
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
