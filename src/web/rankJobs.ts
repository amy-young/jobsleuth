import type { Job } from "../shared/snapshot";

/**
 * Jobs ranked by fit score, highest first. Jobs without a score come after the scored ones, and skipped or expired
 * folder jobs (`folderStatus`, not matches) after every other job, in snapshot order whatever they were once scored.
 * Equal scores keep snapshot order (the sort is stable). Returns a new array of the same job objects.
 */
export function rankJobs(jobs: readonly Job[]): Job[] {
  return [...jobs].sort((a, b) => {
    const folderA = a.folderStatus !== undefined;
    const folderB = b.folderStatus !== undefined;
    if (folderA || folderB) return Number(folderA) - Number(folderB);
    if (a.score === null && b.score === null) return 0;
    if (a.score === null) return 1;
    if (b.score === null) return -1;
    return b.score - a.score;
  });
}
