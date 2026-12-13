// A run: one AI Job Search command, started from JobSleuth. The shapes GET /api/run answers with.

/**
 * The one list of run types, with whether each takes a focus. The browser names one of these and nothing else; the
 * command each stands for is the server's.
 */
export const RUN_TYPES = { rank: { name: "Rank", focus: false }, scrape: { name: "Find jobs", focus: true } } as const;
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
  /** What the owner asked the run to look for, cleaned; null for none. */
  focus: string | null;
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
}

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

/** What a waiting run asks the owner. The id names this question, so an answer meant for another one is refused. */
export interface Question {
  id: string;
  items: QuestionItem[];
}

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
export interface PastRun extends Pick<Run, "id" | "type" | "focus" | "startedAt" | "summary" | "problem"> {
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
