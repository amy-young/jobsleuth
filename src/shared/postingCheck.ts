// Check them now, as the server and the page share it (src/server/postingChecks.ts runs it).

/** A job a posting check named, as the snapshot had it when the check started. */
export interface CheckedJob {
  id: string;
  company: string;
  title: string;
}

/**
 * JobSleuth's own hidden-text check of job postings (Check them now): it reads each posting again with AI Job Search's
 * posting reader and runs its posting guard, with no Claude. `at` is the posting being read, from 1, of `total`; `clear`
 * counts the clean ones, and the others are flagged or couldn't be checked because the posting didn't load (`unloaded`).
 */
export interface PostingCheck {
  id: string;
  status: "checking" | "done";
  total: number;
  at: number;
  clear: number;
  flagged: CheckedJob[];
  unloaded: CheckedJob[];
}

/** What GET /api/posting-check answers: why a check can't be used, or null; and the last check, or null for none yet. */
export interface PostingCheckAnswer {
  unavailable: string | null;
  check: PostingCheck | null;
}
