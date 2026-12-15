// Check for closed jobs, as the server and the page share it (src/server/closedCheck.ts runs it).

/**
 * What a check found for one job: its posting says it has closed, or says it is open; it was read but its site doesn't
 * say whether a job has closed (no Status line, as freehire and company boards give); or it couldn't be checked.
 */
export const CHECK_RESULTS = ["closed", "open", "silent", "unchecked"] as const;
export type CheckResult = (typeof CHECK_RESULTS)[number];

export const isCheckResult = (value: unknown): value is CheckResult => CHECK_RESULTS.includes(value as CheckResult);

/** A check for closed jobs: how far it has got, and what it has found so far. */
export interface ClosedCheck {
  status: "checking" | "stopping" | "ended";
  /** How many of the jobs it set out to check it has done with, read or skipped. */
  done: number;
  total: number;
  /** How many it moved to Hidden jobs. */
  closed: number;
  /** The jobs it couldn't check, by id: the posting didn't load, was a sign-in page, said too little, or had no reader. */
  unchecked: string[];
  /** The jobs it read on sites that don't say whether a job has closed, by id. */
  silent: string[];
  /** The sites that asked it to slow down, each with the jobs of its that weren't checked, by id. */
  slowed: { site: string; jobs: string[] }[];
  /** Whether Stop ended it before the last job. */
  stopped: boolean;
}

/** What GET /api/closed-check answers: why a check can't be used, or null; and the last check, or null for none yet. */
export interface ClosedCheckAnswer {
  unavailable: string | null;
  check: ClosedCheck | null;
}

/** Whether a check is still going: checking, or stopping after Stop. */
export const isChecking = (check: ClosedCheck | null) => check !== null && check.status !== "ended";
