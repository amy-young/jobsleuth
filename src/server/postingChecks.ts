import type { Database } from "bun:sqlite";
import type { PostingCheck, PostingCheckAnswer } from "../shared/postingCheck";
import type { Job, LoadedSnapshot, PostingFinding } from "../shared/snapshot";
import { pythonProgram } from "./claudeCommand";
import { savePostingCheck } from "./db";
import { type PostingRead, readPosting } from "./postingReader";
import { pythonProblem } from "./runTrouble";
import { jobSearchDir, needsFolder } from "./snapshot";
import type { Work } from "./work";

// Check them now: JobSleuth's own hidden-text check of the postings the snapshot says still need one. It reads each
// posting again, one at a time, with AI Job Search's own posting reader and posting guard (postingReader.ts), and never
// starts Claude. It doesn't start while a run or a check for closed jobs is going, and neither starts while it is
// (work.ts). Clean and flagged results are kept (posting_checks), and the page's view of the snapshot lays them over
// the snapshot's `not_run` (withChecks, through pageSnapshot); one that couldn't be checked isn't kept, so its job
// still needs a check. The posting's text is never kept. The check itself is held in memory only.

/** What one posting's check came to: clean, flagged with what the guard found, or the posting couldn't be checked. */
export type CheckOutcome = { result: "clean" } | { result: "flagged"; verdict: string; found: string[] } | { result: "unloaded" };

/** The guard's lists of what it found, as AI Job Search's posting_guard.py names them in its findings JSON. */
const FINDINGS = ["instruction_like", "invisible_text", "homoglyph_runs", "hidden_urls", "hidden_blocks"] as const;
const MAX_TEXT = 300;
const MAX_FOUND = 20;
const BUSY = "JobSleuth is checking job postings. Wait for it to finish.";

const cut = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text);

/**
 * What a read means for the hidden-text check. The guard's warning verdict is flagged, as AI Job Search's own Rank
 * treats it. Its clean verdict is clean: the guard says clean only of text it judged, and says refused when it had none.
 * Anything else couldn't be checked: a posting that didn't load, a timeout, a slow-down, no reader, a refusal.
 */
export function guardOutcome(read: PostingRead): CheckOutcome {
  if (read.kind !== "read") return { result: "unloaded" };
  const verdict = read.verdict.split("\n")[0]!.trim();
  if (verdict.startsWith("posting_guard: ⚠")) return { result: "flagged", verdict: cut(verdict), found: foundIn(read.findings) };
  return verdict.startsWith("posting_guard: clean") ? { result: "clean" } : { result: "unloaded" };
}

/** The text items of the guard's findings lists, each cut short, at most MAX_FOUND in all. */
function foundIn(findings: unknown): string[] {
  if (typeof findings !== "object" || findings === null) return [];
  return FINDINGS.flatMap((key) => {
    const items = (findings as Record<string, unknown>)[key];
    return Array.isArray(items) ? items.filter((item): item is string => typeof item === "string").map(cut) : [];
  }).slice(0, MAX_FOUND);
}

/** A stored check of one job's posting, as db.ts reads it back. */
export interface StoredCheck {
  jobId: string;
  url: string;
  outcome: Extract<CheckOutcome, { result: "clean" | "flagged" }>;
  checkedAt: string;
}

/**
 * The snapshot with JobSleuth's own checks laid over it: a job whose check didn't run (`not_run`) takes the stored
 * result for the same posting link, and the flagged ones are listed, with what was found, in `postingChecks`. What the
 * snapshot itself says of a checked job wins, and a stored check of a link the job no longer has is ignored.
 */
export function withChecks(loaded: LoadedSnapshot, rows: StoredCheck[]): LoadedSnapshot {
  const byId = new Map(rows.map((row) => [row.jobId, row]));
  const postingChecks: PostingFinding[] = [];
  const jobs = loaded.snapshot.jobs.map((job) => {
    const row = byId.get(job.id);
    if (job.postingCheck !== "not_run" || !row || row.url !== job.url) return job;
    if (row.outcome.result === "flagged") postingChecks.push({ jobId: job.id, verdict: row.outcome.verdict, found: row.outcome.found, checkedAt: row.checkedAt });
    return { ...job, postingCheck: row.outcome.result };
  });
  return { ...loaded, snapshot: { ...loaded.snapshot, jobs }, postingChecks };
}

export interface PostingChecks {
  answer(): PostingCheckAnswer;
  /** Starts checking these jobs' postings, jobs from the page's view that still need a check; or says why it can't. */
  start(jobs: Job[]): string | null;
  /** Ends the check going and waits for it to end. */
  close(): Promise<void>;
}

/** A posting's site: its host without `www.`. A site that asks to slow down isn't read again in the same check. */
const siteOf = (url: string | null) => (url && URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : "");

export function createPostingChecks(db: Database, work: Work, { timeoutMs }: { timeoutMs?: number } = {}): PostingChecks {
  let check: PostingCheck | null = null;
  let closing = new AbortController();
  let going: Promise<void> = Promise.resolve();
  work.add(() => (check?.status === "checking" ? BUSY : null));

  function start(jobs: Job[]): string | null {
    const reason = work.busy() ?? needsFolder();
    if (reason !== null) return reason;
    const python = pythonProgram(process.env.PYTHON_PATH);
    if (!Array.isArray(python)) return pythonProblem(python);
    const started: PostingCheck = { id: crypto.randomUUID(), status: "checking", total: jobs.length, at: 0, clear: 0, flagged: [], unloaded: [] };
    check = started;
    going = walk(started, jobs, jobSearchDir()!, closing.signal);
    return null;
  }

  async function walk(going: PostingCheck, jobs: Job[], folder: string, signal: AbortSignal): Promise<void> {
    const slowed = new Set<string>();
    try {
      for (const [i, job] of jobs.entries()) {
        if (signal.aborted) break;
        going.at = i + 1;
        const site = siteOf(job.url);
        const read: PostingRead = slowed.has(site) ? { kind: "slowDown" } : await readPosting(folder, job, { timeoutMs, signal });
        if (read.kind === "slowDown") slowed.add(site);
        const outcome = guardOutcome(read);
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

  async function close(): Promise<void> {
    closing.abort();
    await going;
    closing = new AbortController();
  }

  return { answer: () => ({ unavailable: needsFolder(), check }), start, close };
}
