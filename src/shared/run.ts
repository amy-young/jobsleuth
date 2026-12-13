import type { DocumentKind } from "./documents";

// A run: one AI Job Search command, started from JobSleuth. The shapes GET /api/run answers with.

/**
 * The one list of run types, with what each takes after its command: a focus the owner types, a posting address, or
 * nothing. The browser names one of these and nothing else; the command each stands for is the server's.
 */
export const RUN_TYPES = {
  rank: { name: "Rank", takes: null },
  scrape: { name: "Find jobs", takes: "focus" },
  apply: { name: "Apply", takes: "posting" },
} as const;
export type RunType = keyof typeof RUN_TYPES;

export function isRunType(value: unknown): value is RunType {
  return typeof value === "string" && Object.hasOwn(RUN_TYPES, value);
}

/** The longest focus, in characters, once cleaned. */
export const MAX_FOCUS = 80;

/** The longest answer to one question, in characters, once cleaned. */
export const MAX_ANSWER = 500;

/**
 * Text the owner sends (a focus or an answer), as it is sent: every run of spaces, line breaks, control, format (such
 * as direction-changing) or separator characters becomes one space, and the ends are trimmed, so it is always one line
 * of plain text.
 */
export function cleanLine(text: string): string {
  return text.replace(/[\s\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim();
}

/**
 * The statuses of a run that has yet to end. Waiting is a run stopped at Claude's question, with no program running,
 * until the owner answers or ends it; it outlasts JobSleuth closing.
 */
export const UNENDED = ["running", "stopping", "waiting"] as const;

/**
 * Interrupted is only ever a saved run's: one cut off without ending (a crash or a kill, never a close), found the next
 * time JobSleuth starts.
 */
export type RunStatus = (typeof UNENDED)[number] | "finished" | "stopped" | "failed" | "interrupted";

export interface Run {
  id: string;
  type: RunType;
  /**
   * What follows the command: what the owner asked the run to look for, cleaned, or for Apply the posting address
   * (postingLink's); null for none.
   */
  focus: string | null;
  /**
   * Once the owner chose Draft it in this Apply run, which lets it write that draft's files (runPolicy.ts): the draft's
   * files already in the folder then, which stay as they were (the tracker may only gain lines). Null until then, and
   * for every other run.
   */
  drafting: string[] | null;
  status: RunStatus;
  startedAt: string;
  /** Null until it ends. */
  endedAt: string | null;
  /** The latest step in plain English; null until Claude takes one. */
  step: string | null;
  /** What Claude is waiting for the owner to allow or deny, oldest first. */
  asks: Ask[];
  /** What Claude asked to do and was refused, in order. */
  refused: Refusal[];
  /** What Claude asked the owner, while the run waits for the answer; null otherwise. */
  question: Question | null;
  /** Claude's closing summary. */
  summary: string | null;
  /** Why it failed. */
  problem: string | null;
  /** What became of refreshing the snapshot once Claude finished. Null until then, and for a run that didn't finish. */
  refresh: Refresh | null;
  /**
   * The CV and cover letter a finished Apply run drafted, once the owner chose Draft it: null until then, and for every
   * other run. A kind is null when no new PDF of it was found in its folder.
   */
  documents: RunDocuments | null;
}

/**
 * Of each kind, the path inside the job-search folder of the newest PDF that appeared in its folder after Draft it
 * and passed the document guard (src/server/documents.ts), or null for none. Never a path Claude named.
 */
export type RunDocuments = Record<DocumentKind, string | null>;

/** Whether the run drafted an application: both its CV and its cover letter were found. */
export const isDrafted = (run: Pick<Run, "documents">) => run.documents !== null && Object.values(run.documents).every((path) => path !== null);

/**
 * Refreshing the snapshot after a run: under way; done, with how many found jobs wait to be ranked (the exported
 * snapshot's `ranking.new`); done, but JobSleuth reads another file (SNAPSHOT_PATH); or failed, saying what to do.
 */
export type Refresh =
  | { status: "refreshing" }
  | { status: "done"; waiting: number }
  | { status: "elsewhere"; message: string }
  | { status: "failed"; message: string };

/** What a request is for: running a command, changing a file, opening an address, or something else. */
export type AskKind = "command" | "file" | "address" | "other";

/** A request waiting for the owner. `what` is the exact command, file, address or tool call, never shortened. */
export interface Ask {
  id: string;
  kind: AskKind;
  what: string;
}

/**
 * One of the questions Claude asks at once (AskUserQuestion): its text, a short label (`header`), the choices it
 * offers, and whether several may be chosen. Every string is Claude's, shown as text.
 */
export interface QuestionItem {
  question: string;
  header: string | null;
  options: { label: string; description: string | null }[];
  multiSelect: boolean;
}

/**
 * What a waiting run asks the owner. The id names this question, so an answer meant for another one is refused. A
 * `decision` is one of JobSleuth's own (DECISIONS): its one item offers only JobSleuth's two choices, and JobSleuth
 * acts on the answer itself.
 */
export interface Question {
  id: string;
  items: QuestionItem[];
  decision?: DecisionKind;
}

/**
 * The two decisions in an Apply run that are JobSleuth's, not Claude's: going on after AI Job Search's posting check
 * warns, and drafting once the fit check is shown. Claude asks each with AskUserQuestion under its `header`; JobSleuth
 * offers `go` and `decline`, ends the run itself on `decline` with `ended` as its summary, and only `go` on the fit
 * check lets the run write.
 */
export const DECISIONS = {
  posting: { header: "Posting check", go: "Go on", decline: "Stop here", ended: "You chose not to go on after the posting check. Nothing was drafted." },
  draft: { header: "Fit check", go: "Draft it", decline: "Not this one", ended: "You chose Not this one. Nothing was drafted." },
} as const;
export type DecisionKind = keyof typeof DECISIONS;

/**
 * Why something was refused: never allowed (the PRD's "never" row), a shell program not on JobSleuth's list
 * (`unlisted`), not allowed yet (Phase 1), the owner denied it, a card still waiting when the owner pressed Stop
 * (`stopped`), or a refusal JobSleuth only heard about from Claude Code.
 */
export type RefusalReason = "never" | "unlisted" | "phase" | "denied" | "stopped" | "other";

export interface Refusal {
  what: string;
  reason: RefusalReason;
}

/** A run as it is saved, once it has ended: GET /api/run/history answers with these, newest first. */
export interface PastRun extends Pick<Run, "id" | "type" | "focus" | "startedAt" | "summary" | "problem" | "documents"> {
  status: Exclude<RunStatus, (typeof UNENDED)[number]>;
  /** Null only for an interrupted run, whose end is unknown. */
  endedAt: string | null;
}

/** How many runs the history shows. */
export const HISTORY_LENGTH = 20;

export interface RunAnswer {
  /** Why no run can start at all, or null when one can. */
  unavailable: string | null;
  /** The run going on now, or the last one to end since the server started. */
  run: Run | null;
}

/** Whether the run has yet to end. */
export function isGoing(run: Pick<Run, "status">): boolean {
  return (UNENDED as readonly string[]).includes(run.status);
}
