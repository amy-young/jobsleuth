import type { Database } from "bun:sqlite";
import { statSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  type ChangeChoice,
  DECISIONS,
  type DecisionKind,
  decisionFor,
  isGoing,
  isProfileSection,
  type ProfileChange,
  type Question,
  type QuestionItem,
  type RefusalReason,
  type Refresh,
  type RulePlace,
  type Run,
  type RunAnswer,
  type RunType,
  RUN_TYPES,
  type SuggestionOutcome,
} from "../shared/run";
import { interruptLeftovers, saveRun, waitingRun } from "./db";
import { pageSnapshot } from "./hiddenJobs";
import { rememberCarryOn } from "./remember";
import { answerPrompt, changePrompt, claudeArgs, claudeProgram, decisionPrompt, EXPORTER, pythonProgram } from "./claudeCommand";
import { type ClaudeTrouble, claudeReader, questionFrom, refusalFor, sessionId, wanted } from "./claudeStream";
import { type Judge, openPermissions, type Reply } from "./permissionPrompt";
import { draftedDocuments } from "./documents";
import { localLink } from "./localLink";
import { type Approval, decide, draftFilesIn, fold, placeEdits, placesFor, readFolderRaw, readPlace, RULE_PLACES, type ToolRequest } from "./runPolicy";
import { saveChange } from "./profileChange";
import { claudeProblem, EXPORT_STOPPED, exportedElsewhere, exportFailed, exportUnusable, pythonProblem, troubleMessage } from "./runTrouble";
import { uncheckedPostings, waitingToScore } from "../shared/snapshot";
import { DRAIN_MS, eachLine, endKeeper, type Keeper, startKeeper } from "./keeper";
import { EXPORTED_SNAPSHOT, jobSearchDir, needsFolder, readSnapshot, snapshotPath } from "./snapshot";
import { createWork, type Work } from "./work";
import { type Baseline, baselineOf, changesBetween } from "./runChanges";

// The one run: what is going on, starting it and stopping it. It lives here in the server, so the page can be
// reloaded or closed without touching it. Claude Code runs under a keeper (runKeeper.ts); once it has finished, the
// run's last step is AI Job Search's own exporter, under a keeper too, which refreshes the snapshot the screens read
// (for each type whose RUN_TYPES entry `exports`: not Remember, which changes no job).
// Each run is saved in the database as it starts and as it ends. Closing JobSleuth stops the run as Stop does
// (closing.ts), so it is saved as stopped; one cut off by a crash or a kill shows as interrupted.
//
// When Claude asks the owner a question, the run waits: JobSleuth holds the question at the hook, saves the run as
// waiting with the question and Claude's conversation, and ends Claude Code. Nothing runs while it waits, so closing
// JobSleuth leaves it waiting, and the next start finds it saved. The owner's answer starts Claude Code again on that
// conversation (`--resume`), with the same arguments and protections as at the start; End run is Stop.
//
// Two of an Apply run's questions are JobSleuth's own decisions (DECISIONS): the same wait, with JobSleuth's two
// choices. Declining ends the run here, with nothing more started; going on carries it on with JobSleuth's own words,
// and going on at the fit check is the owner's approval for the run to write its draft (`drafting`). The third
// decision comes from Claude's Edit of a profile file, which the policy holds as a proposal: the same wait, with the
// exact change. Approve carries the run on with the approval of that one change (`approved`); Decline carries it on
// without. Each change a Remember run suggests to the search rules waits the same way, one at a time: Save this carries
// it on with the approval, and Not now without, and the run's `suggestions` say what became of each. The words that
// carry a run on after a change hold the change itself (changePrompt; rememberCarryOn, with every suggestion so far),
// since the conversation resumed has no record of the Edit; an Apply run that ends without making a change the owner
// approved says so (DECISIONS' `unmade`), and a Remember run's suggestion says `unmade`.
//
// A My profile change run (`change`) never waits and never writes: each Edit the policy would propose is held on the
// run's change set instead (`hold`), with the version of its file, and Claude is told it is held and carries on. Once
// Claude has finished, the set waits for the owner, who answers it once (`answerChange`): Approve has JobSleuth make
// every held edit itself, all or none (profileChange.ts); Change my request and Decline save nothing. Any other ending,
// Stop and closing JobSleuth among them, leaves the files as they were.

/**
 * The command each run type gives Claude Code; a focus, or Apply's or Add a job's posting address, follows it after a
 * space. Remember has none: it starts with JobSleuth's own words and data (remember.ts).
 */
const COMMANDS: Partial<Record<RunType, string>> = { rank: "/rank", scrape: "/job-scraper", apply: "/apply", add: "/add-job" };

/**
 * Add a job's line for a posting whose page couldn't be read: /add-job, the posting address (postingLink's, one word),
 * then the text the owner pasted, already cleaned to one line, which /add-job sends to the posting check as data.
 */
export const addJobLine = (url: string, text: string) => `${COMMANDS.add} ${url} ${text}`;

export interface Runs {
  answer(): RunAnswer;
  /**
   * Starts a run, with a focus already cleaned, a posting address already checked or a hidden job's id (or null); or
   * says why it can't, when one is going already or runs are unavailable. `input`, when given, is Claude Code's first
   * line in place of the command and focus; a type with no command needs it. A My profile change run is given its
   * section as its focus and the owner's request, already cleaned.
   */
  start(type: RunType, focus?: string | null, input?: string, request?: string): string | null;
  /** The owner's answer to the change set the ended change run `id` holds; or why it can't be taken. */
  answerChange(id: string, choice: ChangeChoice): string | null;
  /** The owner's answer to a waiting request; false when no such request is waiting. */
  answerAsk(id: string, allow: boolean): boolean;
  /**
   * The owner's answers to the waiting question, one per item, already cleaned, which carry the run on; or why they
   * can't be taken.
   */
  answerQuestion(id: string, answers: string[]): string | null;
  /** Asks the run to stop, or ends a waiting one; false when none is going. */
  stop(): boolean;
  /** Stops a running run and waits for it to end. A waiting run stays waiting. */
  close(): Promise<void>;
}

const DENIED = "The owner denied this. Carry on without it.";
const GONE: Reply = { allow: false, message: "The run is ending." };
const NOT_ASKED = "JobSleuth couldn't pass this question on to the owner. Make your best judgement and carry on.";
const NOT_WAITING = "That question isn't waiting for an answer any more.";
const CHANGE_NOT_WAITING = "That change isn't waiting for an answer any more.";
/** What Claude is told of an Edit held in a change run, which it sees as refused. */
const HELD =
  "JobSleuth holds this change for the owner to approve with the others. It isn't saved. Make any other Edit the request needs, in each place that holds it, then finish.";

/** Why a run ended at a question was stopped, for the history. */
const endedAtQuestion = (question: Question) => `Ended while Claude waited for an answer to “${question.items[0]!.question}”.`;

/**
 * The run, for this server process. Any run saved as running or stopping belongs to an earlier one that was cut off:
 * interrupted. A run saved as waiting is the run again, still waiting.
 */
export function createRuns(db: Database, work: Work = createWork()): Runs {
  interruptLeftovers(db);
  const saved = waitingRun(db);
  let run: Run | null = saved?.run ?? null;
  /**
   * The conversation Claude Code is having for the run, from its output or a hook call, whichever comes first: the hook
   * can arrive before the output says; a waiting run resumes it.
   */
  let session: string | null = saved?.session ?? null;
  /** The snapshot before the run, for a type that counts what it changed (RUN_TYPES' tally); null when it couldn't be read. */
  let baseline: Baseline | null = saved?.baseline ?? null;
  /** When the first of the cards up now went up, in ms. */
  let cardsSince = 0;
  /**
   * The owner's approval of a proposed change, for the Claude Code started with it, which may make that change once.
   * Never saved: a run that is closed while running is stopped, so nothing resumes it.
   */
  let approved: Approval | null = null;
  /** Whether a profile approval ended unused in this run, so the run's ending says that change wasn't made. */
  let unmade = false;
  let keeper: Keeper | null = null;
  /** The Claude Code that was ended for a question, so its end leaves the run waiting. */
  let parked: Keeper | null = null;
  let ended: Promise<void> = Promise.resolve();
  /** The run's folder, as it was when it started. */
  let folder = "";
  /** The requests on cards, by card id, with what answers each. */
  const waiting = new Map<string, { request: ToolRequest; settle: (reply: Reply) => void }>();
  /** The run's refusals by tool use id, so one reported again, by Claude Code or JobSleuth, shows once. */
  const refusals = new Map<string, Run["refused"][number]>();
  /** The tool use ids of a change run's held edits: each held once, and never listed as refused. */
  const held = new Set<string>();

  const unavailable = needsFolder;
  work.add(() => (run && isGoing(run) ? `${RUN_TYPES[run.type].name} ${run.status === "waiting" ? "is waiting for your answer" : "is running"}.` : null));

  function start(type: RunType, focus: string | null = null, input?: string, request?: string): string | null {
    const reason = work.busy() ?? unavailable();
    if (reason !== null) return reason;
    const command = COMMANDS[type];
    const line = input ?? (command && (focus ? `${command} ${focus}` : command));
    if (!line) return `${RUN_TYPES[type].name} needs what it starts with.`;
    // From here on there is a run, so whatever goes wrong shows in the one place a run shows.
    const started: Run = {
      id: crypto.randomUUID(),
      type,
      focus,
      drafting: null,
      status: "running",
      startedAt: new Date().toISOString(),
      endedAt: null,
      step: null,
      asks: [],
      refused: [],
      question: null,
      summary: null,
      problem: null,
      refresh: null,
      documents: null,
      suggestions: [],
      change: type === "change" && isProfileSection(focus) && request ? { section: focus, request, missing: missingPlaces(type, focus), edits: [], outcome: "suggesting", problem: null } : null,
      changes: null,
      waited: { ms: 0, since: null },
    };
    if (type === "change" && !started.change) return `${RUN_TYPES.change.name} needs a section and a request.`;
    run = started;
    session = null;
    approved = null;
    unmade = false;
    baseline = RUN_TYPES[type].tally ? baselineNow() : null;
    saveRun(db, started, null, baseline);
    refusals.clear();
    held.clear();
    ended = launch(started, line);
    return null;
  }

  /**
   * Starts Claude Code for the run, with this first line of input, carrying on the `resume` conversation when given.
   * Gives what settles once the run has ended, or is left waiting at a question.
   */
  function launch(going: Run, input: string, resume?: string): Promise<void> {
    let permissions: ReturnType<typeof openPermissions> | null = null;
    try {
      folder = jobSearchFolder();
      permissions = openPermissions(judge);
      const program = claudeProgram(process.env.CLAUDE_PATH);
      if (!Array.isArray(program)) throw new Error(claudeProblem(program));
      const claude = (keeper = startKeeper(folder, [...program, ...claudeArgs(going.type, permissions.relay, resume, going.drafting !== null)], input, process.env));
      const closing = permissions;
      return follow(going, claude, refuse, (id) => (session = id))
        .then(async (outcome) => {
          // Ended for a question: the run was saved as waiting, unless ending Claude Code may have left something running.
          const exports = outcome.status === "finished" && RUN_TYPES[going.type].exports;
          const { status, problem } = claude === parked ? stopped(claude) : exports ? await refresh(going) : outcome;
          if (claude === parked && status === "stopped") return;
          finish(going, status, problem);
        })
        .finally(() => {
          settleAll();
          closing.close();
        });
    } catch (err) {
      permissions?.close();
      finish(going, "failed", (err as Error).message);
      return Promise.resolve();
    }
  }

  /**
   * Every run ends here, whichever way it ends, and is saved as it ended. An Apply run that finished after Draft it is
   * saved with the CV and cover letter it drafted, as the folder shows them. A run that never made a profile change the
   * owner approved says so, whatever Claude wrote; a suggestion still waiting was never answered.
   */
  function finish(ending: Run, status: Outcome["status"], problem: string | null = null): void {
    endWait(ending);
    if (status === "finished" && ending.type === "apply" && ending.drafting) ending.documents = draftedDocuments(folder, ending.drafting);
    dropApproval();
    mark(ending, "waiting", "unanswered");
    if (ending.change?.outcome === "suggesting") ending.change.outcome = status !== "finished" ? "unanswered" : ending.change.edits.length > 0 ? "waiting" : "none";
    const missed = unmade ? DECISIONS.profile.unmade : null;
    ending.status = status;
    ending.problem = problem && missed ? `${problem} ${missed}` : (problem ?? missed);
    ending.question = null;
    ending.endedAt = new Date().toISOString();
    saveRun(db, ending);
  }

  /** Ends the owner's approval with the Claude Code it was for. One never used means its change wasn't made. */
  function dropApproval(): void {
    if (approved?.use === null && run) {
      if (decisionFor(approved.change) === "profile") unmade = true;
      else mark(run, "approved", "unmade");
    }
    approved = null;
  }

  /** Records a refusal once. One JobSleuth only heard of from Claude Code takes the reason JobSleuth learns later. */
  function refuse(id: string, what: string, reason: RefusalReason): void {
    if (!run || held.has(id)) return;
    const known = id ? refusals.get(id) : undefined;
    if (known) {
      if (known.reason === "other") known.reason = reason;
      return;
    }
    const refusal = { what, reason };
    run.refused.push(refusal);
    if (id) refusals.set(id, refusal);
  }

  /** JobSleuth's policy, for the run as it is now, then the owner. Through the hook, only a refusal counts. */
  const judge: Judge = async (request, via, cancelled) => {
    const going = run;
    if (!going) return GONE;
    const decision = decide(request, folder, { ...going, approved });
    if (decision.verdict === "deny") {
      refuse(request.id, refusalFor(request.tool, request.input), decision.reason);
      return { allow: false, message: decision.message };
    }
    // A posting read the policy allows is never of a page on this computer or the home network.
    if (decision.verdict === "allow" && decision.reads) {
      const local = await localLink(decision.reads);
      if (going.status !== "running") return GONE;
      if (local !== null) {
        refuse(request.id, refusalFor(request.tool, request.input), "never");
        return { allow: false, message: local };
      }
    }
    session = sessionId(request.session) ?? session;
    if (decision.verdict === "propose") {
      if (going.status !== "running") return GONE;
      if (going.change) return hold(going.change, request.id, decision.change);
      if (session !== null) return park(going, [proposalItem(decision.change)], decisionFor(decision.change), decision.change);
      refuse(request.id, refusalFor(request.tool, request.input), "other");
      return { allow: false, message: NOT_ASKED };
    }
    if (decision.verdict === "allow" && decision.spends && approved?.use === null) {
      approved.use = request.id;
      mark(going, "approved", "saved");
    }
    const question = questionFrom(request.tool, request.input);
    if (question !== null) {
      if (going.status !== "running") return GONE;
      if (question !== "unreadable" && session !== null) return park(going, question, decisionIn(going, question));
      refuse(request.id, refusalFor(request.tool, request.input), "other");
      return { allow: false, message: NOT_ASKED };
    }
    if (via === "hook" || decision.verdict === "allow") return { allow: true };
    if (going.status !== "running") return GONE;
    return new Promise<Reply>((resolve) => {
      const id = crypto.randomUUID();
      if (going.asks.length === 0) cardsSince = Date.now();
      going.asks.push({ id, ...wanted(request.tool, request.input) });
      const settle = (reply: Reply) => {
        waiting.delete(id);
        const up = going.asks.length;
        going.asks = going.asks.filter((ask) => ask.id !== id);
        // The last card answered ends the wait the first began, so cards up together count once.
        if (up > 0 && going.asks.length === 0) addWait(going, cardsSince, Date.now());
        resolve(reply);
      };
      waiting.set(id, { request, settle });
      cancelled.addEventListener("abort", () => settle(GONE));
    });
  };

  /**
   * Holds a change run's Edit on its change set, once for each tool call (the hook and the prompt tool judge the same
   * one), with the version of its file as it is now, and tells Claude it is held: Claude Code sees a refusal, so nothing
   * is written.
   */
  function hold(change: NonNullable<Run["change"]>, id: string, edit: ProfileChange): Reply {
    if (!held.has(id)) {
      const read = readFolderRaw(folder, edit.file);
      // The policy has just judged it against this text, so it fits; its lines are what the owner is shown.
      const made = "problem" in read ? null : placeEdits(fold(read.raw), [{ place: edit.place!, was: fold(edit.old), will: fold(edit.new) }]);
      if ("problem" in read || made === null) return { allow: false, message: `JobSleuth couldn't read ${edit.file}, so it can't hold this change.` };
      held.add(id);
      change.edits.push({ place: edit.place!, file: edit.file, old: edit.old, new: edit.new, version: read.version, lines: made.lines[0]! });
    }
    return { allow: false, message: HELD };
  }

  /**
   * The owner's answer to the change set of the change run that has ended, once, while it waits: Approve saves every
   * held edit, all or none (saveChange), and records whether it did; Change my request and Decline save nothing. The
   * one setter of an answered change's outcome.
   */
  function answerChange(id: string, choice: ChangeChoice): string | null {
    const change = run?.id === id && !isGoing(run) ? run.change : null;
    if (change?.outcome !== "waiting") return CHANGE_NOT_WAITING;
    if (choice === "approve") {
      const saved = saveChange(folder, change);
      change.outcome = "written" in saved ? "saved" : "stale" in saved ? "stale" : "notSaved";
      change.problem = "written" in saved ? null : saved.problem;
    } else change.outcome = choice === "reword" ? "reworded" : "declined";
    saveRun(db, run!);
    return null;
  }

  function answerAsk(id: string, allow: boolean): boolean {
    const card = waiting.get(id);
    if (!card) return false;
    const { request, settle } = card;
    // The policy has the last word: what it refuses now, Allow can't change.
    const decision = allow && run ? decide(request, folder, { ...run, approved }) : null;
    if (decision?.verdict === "deny") {
      refuse(request.id, refusalFor(request.tool, request.input), decision.reason);
      settle({ allow: false, message: decision.message });
    } else if (decision?.verdict === "allow" || decision?.verdict === "ask") {
      settle({ allow: true });
    } else {
      refuse(request.id, refusalFor(request.tool, request.input), "denied");
      settle({ allow: false, message: DENIED });
    }
    return true;
  }

  /**
   * Holds Claude's question and leaves the run waiting for the owner: saved first, so a crash from here on leaves it
   * waiting, then Claude Code is ended. The reply comes once Claude Code has gone, so it never reaches Claude. One of
   * JobSleuth's decisions offers JobSleuth's two choices in place of Claude's, and a profile or rule decision carries the change.
   * Any approval the ended Claude Code had goes with it.
   */
  function park(going: Run, items: QuestionItem[], decision: DecisionKind | null, proposal?: ProfileChange): Promise<Reply> {
    const claude = (parked = keeper!);
    going.status = "waiting";
    going.question = decision
      ? {
          id: crypto.randomUUID(),
          items: [{ ...items[0]!, options: [DECISIONS[decision].go, DECISIONS[decision].decline].map((label) => ({ label, description: null })), multiSelect: false }],
          decision,
          ...(proposal && { proposal }),
        }
      : { id: crypto.randomUUID(), items };
    dropApproval();
    if (proposal && decision === "rule") going.suggestions.push({ change: proposal, outcome: "waiting" });
    settleAll("stopped");
    // Saved with the run, so the wait counts across JobSleuth closing.
    going.waited.since = new Date().toISOString();
    saveRun(db, going, session);
    endKeeper(claude);
    return claude.exited.then(() => GONE);
  }

  function answerQuestion(id: string, answers: string[]): string | null {
    const going = run;
    if (going?.status !== "waiting" || going.question?.id !== id) return NOT_WAITING;
    const { items, decision, proposal } = going.question;
    const choice = decision ? DECISIONS[decision] : null;
    if (choice && (answers.length !== 1 || (answers[0] !== choice.go && answers[0] !== choice.decline))) return `Choose ${choice.go} or ${choice.decline}.`;
    if (answers.length !== items.length) return "Answer each of Claude's questions once.";
    endWait(going);
    const declined = choice !== null && answers[0] === choice.decline;
    const summary = declined ? choice.ended : null;
    if (summary !== null) {
      // Ended here, once the Claude Code that asked has gone, with nothing more started and the folder as it was.
      going.status = "stopping";
      ended = ended.then(() => {
        going.summary = summary;
        finish(going, "finished");
      });
      return null;
    }
    const reason = unavailable();
    if (reason !== null) return reason;
    const chose = declined ? "decline" : "go";
    if (decision === "rule") mark(going, "waiting", declined ? "declined" : "approved");
    const prompt =
      decision === "rule"
        ? rememberCarryOn(jobSearchDir()!, going.suggestions, chose)
        : proposal
          ? changePrompt(proposal, chose)
          : decision === "posting" || decision === "draft"
            ? decisionPrompt(decision)
            : answerPrompt(items, answers);
    // The approval to write the draft, with what it doesn't hand over, saved with the run before Claude Code carries on.
    if (decision === "draft") going.drafting = draftFilesIn(jobSearchDir()!);
    // The approval of this one proposed change, for the Claude Code carrying on.
    if (proposal && !declined) approved = { change: proposal, use: null };
    const resume = session!;
    going.status = "running";
    going.question = null;
    going.step = "Carrying on with your answer";
    saveRun(db, going);
    // After the Claude Code that asked has gone; pressing Stop meanwhile ends the run instead.
    ended = ended.then(() => {
      if (going.status === "running") return launch(going, prompt, resume);
      if (going.status === "stopping") finish(going, "stopped");
    });
    return null;
  }

  /**
   * Sets the outcome of the run's suggestion that has `from` to `to`: only ever the last one, since a suggestion is
   * answered, and its approval used or dropped, before the next is made.
   */
  function mark(going: Run, from: SuggestionOutcome, to: SuggestionOutcome): void {
    const last = going.suggestions.at(-1);
    if (last?.outcome === from) last.outcome = to;
  }

  /** Ends every waiting card. Given a reason, each is first listed as refused for it. */
  function settleAll(reason?: RefusalReason): void {
    for (const { request, settle } of [...waiting.values()]) {
      if (reason) refuse(request.id, refusalFor(request.tool, request.input), reason);
      settle(GONE);
    }
  }

  /**
   * The run's last step once Claude has finished: the exporter, in the folder, from a list of arguments, without
   * SNAPSHOT_PATH. It runs under a keeper that becomes the run's, so Stop and closing JobSleuth end it too. Whatever
   * becomes of it is recorded in `refresh`; the run still counts as finished unless Stop was pressed.
   */
  async function refresh(going: Run): Promise<Outcome> {
    going.refresh = { status: "refreshing" };
    const program = pythonProgram(process.env.PYTHON_PATH);
    if (!Array.isArray(program)) {
      going.refresh = { status: "failed", message: pythonProblem(program) };
      return FINISHED;
    }
    const { SNAPSHOT_PATH: _, ...env } = process.env;
    const exporter = (keeper = startKeeper(folder, [...program, EXPORTER], "", env));
    let lastError = "";
    const output = Promise.all([
      eachLine(exporter.stdout, () => {}),
      eachLine(exporter.stderr, (line) => {
        if (line.trim()) lastError = line;
      }),
    ]);
    await exporter.exited;
    await Promise.race([output, Bun.sleep(DRAIN_MS)]);
    if (going.status === "stopping") {
      going.refresh = { status: "failed", message: EXPORT_STOPPED };
      return stopped(exporter);
    }
    going.refresh = exported(going, exporter.exitCode, lastError);
    return FINISHED;
  }

  /**
   * What became of an export that ended by itself with this code. Once it is usable, what the run changed is counted
   * against the snapshot before it (changesBetween), for a type that counts and when that one could be read.
   */
  function exported(going: Run, code: number | null, lastError: string): Refresh {
    if (code !== 0) return { status: "failed", message: exportFailed(lastError) };
    const path = join(folder, EXPORTED_SNAPSHOT);
    const answer = readSnapshot(path, "own");
    if ("problem" in answer) return { status: "failed", message: exportUnusable(path, answer.problem) };
    const { tally } = RUN_TYPES[going.type];
    going.changes = tally && baseline ? changesBetween(tally, baseline, answer.snapshot) : null;
    const read = snapshotPath().path;
    if (resolve(read) !== resolve(path)) return { status: "elsewhere", message: exportedElsewhere(path, read) };
    return { status: "done", waiting: waitingToScore(answer.snapshot), unchecked: uncheckedPostings(pageSnapshot(answer, db).snapshot.jobs) };
  }

  function stop(): boolean {
    const going = run;
    if (!going || !isGoing(going)) return false;
    if (going.status === "waiting") {
      // Nothing is running, once the Claude Code that asked has gone.
      const problem = endedAtQuestion(going.question!);
      going.status = "stopping";
      ended = ended.then(() => finish(going, "stopped", problem));
      return true;
    }
    going.status = "stopping";
    settleAll("stopped");
    endKeeper(keeper!);
    return true;
  }

  async function close(): Promise<void> {
    if (run?.status === "running") stop();
    await ended;
  }

  return { answer: () => ({ unavailable: unavailable(), run }), start, answerChange, answerAsk, answerQuestion, stop, close };
}

/** The places a run of this type and focus may change that aren't in the job-search folder now (readPlace), with their files. */
function missingPlaces(type: RunType, focus: string | null): { place: RulePlace; file: string }[] {
  const folder = jobSearchDir()!;
  return placesFor({ type, focus })
    .filter((place) => readPlace(folder, place) === null)
    .map((place) => ({ place, file: RULE_PLACES[place].file }));
}

/** The exported snapshot as it is now, as a run's baseline; null when it can't be read. */
function baselineNow(): Baseline | null {
  const answer = readSnapshot(join(jobSearchDir()!, EXPORTED_SNAPSHOT), "own");
  return "problem" in answer ? null : baselineOf(answer.snapshot);
}

/** Adds the time from `from` to `to`, in ms, to what the run waited, unless that isn't known; a clock gone back adds nothing. */
function addWait(run: Run, from: number, to: number): void {
  if (run.waited.ms !== null) run.waited.ms += Math.max(0, to - from);
}

/** Ends the run's wait at a question, if it is at one, counting it up to now. */
function endWait(run: Run): void {
  if (run.waited.since === null) return;
  addWait(run, Date.parse(run.waited.since), Date.now());
  run.waited.since = null;
}

/**
 * Which of JobSleuth's decisions Claude's question is, if any: in an Apply run, a single question under one of
 * DECISIONS' headers; the fit check only until the owner has chosen Draft it.
 */
function decisionIn(run: Run, items: QuestionItem[]): DecisionKind | null {
  if (run.type !== "apply" || items.length !== 1) return null;
  const { header } = items[0]!;
  if (header === DECISIONS.posting.header) return "posting";
  return header === DECISIONS.draft.header && !run.drafting ? "draft" : null;
}

/** The one question of a profile or rule decision: which file, in JobSleuth's own words. The change itself is the proposal. */
const proposalItem = (change: ProfileChange): QuestionItem => ({
  question: `${change.place === undefined ? "Add this to" : "Save this to"} ${change.file}?`,
  header: null,
  options: [],
  multiSelect: false,
});

/** How a run ends. */
type Outcome = { status: "finished" | "stopped" | "failed"; problem: string | null };
const FINISHED: Outcome = { status: "finished", problem: null };

/**
 * The job-search folder. Throws an error whose message is fit to show when there is none, or when it isn't an AI Job
 * Search folder: one without the exporter, the one file of its that JobSleuth relies on.
 */
function jobSearchFolder(): string {
  const folder = jobSearchDir()!;
  const found = (path: string) => statSync(path, { throwIfNoEntry: false });
  if (!found(folder)?.isDirectory()) throw new Error(troubleMessage("folderMissing", { path: folder }));
  if (!found(join(folder, EXPORTER))?.isFile()) throw new Error(troubleMessage("notJobSearch", { path: folder }));
  return folder;
}

/** Keeps the run up to date from its keeper's output until the keeper has ended, and says how Claude's part ended. */
async function follow(
  run: Run,
  keeper: Keeper,
  refuse: (id: string, what: string, reason: RefusalReason) => void,
  onSession: (id: string) => void,
): Promise<Outcome> {
  const read = claudeReader();
  let result: { failed: boolean; text: string } | undefined;
  let trouble: ClaudeTrouble | undefined;
  let lastError = "";

  const output = eachLine(keeper.stdout, (line) => {
    const progress = read(line);
    if (progress.step !== undefined) run.step = progress.step;
    for (const { id, what } of progress.refused ?? []) refuse(id, what, "other");
    if (progress.result) result = progress.result;
    if (progress.trouble) trouble = progress.trouble;
    if (progress.session) onSession(progress.session);
  });
  const errors = eachLine(keeper.stderr, (line) => {
    if (line.trim()) lastError = line;
  });

  await keeper.exited;
  await Promise.race([Promise.all([output, errors]), Bun.sleep(DRAIN_MS)]);

  if (result && !result.failed) run.summary = result.text || null;
  if (run.status === "stopping") return stopped(keeper);
  if (result && !result.failed) return FINISHED;
  return { status: "failed", problem: troubleMessage(trouble ?? "failed", { quoted: result?.text || lastError }) };
}

/** How a run ends once Stop has ended this keeper. */
function stopped(keeper: Keeper): Outcome {
  // A killed keeper takes its program with it on Windows (see processTree.ts); elsewhere it may have left some behind.
  if (keeper.signalCode === "SIGKILL" && process.platform !== "win32") {
    return { status: "failed", problem: "JobSleuth couldn't confirm that everything the run started has ended." };
  }
  return { status: "stopped", problem: null };
}
