import type { Job } from "../shared/snapshot";

/**
 * Jobs ranked by fit score, highest first. Jobs without a score come last. Equal scores keep
 * snapshot order (the sort is stable). Returns a new array of the same job objects.
 */
export function rankJobs(jobs: readonly Job[]): Job[] {
  return [...jobs].sort((a, b) => {
    if (a.score === null && b.score === null) return 0;
    if (a.score === null) return 1;
    if (b.score === null) return -1;
    return b.score - a.score;
  });
}
