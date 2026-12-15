import type { Database } from "bun:sqlite";
import { type CheckResult, type ClosedCheck, type ClosedCheckAnswer, isChecking } from "../shared/closedCheck";
import { daysBetween, localDate } from "../shared/localDate";
import type { Job } from "../shared/snapshot";
import { pythonProgram } from "./claudeCommand";
import { closedChecks, hideJob, saveClosedCheck } from "./db";
import { snapshotAnswer } from "./hiddenJobs";
import { closedOutcome, readPosting } from "./postingReader";
import { pythonProblem } from "./runTrouble";
import { jobSearchDir, needsFolder } from "./snapshot";
import type { Work } from "./work";

// Check for closed jobs: reads the postings of the visible jobs that may have closed, one at a time with a pause
// between, with AI Job Search's own posting reader (postingReader.ts), and moves each whose posting says it has closed
// to Hidden jobs. It never starts Claude. It doesn't start while a run is going, and no run starts while it is (work.ts).
// Each job's result is saved (closed_checks); what is hidden is decided only as a read finds it closed, so a job the
// owner put back stays back until a later check finds it closed again. The check itself is held in memory only.

/** A posting older than this many days may have closed, however recently it was checked. */
const OLD_POSTING_DAYS = 14;
/** A job checked less than this many days ago, open or closed, isn't checked again unless its posting is old. */
const RECHECK_DAYS = 7;
const PAUSE_MS = 3_000;
const BUSY = "Checking for closed jobs. Wait for it to finish, or stop it.";

export interface ClosedChecks {
  answer(): ClosedCheckAnswer;
  /** Starts a check, or says why it can't. */
  start(): string | null;
  /** Stops the check going; false when none is. */
  stop(): boolean;
  /** Stops the check going and waits for it to end. */
  close(): Promise<void>;
}

/** The jobs to check, from the visible ones: an old posting, or one not found open or closed in the last week. */
export function eligible(visible: Job[], checks: ReturnType<typeof closedChecks>, now: Date): Job[] {
  const today = localDate(now);
  return visible.filter((job) => {
    if (job.postedDate && daysBetween(job.postedDate, today) > OLD_POSTING_DAYS) return true;
    const last = checks.get(job.id);
    return !(last && last.result !== "unchecked" && daysBetween(localDate(new Date(last.checkedAt)), today) < RECHECK_DAYS);
  });
}

/** A posting's site, as the ending names it: its host without `www.`. */
const siteOf = (url: string | null) => {
  const host = url && URL.canParse(url) ? new URL(url).hostname : "";
  return host.replace(/^www\./, "");
};

export function createClosedCheck(
  db: Database,
  work: Work,
  { pauseMs = PAUSE_MS, timeoutMs, now = () => new Date() }: { pauseMs?: number; timeoutMs?: number; now?: () => Date } = {},
): ClosedChecks {
  let check: ClosedCheck | null = null;
  let stopping = new AbortController();
  let going: Promise<void> = Promise.resolve();
  work.add(() => (isChecking(check) ? BUSY : null));

  function start(): string | null {
    const reason = work.busy() ?? needsFolder();
    if (reason !== null) return reason;
    const python = pythonProgram(process.env.PYTHON_PATH);
    if (!Array.isArray(python)) return pythonProblem(python);
    const answer = snapshotAnswer(db);
    if ("problem" in answer) return answer.problem;
    const jobs = eligible(answer.snapshot.jobs, closedChecks(db), now());
    const started: ClosedCheck = { status: "checking", done: 0, total: jobs.length, closed: 0, unchecked: 0, slowed: [], stopped: false };
    check = started;
    stopping = new AbortController();
    going = walk(started, jobs, jobSearchDir()!, stopping.signal);
    return null;
  }

  async function walk(going: ClosedCheck, jobs: Job[], folder: string, signal: AbortSignal): Promise<void> {
    try {
      for (const [i, job] of jobs.entries()) {
        if (signal.aborted) break;
        const site = siteOf(job.url);
        const slowed = going.slowed.find((s) => s.site === site);
        if (slowed) {
          slowed.skipped++;
          going.done++;
          continue;
        }
        const read = await readPosting(folder, job, { timeoutMs, signal });
        if (signal.aborted) break;
        if (read.kind === "slowDown") going.slowed.push({ site, skipped: 1 });
        else count(going, job, closedOutcome(read), read.kind !== "noReader");
        going.done++;
        if (read.kind !== "noReader" && i < jobs.length - 1) await pause(pauseMs, signal);
      }
    } finally {
      going.stopped = signal.aborted;
      going.status = "ended";
    }
  }

  /** Counts what a job came to, and keeps it when the reader ran: a closed one is hidden as it is found. */
  function count(going: ClosedCheck, job: Job, result: CheckResult, read: boolean): void {
    const at = now();
    if (read) saveClosedCheck(db, job.id, result, at);
    if (result === "closed") {
      hideJob(db, job.id, "posting_closed", at);
      going.closed++;
    } else if (result === "unchecked") going.unchecked++;
  }

  function stop(): boolean {
    if (check?.status !== "checking") return false;
    check.status = "stopping";
    stopping.abort();
    return true;
  }

  async function close(): Promise<void> {
    stop();
    await going;
  }

  return { answer: () => ({ unavailable: needsFolder(), check }), start, stop, close };
}

/** Waits between two reads, or until Stop. */
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
  });
