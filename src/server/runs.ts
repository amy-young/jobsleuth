import type { Database } from "bun:sqlite";
import { statSync } from "node:fs";
import { join, resolve } from "node:path";
import { DECISIONS, type DecisionKind, isGoing, type PostingCheck, type ProfileChange, type Question, type QuestionItem, type RefusalReason, type Refresh, type Run, type RunAnswer, type RunType, RUN_TYPES } from "../shared/run";
import { postingLink } from "../shared/safeLink";
import { interruptLeftovers, savePostingCheck, saveRun, waitingRun } from "./db";
import { pageSnapshot } from "./hiddenJobs";
import { type CheckOutcome, readGuard } from "./postingChecks";
import { answerPrompt, claudeArgs, claudeProgram, decisionPrompt, EXPORTER, pythonProgram } from "./claudeCommand";
import { type ClaudeTrouble, claudeReader, questionFrom, refusalFor, sessionId, wanted } from "./claudeStream";
import { type Judge, openPermissions, type Reply } from "./permissionPrompt";
import { draftedDocuments } from "./documents";
import { type Approval, decide, draftFilesIn, postingRead, type ToolRequest } from "./runPolicy";
import { claudeProblem, EXPORT_STOPPED, exportedElsewhere, exportFailed, exportUnusable, pythonProblem, troubleMessage } from "./runTrouble";
import { type Job, uncheckedPostings } from "../shared/snapshot";
import { EXPORTED_SNAPSHOT, jobSearchDir, readSnapshot, snapshotPath } from "./snapshot";

// The one run: what is going on, starting it and stopping it. It lives here in the server, so the page can be
// reloaded or closed without touching it. Claude Code runs under a keeper (runKeeper.ts); once it has finished, the
// run's last step is AI Job Search's own exporter, under a keeper too, which refreshes the snapshot the screens read.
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
// without.
//
// JobSleuth's own posting check (Check them now) isn't a run, but only one thing goes at a time, so it is held here
// too: no run starts while it checks, and it doesn't start while a run is going or waiting. It checks one job's posting
// at a time with AI Job Search's own pipe (postingRead), under a keeper, so closing JobSleuth ends it as it ends a run.
// What it finds is kept in posting_checks, which the page's view of the snapshot lays over it (pageSnapshot); it is
// never saved in `runs`, and it doesn't start Claude Code.

/** The command each run type gives Claude Code; a focus, or Apply's posting address, follows it after a space. */
const COMMANDS: Record<RunType, string> = { rank: "/rank", scrape: "/job-scraper", apply: "/apply" };

/**
 * JobSleuth's own folder, where a keeper starts. Never the job-search folder: Bun reads .env and bunfig.toml from
 * where it starts, so that folder could hand an API key to the run or have the keeper run code.
 */
const ROOT = join(import.meta.dir, "../..");
const KEEPER = join(import.meta.dir, "runKeeper.ts");

/** How long Stop waits for a keeper to end its run before ending the keeper. Stop has 10 seconds in all. */
const STOP_GRACE_MS = 8_000;
/** How long to wait for the last of the output once the keeper has gone. */
const DRAIN_MS = 1_000;
/** How long one posting's check may take before it counts as not loaded. */
const CHECK_MS = 60_000;
/** How much of the posting guard's output is read; its verdict and findings come first. */
const MAX_GUARD_OUTPUT = 2 * 1024 * 1024;
const UNLOADED: CheckOutcome = { result: "unloaded" };

export interface Runs {
  answer(): RunAnswer;
  /**
   * Starts a run, with a focus already cleaned or a posting address already checked (or null); or says why it can't,
   * when one is going already or runs are unavailable.
   */
  start(type: RunType, focus?: string | null): string | null;
  /** The owner's answer to a waiting request; false when no such request is waiting. */
  answerAsk(id: string, allow: boolean): boolean;
  /**
   * The owner's answers to the waiting question, one per item, already cleaned, which carry the run on; or why they
   * can't be taken.
   */
  answerQuestion(id: string, answers: string[]): string | null;
  /** Asks the run to stop, or ends a waiting one; false when none is going. */
  stop(): boolean;
  /**
   * Starts JobSleuth's own check of these jobs' postings, the snapshot's jobs that still need one; or says why it
   * can't, when a run or a check is going or runs are unavailable.
   */
  checkPostings(jobs: Job[]): string | null;
  /** Stops a running run and waits for it to end. A waiting run stays waiting. Ends a posting check. */
  close(): Promise<void>;
}

const DENIED = "The owner denied this. Carry on without it.";
const GONE: Reply = { allow: false, message: "The run is ending." };
const NOT_ASKED = "JobSleuth couldn't pass this question on to the owner. Make your best judgement and carry on.";
const NOT_WAITING = "That question isn't waiting for an answer any more.";

/** Why a run ended at a question was stopped, for the history. */
const endedAtQuestion = (question: Question) => `Ended while Claude waited for an answer to “${question.items[0]!.question}”.`;

/**
 * The run, for this server process. Any run saved as running or stopping belongs to an earlier one that was cut off:
 * interrupted. A run saved as waiting is the run again, still waiting.
 */
export function createRuns(db: Database): Runs {
  interruptLeftovers(db);
  const saved = waitingRun(db);
  let run: Run | null = saved?.run ?? null;
  /**
   * The conversation Claude Code is having for the run, from its output or a hook call, whichever comes first: the hook
   * can arrive before the output says; a waiting run resumes it.
   */
  let session: string | null = saved?.session ?? null;
  /**
   * The owner's approval of a profile change, for the Claude Code started with it, which may make that change once.
   * Never saved: a run that is closed while running is stopped, so nothing resumes it.
   */
  let approved: Approval | null = null;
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
  /** The posting check going on now, or the last one to end; its keeper while one posting is being checked. */
  let check: PostingCheck | null = null;
  let checker: Keeper | null = null;
  let checked: Promise<void> = Promise.resolve();
  let closing = false;

  const unavailable = () => (jobSearchDir() ? null : "Set JOB_SEARCH_DIR to your AI Job Search folder to use this.");
  const busy = (going: Run) => `${RUN_TYPES[going.type].name} ${going.status === "waiting" ? "is waiting for your answer" : "is running"}.`;

  function start(type: RunType, focus: string | null = null): string | null {
    if (run && isGoing(run)) return busy(run);
    if (check?.status === "checking") return "JobSleuth is checking job postings. It can start a run once that's done.";
    const reason = unavailable();
    if (reason !== null) return reason;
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
    };
    run = started;
    session = null;
    approved = null;
    saveRun(db, started);
    refusals.clear();
    ended = launch(started, focus ? `${COMMANDS[type]} ${focus}` : COMMANDS[type]);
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
      const claude = (keeper = startKeeper(folder, [[...program, ...claudeArgs(going.type, permissions.relay, resume, going.drafting !== null, approved !== null)]], input, process.env));
      const closing = permissions;
      return follow(going, claude, refuse, (id) => (session = id))
        .then(async (outcome) => {
          // Ended for a question: the run was saved as waiting, unless ending Claude Code may have left something running.
          const { status, problem } = claude === parked ? stopped(claude) : outcome.status === "finished" ? await refresh(going) : outcome;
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
   * saved with the CV and cover letter it drafted, as the folder shows them.
   */
  function finish(ending: Run, status: Outcome["status"], problem: string | null = null): void {
    if (status === "finished" && ending.type === "apply" && ending.drafting) ending.documents = draftedDocuments(folder, ending.drafting);
    ending.status = status;
    ending.problem = problem;
    ending.question = null;
    approved = null;
    ending.endedAt = new Date().toISOString();
    saveRun(db, ending);
  }

  /** Records a refusal once. One JobSleuth only heard of from Claude Code takes the reason JobSleuth learns later. */
  function refuse(id: string, what: string, reason: RefusalReason): void {
    if (!run) return;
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
    session = sessionId(request.session) ?? session;
    if (decision.verdict === "propose") {
      if (going.status !== "running") return GONE;
      if (session !== null) return park(going, [proposalItem(decision.change)], "profile", decision.change);
      refuse(request.id, refusalFor(request.tool, request.input), "other");
      return { allow: false, message: NOT_ASKED };
    }
    if (decision.verdict === "allow" && decision.spends && approved?.use === null) approved.use = request.id;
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
      going.asks.push({ id, ...wanted(request.tool, request.input) });
      const settle = (reply: Reply) => {
        waiting.delete(id);
        going.asks = going.asks.filter((ask) => ask.id !== id);
        resolve(reply);
      };
      waiting.set(id, { request, settle });
      cancelled.addEventListener("abort", () => settle(GONE));
    });
  };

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
   * JobSleuth's decisions offers JobSleuth's two choices in place of Claude's, and a profile decision carries the change.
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
    approved = null;
    settleAll("stopped");
    saveRun(db, going, session);
    end(claude);
    return claude.exited.then(() => GONE);
  }

  function answerQuestion(id: string, answers: string[]): string | null {
    const going = run;
    if (going?.status !== "waiting" || going.question?.id !== id) return NOT_WAITING;
    const { items, decision, proposal } = going.question;
    const choice = decision ? DECISIONS[decision] : null;
    if (choice && (answers.length !== 1 || (answers[0] !== choice.go && answers[0] !== choice.decline))) return `Choose ${choice.go} or ${choice.decline}.`;
    if (answers.length !== items.length) return "Answer each of Claude's questions once.";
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
    const prompt = decision ? decisionPrompt(decision, declined ? "decline" : "go") : answerPrompt(items, answers);
    // The approval to write the draft, with what it doesn't hand over, saved with the run before Claude Code carries on.
    if (decision === "draft") going.drafting = draftFilesIn(jobSearchDir()!);
    // The approval of this one profile change, for the Claude Code carrying on.
    if (decision === "profile" && !declined) approved = { change: proposal!, use: null };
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
    const exporter = (keeper = startKeeper(folder, [[...program, EXPORTER]], "", env));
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
    going.refresh = exported(exporter.exitCode, lastError);
    return FINISHED;
  }

  /** What became of an export that ended by itself with this code. */
  function exported(code: number | null, lastError: string): Refresh {
    if (code !== 0) return { status: "failed", message: exportFailed(lastError) };
    const path = join(folder, EXPORTED_SNAPSHOT);
    const answer = readSnapshot(path, "own");
    if ("problem" in answer) return { status: "failed", message: exportUnusable(path, answer.problem) };
    const read = snapshotPath().path;
    if (resolve(read) !== resolve(path)) return { status: "elsewhere", message: exportedElsewhere(path, read) };
    return { status: "done", waiting: answer.snapshot.ranking.new, unchecked: uncheckedPostings(pageSnapshot(answer, db).snapshot.jobs) };
  }

  function checkPostings(jobs: Job[]): string | null {
    if (run && isGoing(run)) return busy(run);
    if (check?.status === "checking") return "JobSleuth is already checking job postings.";
    const reason = unavailable();
    if (reason !== null) return reason;
    let where: string;
    try {
      where = jobSearchFolder();
    } catch (err) {
      return (err as Error).message;
    }
    const going: PostingCheck = { id: crypto.randomUUID(), status: "checking", total: jobs.length, at: 0, clear: 0, flagged: [], unloaded: [] };
    check = going;
    // A check that can't go on is logged and ends, as a run that can't be saved is: the notice still counts what's left.
    checked = checkEach(going, jobs, where).catch((err) => console.error("JobSleuth's posting check stopped:", err));
    return null;
  }

  /** Checks each job's posting in turn and keeps what was found; one that couldn't be checked is only counted. */
  async function checkEach(going: PostingCheck, jobs: Job[], where: string): Promise<void> {
    try {
      for (const [i, job] of jobs.entries()) {
        if (closing) break;
        going.at = i + 1;
        const outcome = await checkOne(job, where);
        const named = { id: job.id, company: job.company, title: job.title };
        if (outcome.result === "unloaded") going.unloaded.push(named);
        else {
          savePostingCheck(db, job.id, job.url!, outcome);
          if (outcome.result === "clean") going.clear++;
          else going.flagged.push(named);
        }
      }
    } finally {
      going.status = "done";
    }
  }

  /**
   * One posting's check: its portal's reader piped into the posting guard, in the folder, under a keeper. Nothing is
   * started for a job with no usable posting link, or a portal whose reader isn't in the folder.
   */
  async function checkOne(job: Job, where: string): Promise<CheckOutcome> {
    const link = job.url === null ? null : postingLink(job.url);
    const read = link && "url" in link ? postingRead(job.portal, link.url) : null;
    if (!read || !statSync(join(where, read.cli), { throwIfNoEntry: false })?.isFile()) return UNLOADED;
    const python = pythonProgram(process.env.PYTHON_PATH);
    if (!Array.isArray(python)) return UNLOADED;
    const keeper = (checker = startKeeper(where, [[process.execPath, ...read.reader], [...python, ...read.guard]], "", process.env));
    let output = "";
    const reading = Promise.all([
      eachLine(keeper.stdout, (line) => {
        if (output.length < MAX_GUARD_OUTPUT) output += `${line}\n`;
      }),
      eachLine(keeper.stderr, () => {}),
    ]);
    let late = false;
    const overdue = setTimeout(() => {
      late = true;
      end(keeper);
    }, CHECK_MS);
    await keeper.exited;
    clearTimeout(overdue);
    await Promise.race([reading, Bun.sleep(DRAIN_MS)]);
    checker = null;
    return late ? UNLOADED : readGuard(output, keeper.exitCode);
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
    end(keeper!);
    return true;
  }

  async function close(): Promise<void> {
    if (run?.status === "running") stop();
    closing = true;
    if (checker) end(checker);
    await Promise.all([ended, checked]);
  }

  return { answer: () => ({ unavailable: unavailable(), run, check }), start, answerAsk, answerQuestion, stop, checkPostings, close };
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

/** The one question of a profile decision: which file, in JobSleuth's own words. The change itself is the proposal. */
const proposalItem = (change: ProfileChange): QuestionItem => ({ question: `Add this to ${change.file}?`, header: null, options: [], multiSelect: false });

type Keeper = ReturnType<typeof startKeeper>;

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

/**
 * Starts a keeper that starts these programs in the folder, each piped into the next, with `input` as the first line of
 * the first one's standard input.
 */
function startKeeper(folder: string, programs: string[][], input: string, env: Record<string, string | undefined>) {
  const keeper = Bun.spawn([process.execPath, KEEPER, folder, JSON.stringify(programs)], {
    cwd: ROOT,
    env,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    windowsHide: true,
  });
  // Left open: the keeper ends the run when this closes.
  keeper.stdin.write(`${input}\n`);
  keeper.stdin.flush();
  return keeper;
}

/** Has the keeper end its program and everything under it, and ends the keeper itself if it takes too long. */
function end(keeper: Keeper): void {
  void Promise.resolve(keeper.stdin.end()).catch(() => {}); // it had already gone
  const overdue = setTimeout(() => keeper.kill("SIGKILL"), STOP_GRACE_MS);
  void keeper.exited.then(() => clearTimeout(overdue));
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

async function eachLine(stream: ReadableStream<Uint8Array>, onLine: (line: string) => void): Promise<void> {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of stream) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
    rest = lines.pop()!;
    lines.forEach(onLine);
  }
  if (rest) onLine(rest);
}
