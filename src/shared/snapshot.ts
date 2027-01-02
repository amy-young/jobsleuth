// The contract with the exporter: TypeScript types that mirror schema/snapshot.schema.json
// one-to-one, nullability included. Change them only together with the schema.

import type { HiddenJob } from "./hidden";

/** A calendar date, YYYY-MM-DD. */
export type IsoDate = string;
/** An http(s) URL. Snapshot URLs are never anything else, but links still go through the link helper. */
export type Url = string;
/** A job id (`j…`) or application id (`a…`). */
export type Id = string;

export interface Snapshot {
  schemaVersion: string;
  /** YYYY-MM-DDTHH:MM:SSZ */
  generatedAt: string;
  today: IsoDate;
  candidate: { name: string | null };
  /** Pay targets in USD thousands. */
  targets: { currency: "USD"; unit: "thousands"; floor: number; target: number; optimum: number };
  thresholds: {
    followupDays: number;
    maxFollowups: number;
    draftStaleDays: number;
    closingWindowDays: number;
    researchTtlDays: number;
  };
  ranking: { eligible: number; vetoed: number; new: number; unreachable: number; expired: number; scraped: boolean };
  jobs: Job[];
  applications: Application[];
  followups: Followup[];
  drafts: Draft[];
  closingSoon: {
    items: Closing[];
    coverage: { trackerWithDeadline: number; trackerOpen: number; rankedWithDeadline: number; rankedTotal: number };
  };
  research: Company[];
  researchAlerts: ResearchAlert[];
  stats: Stats;
  warnings: string[];
}

/** The exporter's precomputed verdict of a pay range against the targets. Shown as given, never recalculated. */
export type PayVerdict = "below_floor" | "floor" | "target" | "optimum" | "total_comp" | "total_comp_below_floor";

/** Pay in USD thousands. */
export interface Pay {
  min: number;
  max: number;
  single: boolean;
  totalComp: boolean;
  basis: string | null;
  verdict: PayVerdict;
  minBelowFloor: boolean;
}

export interface Job {
  id: Id;
  title: string;
  company: string;
  location: string | null;
  url: Url | null;
  /** The fit score. */
  score: number | null;
  /** The fit verdict (e.g. "Strong Fit"), not the pay verdict. */
  verdict: string | null;
  postedDate: IsoDate | null;
  deadline: IsoDate | null;
  rankDate: IsoDate | null;
  portal: string | null;
  strengths: string[];
  gaps: string[];
  pay: Pay | null;
  locationVerdict: "PASS" | "FLAG" | null;
  locationFlag: { category: string; reason: string | null } | null;
  languageFlag: { note: string | null } | null;
  tracked: "role" | "company" | null;
  /** How the job is worked; absent in snapshots from exporters before ai-job-search#2. */
  workArrangement?: "remote" | "hybrid" | "onsite" | "unstated";
  /** Office days a week, when stated; absent in older snapshots. */
  officeDays?: number | null;
  /** Whether /rank's hidden-text check on the posting ran and what it found; absent means unknown (snapshots exported before the field), not unchecked. */
  postingCheck?: "clean" | "flagged" | "not_run";
  /** Who put the job in the job search: the candidate from a posting link, or Find jobs; absent in snapshots exported before the field, shown as Find jobs. */
  addedBy?: "candidate" | "find_jobs";
  /**
   * Set only on a job the candidate added themselves that their rules ruled out: location (locationVerdict is then
   * null and locationFlag names the rule) or language (languageFlag says how). It may carry a score and verdict as
   * given, or score and verdict null; either way it is not a match (isMatch). Absent: it passed the rules, as in
   * snapshots exported before the field. An added job not scored yet has score and verdict null instead.
   */
  ruledOut?: "location" | "language";
  /**
   * Set only on a job the candidate didn't add (no addedBy "candidate") that AI Job Search's list
   * (job_scraper/seen_jobs.json) holds as skipped (Find jobs set it aside) or expired (its deadline passed or its posting
   * closed). The exporter lists such a job only once the candidate looked it up with Add a job and was told it's already
   * on the list, never every skipped or expired entry. It is not a match: a skipped job has score and verdict null, and
   * an expired one keeps what it was scored. Absent: a listed job as before, as in every earlier snapshot.
   */
  folderStatus?: "skipped" | "expired";
  /** The four parts of the fit score, each 0-100 and possibly a decimal; absent before schema 1.1.0 and for jobs scored before the parts were saved. `score` is never worked out from them. */
  scores?: FitScores;
}

/** The four parts AI Job Search's job evaluation scores a job on, each 0-100. */
export interface FitScores {
  technical: number;
  experience: number;
  behavioral: number;
  career: number;
}

export type Bucket = "Drafted" | "Active" | "Interview" | "Offer" | "Hired" | "Rejected/Closed";

export interface DocumentFile {
  /** Relative path under cv/ or cover_letters/, ending in .pdf. */
  path: string;
  compiled: boolean;
}

export interface Application {
  id: Id;
  date: IsoDate | null;
  company: string;
  role: string;
  sector: string | null;
  roleType: string | null;
  channel: string | null;
  status: string;
  bucket: Bucket;
  unknownStatus: boolean;
  contact: string | null;
  fit: number | null;
  notes: string;
  source: Url | null;
  deadline: IsoDate | null;
  cv: DocumentFile | null;
  coverLetter: DocumentFile | null;
  pay: Pay | null;
  stageReached: number;
  outcomeStages: string[];
}

export interface Followup {
  applicationId: Id;
  sent: IsoDate;
  daysSent: number;
  daysQuiet: number;
  followupsSent: number;
  due: boolean;
  action: string;
}

export interface Draft {
  applicationId: Id;
  ageDays: number | null;
  deadlineDays: number | null;
  stale: boolean;
}

export interface Closing {
  deadline: IsoDate;
  days: number;
  where: "tracker" | "ranked";
  applicationId: Id | null;
  jobId: Id | null;
  company: string;
  title: string;
  url: Url | null;
  status: string;
  score: number | null;
}

export interface BenefitItem {
  value: string;
  basis: "posting" | "company_page" | "third_party" | "unknown";
  url: Url | null;
}

export interface Company {
  company: string;
  fetchedDate: IsoDate | null;
  ageDays: number | null;
  stale: boolean;
  unreadable: boolean;
  applicationIds: Id[];
  openApplicationIds: Id[];
  sources: { name: string; notes: string; urls: Url[] }[];
  networkNote: string;
  benefits: {
    checkedDate: IsoDate | null;
    region: string | null;
    notes: string;
    items: {
      pto: BenefitItem;
      health: BenefitItem;
      retirement: BenefitItem;
      parental_leave: BenefitItem;
      equity: BenefitItem;
      other: BenefitItem;
    };
    askRecruiter: string[];
  } | null;
}

export interface ResearchAlert {
  company: string;
  reason: "stale" | "undated" | "missing";
  ageDays: number | null;
  openApplicationIds: Id[];
}

export interface Stats {
  buckets: Record<string, number>;
  sent: number;
  funnel: { stage: "Applied" | "Interview" | "Offer" | "Hired"; count: number }[];
  pastScreenPct: number | null;
  rejectionPct: number | null;
  bySector: Record<string, number>;
  byChannel: Record<string, number>;
}

/** Where the snapshot came from: the bundled demo fixture, or the file SNAPSHOT_PATH names. */
export type SnapshotSource = "demo" | "own";

/**
 * The out-of-date threshold the server used, from STALE_AFTER_DAYS: whole days, and the raw value when it was
 * invalid and the default was used instead (`null` when it was valid or unset).
 */
export interface StaleAfter {
  days: number;
  invalid: string | null;
}

/**
 * What GET /api/snapshot answers: the snapshot, where it came from, and the out-of-date threshold to judge it by. The
 * server leaves hidden jobs out of the snapshot's jobs and ranked closing items (src/server/hiddenJobs.ts) and lists
 * them in `hidden`; absent means none. It lays JobSleuth's own posting checks over jobs whose check didn't run
 * (src/server/postingChecks.ts), and lists what the flagged ones found in `postingChecks`; absent means none.
 */
export interface LoadedSnapshot {
  source: SnapshotSource;
  snapshot: Snapshot;
  staleAfter: StaleAfter;
  hidden?: HiddenJob[];
  postingChecks?: PostingFinding[];
}

/**
 * What JobSleuth's own posting check found in one job's posting it flagged: the lines AI Job Search's posting guard
 * found, as it wrote them, never markup.
 */
export interface PostingFinding {
  jobId: Id;
  found: string[];
  checkedAt: string;
}

/** What GET /api/snapshot answers when the snapshot cannot be used: why, in one sentence, and which file. */
export interface SnapshotProblem {
  problem: string;
  path: string;
}

/** Either answer of GET /api/snapshot; tell them apart with `"problem" in answer`. */
export type SnapshotAnswer = LoadedSnapshot | SnapshotProblem;

/**
 * The jobs that still need the hidden-text check on their posting: those whose check didn't run. The one place that
 * rule lives. A job with no `postingCheck` is unknown (an older snapshot) and isn't one; `clean` and `flagged` were
 * checked and aren't either.
 */
export const uncheckedJobs = <T extends Pick<Job, "postingCheck">>(jobs: readonly T[]) => jobs.filter((job) => job.postingCheck === "not_run");

/** How many jobs still need the hidden-text check on their posting (uncheckedJobs). */
export const uncheckedPostings = (jobs: readonly Pick<Job, "postingCheck">[]) => uncheckedJobs(jobs).length;

/**
 * How many jobs wait to be scored, by the snapshot's own count: jobs found but not yet scored, plus postings that
 * couldn't be read last time and will be tried again. The one place that rule lives, for the Score jobs button and
 * the line after a run's refresh.
 */
export const waitingToScore = (snapshot: Pick<Snapshot, "ranking">) => snapshot.ranking.new + snapshot.ranking.unreachable;

/**
 * A scored match: a job that passed the rules (no `ruledOut`), isn't a skipped or expired folder job (no
 * `folderStatus`) and has a fit score. The one place that rule lives, for the counts of scored matches and the job an
 * Add a job run scored.
 */
export const isMatch = (job: Pick<Job, "ruledOut" | "folderStatus" | "score">) =>
  job.ruledOut === undefined && job.folderStatus === undefined && job.score !== null;

/**
 * A job that passed the rules but isn't scored yet (an added job, score null): its card offers Score jobs. A skipped
 * folder job (`folderStatus`) is unscored too, but Find jobs set it aside, so it doesn't wait to be scored.
 */
export const waitsToScore = (job: Pick<Job, "ruledOut" | "folderStatus" | "score">) =>
  job.ruledOut === undefined && job.folderStatus === undefined && job.score === null;
