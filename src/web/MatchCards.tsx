import { type FormEvent, type MutableRefObject, type RefObject, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { HIDE_REASONS, type HideReason, OFFERED_WHYS, WHY_CHOICES, WHY_WORDS_MAX } from "../shared/hidden";
import { type Application, type IsoDate, type Job, type PostingFinding, type Snapshot, waitsToScore } from "../shared/snapshot";
import { applicationStageText, isDraft } from "./applicationText";
import { ADDED_BY_ME, FitChip, FOLDER_STATUS, FlagIcon, PayChip, PlaceLine, ScoreChip } from "./chips";
import { applicationForJob } from "./findApplication";
import { FIT_HINT, fitLabel, TOP_MATCH } from "./fit";
import type { RankedJob } from "./filterAndSortJobs";
import { hideMatch, noteWhy, putBack } from "./hiddenClient";
import { DONE, hiddenNotice, NOT_FOR_ME, notForMeLabel, REMEMBER, SKIP, UNDO, undoStands, WHY_QUESTION, WHY_SAVED, WHY_WORDS_LABEL, whyFromForm } from "./hiddenText";
import { JobDetails } from "./JobDetails";
import { languageRule } from "./language";
import { postedAgeText } from "./postedAge";
import { ReviewDraft } from "./ReviewDraft";
import { type RunState, useRun } from "./RunContext";
import { ScoreButton } from "./RunControls";
import { runButtonReason } from "./runText";
import { TOP_MATCH_HINT } from "./topMatch";
import { useSnapshotChange } from "./snapshotChange";

/** The match cards on screen, by job id: what focus goes back to. */
export type Cards = MutableRefObject<Map<string, HTMLButtonElement>>;

/** Starts a Remember run for this hidden job, named only by its id: the server reads the job, the reason and the rules. */
export const rememberJob = (job: Job, start: RunState["start"]) => start("remember", { job: job.id });

/** Starts the Score jobs run from a Not scored card: the same run as the header's, named by no job or link. */
export const scoreFromCard = (start: RunState["start"]) => start("rank");

/** Opens a job's details in the cards' dialog from elsewhere on the screen; focus goes back to `from` when it closes. */
export type Opener = MutableRefObject<((job: Job, from: HTMLElement) => void) | null>;

/** Where focus goes when the dialog closes: the card for the job it showed, else the fallback. */
export function focusTarget<T>(cards: ReadonlyMap<string, T>, jobId: string | null, fallback: T | null): T | null {
  return (jobId !== null ? cards.get(jobId) : undefined) ?? fallback;
}

// The match cards, one per ranked job, in the order given, and the one details dialog they open. The match list and
// the overview both render these, so a card looks and behaves the same on both. Each card shows its fit rank, the
// company, the fit label (fit.ts: none without a known verdict and a score), the score chip, the Top match tag, the
// Added by me tag (a job the owner added themselves, `addedBy` "candidate"), the title, the stage of the application
// holding its posting address when one does (applicationForJob, worded as "Your application · Drafted"), the reason line, the location line (an added
// job a location rule ruled out shows that rule there), the language rule for an added job it ruled out (languageRule), the posted line (how old the posting is against the snapshot's
// `today`, postedAge.ts; none when unknown) and the pay chip; every snapshot string is React text.
// The score's hint (FIT_HINT) shows on hover of the score and on keyboard focus of the card, and is every card's
// description for screen readers through one hidden copy; the icon and the visible hint are hidden from them, so the
// card's name reads rank, company, label, score, Top match, Added by me, skipped or expired, title, stage, reason, location, language, posted. Nothing inside the button is focusable.
// The Top match tag's hint (TOP_MATCH_HINT) opens over the card above the tag on hover of the tag and keyboard focus of
// the card, taking no room, and is a Top match card's second description through its own hidden copy.
// Each card is a button that opens the job's details in the one modal dialog. Escape and the close button both close
// it through the dialog's close event, which puts focus back on the card for that job: looked up by job id when the
// dialog closes, so it is the card on screen now, wherever a search or sort has moved it, else on `fallbackFocus`.
// The closed dialog keeps the last job's content, hidden, so opening never waits on that event. With no jobs there is
// no list, and the dialog stays.
// When that application is a draft, Review draft sits before Not for me under the card, and in the details, and opens
// Applications at it (ReviewDraft).
// A job that passed the rules but isn't scored yet (waitsToScore: its score chip says Not scored) has Score jobs before
// Not for me, which starts the Score jobs run (scoreFromCard), worded by how many jobs wait (`waiting`) and off while a
// run can't start, with the header's reason beside it (runButtonReason); a refusal shows where Not for me's does.
// "Not for me", a button under each card (in its list item, outside the card's button) and in the dialog, and the
// dialog's "This job is closed" hide the job, for that reason: the server answers the snapshot without it, which replaces the one shown (SnapshotChange), the dialog
// closes, and the Undo notice above the cards says which job was hidden, inside the status region, so the hide is
// announced. Focus goes to its Undo, or, for a reason that asks (HIDE_REASONS' asksWhy), to the first choice of the
// "What didn't work?" form (WhyForm) under the notice, outside the status region so its labels aren't read out as one.
// Done saves what was said on the hidden job and adds "Saved what didn't work." to the notice, with Ask Claude what to
// remember, which starts a Remember run for the job (off, with the reason beside it, while a run can't start; a
// refusal shows in the notice's alert); Skip, Escape or Done with nothing said just close the form. Either way the job
// stays hidden and focus goes to Undo. Undo puts the job back,
// the form going with the notice, and focuses its card, else the fallback. The notice stays until another hide or
// leaving the screen, and only while its job isn't among the snapshot's visible `jobs` again (undoStands), however it
// came back. `cards` lets the screen above focus a card, and `opener` lets it open a job's details from its own control.
// A job JobSleuth's own posting check flagged shows what it found (`findings`). A Top match's details say why it is one;
// the details decide that over `jobs`, not the cards shown, so a job opened through `opener` gets it too.
export function MatchCards({
  ranked,
  jobs,
  applications,
  targets,
  today,
  waiting,
  findings = [],
  fallbackFocus,
  cards: given,
  opener,
}: {
  ranked: RankedJob[];
  /** The snapshot's visible jobs, whatever is shown. */
  jobs: readonly Job[];
  /** The snapshot's applications, which say whether a job is already one, and at what stage. */
  applications: readonly Application[];
  targets: Snapshot["targets"];
  today: IsoDate;
  /** How many jobs wait to be scored (waitingToScore; null without a snapshot), for the Score jobs button's words. */
  waiting: number | null;
  findings?: readonly PostingFinding[];
  fallbackFocus?: RefObject<HTMLElement>;
  cards?: Cards;
  opener?: Opener;
}) {
  const [openJob, setOpenJob] = useState<Job | null>(null);
  const [hidden, setHidden] = useState<Hidden | null>(null);
  // A card's own Not for me or Score jobs refused, beside that card's buttons.
  const [refused, setRefused] = useState<{ jobId: string; problem: string } | null>(null);
  const change = useSnapshotChange();
  const { answer, start } = useRun();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const own = useRef(new Map<string, HTMLButtonElement>());
  const cards = given ?? own;
  const openId = useRef<string | null>(null);
  const firstWhy = useRef<HTMLInputElement>(null);
  // Where focus goes once the dialog closes on a hide: Undo, or the form's first choice. Null when it closed otherwise.
  const afterHide = useRef<RefObject<HTMLElement> | null>(null);
  const hintId = useId();
  const topHintId = useId();
  const scoreOffId = useId();
  // Why a run can't start now, beside each card's Score jobs while it is off, as the header's buttons say it.
  const runOff = runButtonReason(answer);

  // The control outside the cards that opened the dialog, which focus goes back to; null when a card opened it.
  const openedFrom = useRef<HTMLElement | null>(null);
  const open = (job: Job) => {
    openId.current = job.id;
    // The content is in place before showModal, so the dialog opens with focus on its close button.
    flushSync(() => setOpenJob(job));
    dialogRef.current?.showModal();
  };
  const focusCard = (jobId: string | null) => focusTarget<HTMLElement>(cards.current, jobId, fallbackFocus?.current ?? null)?.focus();
  // The card is gone once its job is hidden, so the dialog then hands focus to Undo or the form instead.
  const restoreFocus = () => {
    if (afterHide.current) afterHide.current.current?.focus();
    else if (openedFrom.current?.isConnected) openedFrom.current.focus();
    else focusCard(openId.current);
    afterHide.current = null;
    openedFrom.current = null;
  };
  if (opener)
    opener.current = (job, from) => {
      open(job);
      openedFrom.current = from;
    };
  const hide = async (job: Job, reason: HideReason) => {
    const done = await hideMatch(job.id, reason);
    if ("problem" in done) return done.problem;
    const { asksWhy } = HIDE_REASONS[reason];
    flushSync(() => {
      setHidden({ job, problem: null, asking: asksWhy, whyProblem: null, saved: false });
      setRefused(null);
      change(done.answer);
    });
    const next = asksWhy ? firstWhy : undoRef;
    // Closed while the server was asked, or hidden from its card, there is no close to come, so focus moves now.
    if (dialogRef.current?.open) {
      afterHide.current = next;
      dialogRef.current.close();
    } else next.current?.focus();
    return null;
  };
  const hideFromCard = async (job: Job) => {
    const problem = await hide(job, "not_for_me");
    if (problem !== null) setRefused({ jobId: job.id, problem });
  };
  const scoreFrom = async (job: Job) => {
    setRefused(null);
    const problem = await scoreFromCard(start);
    if (problem !== null) setRefused({ jobId: job.id, problem });
  };
  // The form closes, by Skip or once Done is saved; focus goes to Undo, still on screen.
  const closeWhy = (saved: boolean) => {
    flushSync(() => setHidden((h) => h && { ...h, asking: false, whyProblem: null, saved }));
    undoRef.current?.focus();
  };
  const saveWhy = async (job: Job, form: HTMLFormElement) => {
    const why = whyFromForm(new FormData(form));
    if (why === null) return closeWhy(false);
    const done = await noteWhy(job.id, why);
    if ("problem" in done) {
      setHidden((h) => h && { ...h, whyProblem: done.problem });
      return;
    }
    flushSync(() => change(done.answer));
    closeWhy(true);
  };
  const undo = async (job: Job) => {
    const done = await putBack(job.id);
    if ("problem" in done) {
      setHidden((h) => h && { ...h, problem: done.problem });
      return;
    }
    flushSync(() => {
      setHidden(null);
      change(done.answer);
    });
    focusCard(job.id);
  };
  const remember = async (job: Job) => {
    const refused = await rememberJob(job, start);
    setHidden((h) => h && { ...h, problem: refused });
  };
  const stands = hidden !== null && undoStands(hidden.job.id, jobs);

  return (
    <>
      {/* Always on the page, so screen readers announce what is put in it. */}
      <div className="undo" role="status">
        {stands && (
          <UndoNotice
            job={hidden.job}
            problem={hidden.problem}
            saved={hidden.saved}
            undoRef={undoRef}
            onUndo={() => void undo(hidden.job)}
            remember={{ off: runButtonReason(answer), onRemember: () => void remember(hidden.job) }}
          />
        )}
      </div>
      {stands && hidden.asking && (
        <WhyForm key={hidden.job.id} problem={hidden.whyProblem} firstRef={firstWhy} onDone={(form) => void saveWhy(hidden.job, form)} onSkip={() => closeWhy(false)} />
      )}
      {ranked.length > 0 && (
        <>
          <ol className="grid">
            {ranked.map(({ job, rank, top }) => {
              const fit = fitLabel(job);
              const age = postedAgeText(job.postedDate, today);
              const app = applicationForJob(job, applications);
              const language = languageRule(job);
              return (
                <li key={job.id}>
                  <button
                    type="button"
                    className="job"
                    aria-haspopup="dialog"
                    aria-describedby={top ? `${hintId} ${topHintId}` : hintId}
                    ref={(el) => {
                      if (el) cards.current.set(job.id, el);
                      else cards.current.delete(job.id);
                    }}
                    onClick={() => open(job)}
                  >
                    <span className="cardtop">
                      <span className="company">
                        <span className="rank">#{rank}</span> {job.company}
                      </span>
                      {fit && <FitChip label={fit} />}
                      <ScoreChip score={job.score} />
                      <span className="scorehint" aria-hidden="true">
                        {FIT_HINT}
                      </span>
                      {top && (
                        <span className="toptag">
                          {TOP_MATCH}
                          <span className="tophint" aria-hidden="true">
                            {TOP_MATCH_HINT}
                          </span>
                        </span>
                      )}
                      {job.addedBy === "candidate" && <span className="addedby">{ADDED_BY_ME}</span>}
                      {job.folderStatus && <span className="addedby">{FOLDER_STATUS[job.folderStatus]}</span>}
                    </span>
                    <span className="title">{job.title}</span>
                    {app && <span className="appstage">{applicationStageText(app)}</span>}
                    {fit?.line && <span className="reason">{fit.line}</span>}
                    <PlaceLine job={job} />
                    {language !== null && (
                      <span className="flag check">
                        <FlagIcon tone="check" />
                        {language}
                      </span>
                    )}
                    {age && <span className="posted">{age}</span>}
                    <PayChip pay={job.pay} targets={targets} />
                  </button>
                  <p className="notforme">
                    {app && isDraft(app) && <ReviewDraft app={app} />}
                    {waitsToScore(job) && (
                      <span onMouseDown={(event) => event.preventDefault()}>
                        <ScoreButton
                          waiting={waiting}
                          off={{ disabled: runOff !== null, "aria-describedby": runOff === null ? undefined : `${scoreOffId}-${job.id}` }}
                          onScore={() => void scoreFrom(job)}
                        />
                        {runOff !== null && <span id={`${scoreOffId}-${job.id}`}>{runOff}</span>}
                      </span>
                    )}
                    <button
                      type="button"
                      className="secondary"
                      aria-label={notForMeLabel(job)}
                      // Pressing it leaves focus where it is. A card with keyboard focus shows its score hint, which
                      // takes room; were the press to take focus, the hint would close and move this button out from
                      // under the pointer before the release, and the click would be lost.
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => void hideFromCard(job)}
                    >
                      {NOT_FOR_ME}
                    </button>
                    {refused?.jobId === job.id && <span role="alert">{refused.problem}</span>}
                  </p>
                </li>
              );
            })}
          </ol>
          <span id={hintId} hidden>
            {FIT_HINT}
          </span>
          <span id={topHintId} hidden>
            {TOP_MATCH_HINT}
          </span>
        </>
      )}
      <dialog ref={dialogRef} aria-labelledby="detail-title" onClose={restoreFocus}>
        {openJob && <JobDetails job={openJob} jobs={jobs} applications={applications} targets={targets} today={today} finding={findings.find(({ jobId }) => jobId === openJob.id)} onHide={hide} />}
      </dialog>
    </>
  );
}

/** The job just hidden, with whether its Undo failed, and, for a reason that asks, the "What didn't work?" form's state. */
interface Hidden {
  job: Job;
  problem: string | null;
  asking: boolean;
  whyProblem: string | null;
  saved: boolean;
}

/**
 * Which job was just hidden, as text, with Undo, and why Undo (or starting a Remember run) failed when it did; once
 * what didn't work is saved, that it was, and Ask Claude what to remember, off with `remember.off` beside it while a
 * run can't start.
 */
export function UndoNotice({
  job,
  problem,
  saved = false,
  undoRef,
  onUndo,
  remember,
}: {
  job: Job;
  problem: string | null;
  saved?: boolean;
  undoRef?: RefObject<HTMLButtonElement>;
  onUndo: () => void;
  remember?: { off: string | null; onRemember: () => void };
}) {
  const offId = useId();
  return (
    <p className="notice">
      <span>{hiddenNotice(job)}</span>{" "}
      <button ref={undoRef} type="button" className="clear" onClick={onUndo}>
        {UNDO}
      </button>
      {saved && <span> {WHY_SAVED}</span>}
      {saved && remember && (
        <span className="remember">
          <button type="button" className="secondary" disabled={remember.off !== null} aria-describedby={remember.off === null ? undefined : offId} onClick={remember.onRemember}>
            {REMEMBER}
          </button>
          {remember.off !== null && <span id={offId}>{remember.off}</span>}
        </span>
      )}
      {problem !== null && <span role="alert">{problem}</span>}
    </p>
  );
}

/**
 * "What didn't work? Check all that apply.": the offered choices as checkboxes, none checked, and the owner's own
 * words. Done hands over the form, Skip and Escape close it; a refusal of Done shows in an alert line and the form
 * stays. The fields are the browser's own, read once on Done, so it is hook-free.
 */
export function WhyForm({
  problem,
  firstRef,
  onDone,
  onSkip,
}: {
  problem: string | null;
  firstRef?: RefObject<HTMLInputElement>;
  onDone: (form: HTMLFormElement) => void;
  onSkip: () => void;
}) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onDone(event.currentTarget);
  };
  return (
    <form className="whyform" onSubmit={submit} onKeyDown={(event) => event.key === "Escape" && onSkip()}>
      <fieldset>
        <legend>{WHY_QUESTION}</legend>
        <span className="choices">
          {OFFERED_WHYS.map((key, i) => (
            <label key={key}>
              <input ref={i === 0 ? firstRef : undefined} type="checkbox" name="choices" value={key} /> {WHY_CHOICES[key].words}
            </label>
          ))}
        </span>
        <label className="words">
          {WHY_WORDS_LABEL}
          <textarea name="words" rows={3} maxLength={WHY_WORDS_MAX} />
        </label>
      </fieldset>
      <p className="whyactions">
        <button type="submit" className="primary">
          {DONE}
        </button>
        <button type="button" className="secondary" onClick={onSkip}>
          {SKIP}
        </button>
        {problem !== null && <span role="alert">{problem}</span>}
      </p>
    </form>
  );
}
