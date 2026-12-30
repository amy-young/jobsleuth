import type { PastRun } from "../shared/run";
import type { Application, Draft, Job, Snapshot } from "../shared/snapshot";
import { NOT_SCORED } from "./chips";
import { applicationForJob, findApplication } from "./findApplication";

// How the applications screen words an application. The screen renders these as React text.

/** The application's stage: its bucket, with the tracker's status after it when the status says something more. */
export function stageText(app: Application): string {
  const status = app.status.trim();
  return status === "" || status.toLowerCase() === app.bucket.toLowerCase() ? app.bucket : `${app.bucket} · ${status}`;
}

/** An application's stage where a job or a deadline names it: "Your application · Drafted". */
export function applicationStageText(app: Application): string {
  return `Your application · ${stageText(app)}`;
}

/** Whether the application is a draft, not yet sent. */
export function isDraft(app: Application): boolean {
  return app.bucket === "Drafted";
}

/** The button on a match that opens Applications at its draft. */
export const REVIEW_DRAFT = "Review draft";

/** An application by its company and role: "Quillmark — Product Marketing Manager, AI". Its card's accessible name. */
export function applicationName(app: Application): string {
  return `${app.company} — ${app.role}`;
}

/** The link on an application's card to its job on Job matches (jobForApplication's): "On your job matches · 81 fit". */
export function appJobText(job: Pick<Job, "score">): string {
  return `On your job matches · ${job.score === null ? NOT_SCORED : `${job.score} fit`}`;
}

/** That link's accessible name, which names the job, since the page has one for each such application. */
export function appJobLabel(job: Pick<Job, "score" | "title" | "company">): string {
  return `${appJobText(job)}: ${job.title} at ${job.company}`;
}

/** Review draft's accessible name: the application it opens, then, where several runs could offer it, the one it is on. */
export function reviewDraftLabel(app: Application, from?: string): string {
  return `${REVIEW_DRAFT}: ${applicationName(app)}${from ? `, ${from}` : ""}`;
}

/**
 * The application a finished Review fit and draft run's draft is, for Review draft on its Activity row: the one whose
 * posting is the run's (applicationForJob, as on Job matches), while it is still a draft. Null for a run that drafted
 * nothing, for any other run, and when no draft in the snapshot is at its posting.
 */
export function draftToReview(run: Pick<PastRun, "type" | "focus" | "documents">, applications: readonly Application[]): Application | null {
  if (run.type !== "apply" || run.documents === null || run.focus === null) return null;
  const app = applicationForJob({ url: run.focus }, applications);
  return app && isDraft(app) ? app : null;
}

/** What the application's date is: a draft has not been applied to yet. */
export function dateLabel(app: Application): string {
  return isDraft(app) ? "Drafted" : "Applied";
}

/**
 * The application's fit score, which the tracker sets when the application is drafted, after company research, worded
 * so it never reads like a match card's score chip ("84 fit"). Shown as given, never compared with the initial score.
 */
export function reviewedFitText(fit: number | null): string {
  return fit === null ? "No reviewed fit" : `Reviewed fit ${fit}`;
}

export const NO_APPLICATIONS = "No applications in this snapshot.";

/** A draft with the application it names, or null when its `applicationId` matches no application in the snapshot. */
export interface DraftEntry {
  draft: Draft;
  app: Application | null;
}

/** Each of the snapshot's drafts, in snapshot order, joined to its application on `applicationId`. */
export function draftEntries(snapshot: Snapshot): DraftEntry[] {
  return snapshot.drafts.map((draft) => ({ draft, app: findApplication(snapshot.applications, draft.applicationId) }));
}

/** A count of days, singular for exactly 1 ("1 day", "0 days", "30 days"). The one place the day/days choice is made. */
export function daysText(n: number): string {
  return `${n} ${n === 1 ? "day" : "days"}`;
}

/** How long ago the draft was written, as the snapshot counts it. */
export function draftAgeText(ageDays: number | null): string {
  if (ageDays === null) return "Age not in the snapshot";
  return ageDays === 0 ? "Drafted today" : `Drafted ${daysText(ageDays)} ago`;
}

/**
 * The stale mark, worded with the snapshot's own threshold (`thresholds.draftStaleDays`) to match
 * the rule described on `drafts[].stale` in schema/snapshot.schema.json.
 * Whether a draft is stale is the snapshot's `stale` verdict, shown as given and never recalculated.
 */
export function staleText(thresholdDays: number): string {
  return `Stale · ${daysText(thresholdDays)} or more`;
}

export const NO_DRAFTS = "No drafts in this snapshot.";

/** How long the application has been quiet, as the snapshot counts it. */
export function daysQuietText(days: number): string {
  return `Quiet ${daysText(days)}`;
}

/** How many follow-ups have been sent for the application. */
export function followupsSentText(count: number): string {
  if (count === 0) return "No follow-ups sent";
  return count === 1 ? "1 follow-up sent" : `${count} follow-ups sent`;
}

/** The mark on a follow-up the snapshot says is due: a word, so it never relies on colour alone. */
export const FOLLOWUP_DUE = "Follow-up due";
/** The one wording for any part of the screen whose applicationId names no application in the snapshot. */
export const APPLICATION_MISSING = "Application not in this snapshot";
export const NO_FOLLOWUPS = "No follow-ups in this snapshot.";
