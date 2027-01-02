import { isMatch, type Job } from "../shared/snapshot";

/**
 * Scored matches (isMatch) ranked by fit score, highest first. Then every other job except folder jobs, in snapshot
 * order: added jobs not scored yet, and added jobs a rule ruled out, whatever they were scored. Then skipped or expired
 * folder jobs (`folderStatus`), in snapshot order. Equal scores keep snapshot order (the sort is stable). Returns a new
 * array of the same job objects.
 */
export function rankJobs(jobs: readonly Job[]): Job[] {
  const group = (job: Job) => (isMatch(job) ? 0 : job.folderStatus === undefined ? 1 : 2);
  return [...jobs].sort((a, b) => group(a) - group(b) || (group(a) === 0 ? (b.score ?? 0) - (a.score ?? 0) : 0));
}
