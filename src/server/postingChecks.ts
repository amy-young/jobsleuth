import type { LoadedSnapshot, PostingFinding } from "../shared/snapshot";

// JobSleuth's own posting check, the part with no processes: what one run of AI Job Search's `tools/posting_guard.py`
// said, and how the results kept in JobSleuth's data change the snapshot the page sees. runs.ts runs the check.

/** What one posting's check came to: clean, flagged with what the guard found, or the posting couldn't be checked. */
export type CheckOutcome = { result: "clean" } | { result: "flagged"; verdict: string; found: string[] } | { result: "unloaded" };

/** The guard's lists of what it found, as AI Job Search's posting_guard.py names them in its findings JSON. */
const FINDINGS = ["instruction_like", "invisible_text", "homoglyph_runs", "hidden_urls"] as const;
const MAX_TEXT = 300;
const MAX_FOUND = 20;

const cut = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text);

/**
 * What the guard's output and exit code mean. It prints its verdict line, then `--- findings ---`, the findings as JSON,
 * `--- text ---` and the cleaned text; it exits 0 once it has judged the text, 1 when there was no text to judge, and 2
 * when it didn't run. A warning verdict is flagged whatever the code, as AI Job Search's own Rank treats it, since text
 * that was only hidden is still worth a look. A clean verdict counts only with code 0, so a reader that failed (the
 * keeper's pipefail) or a refusal leaves the posting unchecked. The cleaned text is never kept.
 */
export function readGuard(stdout: string, code: number | null): CheckOutcome {
  const lines = stdout.split(/\r?\n/);
  const verdict = lines.find((line) => line.trim() !== "")?.trim() ?? "";
  if (verdict.startsWith("posting_guard: ⚠")) return { result: "flagged", verdict: cut(verdict), found: foundIn(lines) };
  return code === 0 && verdict.startsWith("posting_guard: clean") ? { result: "clean" } : { result: "unloaded" };
}

/** The text items of the guard's findings lists, each cut short, at most MAX_FOUND in all; none when they don't parse. */
function foundIn(lines: string[]): string[] {
  const start = lines.findIndex((line) => line.trim() === "--- findings ---");
  const end = lines.findIndex((line) => line.trim() === "--- text ---");
  if (start === -1) return [];
  try {
    const findings = JSON.parse(lines.slice(start + 1, end === -1 ? undefined : end).join("\n")) as Record<string, unknown>;
    return FINDINGS.flatMap((key) => {
      const items = findings?.[key];
      return Array.isArray(items) ? items.filter((item): item is string => typeof item === "string").map(cut) : [];
    }).slice(0, MAX_FOUND);
  } catch {
    return [];
  }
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
