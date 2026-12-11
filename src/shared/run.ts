// A run: one AI Job Search command, started from JobSleuth. The shapes GET /api/run answers with.

/** The one list of run types. The browser names one of these and nothing else; the command each stands for is the server's. */
export const RUN_TYPES = { rank: { name: "Rank" } } as const;
export type RunType = keyof typeof RUN_TYPES;

export function isRunType(value: unknown): value is RunType {
  return typeof value === "string" && Object.hasOwn(RUN_TYPES, value);
}

export type RunStatus = "running" | "stopping" | "finished" | "stopped" | "failed";

export interface Run {
  id: string;
  type: RunType;
  status: RunStatus;
  startedAt: string;
  /** Null until it ends. */
  endedAt: string | null;
  /** The latest step in plain English; null until Claude takes one. */
  step: string | null;
  /** What Claude asked to do and was refused, in order. */
  refused: string[];
  /** Claude's closing summary. */
  summary: string | null;
  /** Why it failed. */
  problem: string | null;
}

export interface RunAnswer {
  /** Why no run can start at all, or null when one can. */
  unavailable: string | null;
  /** The run going on now, or the last one to end since the server started. */
  run: Run | null;
}

/** Whether the run has yet to end. */
export function isGoing(run: Run): boolean {
  return run.status === "running" || run.status === "stopping";
}
