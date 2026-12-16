import type { Application, Job, PayVerdict } from "../shared/snapshot";
import { applicationForJob } from "./findApplication";
import { FIT_LABELS, fitLabel } from "./fit";
import { LOCATION_PASS } from "./location";

// The one place that decides which jobs are Top matches, in what order, and how that is said. A Top match is a job that
// comes closest to everything the owner is looking for: fit (a Good or Strong match, the label of the verdict AI Job
// Search sets from the score, which already weighs skills, experience, working style and goals), location (the
// snapshot's location verdict) and pay (the snapshot's pay verdict against the owner's own targets; no amount is known
// here). The match list's tag, its Top matches button and count, the overview's Top matches and the details dialog's
// reason line all read it. Nothing here changes or shows a score.

/** How many jobs carry the Top match tag, at most. Fewer qualify, fewer are shown. */
export const TOP_MATCH_COUNT = 5;

/** The fit labels a Top match has: Good match and Strong match, read through fitLabel so an unknown verdict has none. */
const TOP_LABELS: ReadonlySet<string> = new Set([FIT_LABELS["Strong Fit"]!.text, FIT_LABELS["Good Fit"]!.text]);

/** Added to the fit score of a job whose pay reaches the target, only to order the Top matches; never shown. */
const TARGET_BONUS = 5;

/** Pay verdicts that are entirely below the owner's floor: such a job is never a Top match. */
const LOW_PAY: ReadonlySet<PayVerdict> = new Set(["below_floor", "total_comp_below_floor"]);

/** Pay verdicts that reach the owner's target. */
const REACHES_TARGET: ReadonlySet<PayVerdict> = new Set(["target", "optimum"]);

/** What the Top match tag means, as its hint and every Top match card's description. */
export const TOP_MATCH_HINT = `One of your ${TOP_MATCH_COUNT} closest matches on fit, location and pay.`;

/** What makes a job a Top match, in words, for when none qualifies. */
export const TOP_MATCH_RULE =
  "A Top match is a Good or Strong match, fits your location rules, isn't below your pay floor " +
  "(no pay listed is fine), has no language flag and isn't a role already in your applications.";

/**
 * Whether a job can be a Top match: a Good or Strong match (fitLabel gives none without a score, so there is one to
 * order by), not already one of the owner's applications (none holds its posting address, applicationForJob, and the
 * exporter doesn't track it for this role; another role at the same company is fine), a passed location, posted pay
 * not entirely below the floor (no pay listed is fine) and no language flag.
 */
function qualifies(job: Job, applications: readonly Application[]): boolean {
  return (
    TOP_LABELS.has(fitLabel(job)?.text ?? "") &&
    job.tracked !== "role" &&
    applicationForJob(job, applications) === null &&
    job.locationVerdict === "PASS" &&
    !(job.pay && LOW_PAY.has(job.pay.verdict)) &&
    !job.languageFlag
  );
}

const reachesTarget = (job: Job) => job.pay !== null && REACHES_TARGET.has(job.pay.verdict);

/**
 * The Top matches among the jobs given (the snapshot's visible jobs), with the snapshot's applications, in Top match order: fit score plus TARGET_BONUS
 * when the pay reaches the target, then fit score, then snapshot order. At most TOP_MATCH_COUNT; the same job objects.
 */
export function topMatches(jobs: readonly Job[], applications: readonly Application[]): Job[] {
  const order = (job: Job) => job.score! + (reachesTarget(job) ? TARGET_BONUS : 0);
  return jobs
    .filter((job) => qualifies(job, applications))
    .map((job, i) => ({ job, i }))
    .sort((a, b) => order(b.job) - order(a.job) || b.job.score! - a.job.score! || a.i - b.i)
    .slice(0, TOP_MATCH_COUNT)
    .map(({ job }) => job);
}

const PAY_WORDS: Record<Exclude<PayVerdict, "below_floor" | "total_comp_below_floor">, string> = {
  optimum: "pay reaches your target",
  target: "pay reaches your target",
  floor: "pay meets your floor",
  total_comp: "total pay meets your floor",
};

const lower = (words: string) => words[0]!.toLowerCase() + words.slice(1);

/**
 * Why a job is a Top match among the snapshot's visible jobs, as one line for its details: its fit label, its location
 * and its pay, e.g. "Top match: strong match, fits your location rules, pay reaches your target." Null when it isn't one.
 */
export function topMatchReason(job: Job, jobs: readonly Job[], applications: readonly Application[]): string | null {
  if (!topMatches(jobs, applications).some(({ id }) => id === job.id)) return null;
  const pay = job.pay ? PAY_WORDS[job.pay.verdict as keyof typeof PAY_WORDS] : "no pay listed";
  return `Top match: ${[lower(fitLabel(job)!.text), lower(LOCATION_PASS), pay].join(", ")}.`;
}
