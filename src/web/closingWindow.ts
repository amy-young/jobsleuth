import { type Application, type Closing, isMatch, type Snapshot } from "../shared/snapshot";
import { APPLICATION_MISSING, applicationStageText, daysText } from "./applicationText";
import { applicationForJob, findApplication } from "./findApplication";

// Which of the snapshot's closingSoon items the applications screen lists, in what order, and how it words them.
// The window is the snapshot's thresholds.closingWindowDays and the days left are each item's own `days`,
// counted by the exporter from the snapshot's today; nothing here reads the viewer's clock.

export interface ClosingRow {
  item: Closing;
  /**
   * A tracker item's application, matched by id; a ranked item's, matched to its job by posting address
   * (applicationForJob). Null when there is none in the snapshot.
   */
  application: Application | null;
}

/** The items not yet closed and within the window, fewest days first, then earliest deadline. */
export function closingWithinWindow(snapshot: Snapshot): ClosingRow[] {
  const windowDays = snapshot.thresholds.closingWindowDays;
  return snapshot.closingSoon.items
    .filter((item) => item.days >= 0 && item.days <= windowDays)
    .sort((a, b) => a.days - b.days || (a.deadline < b.deadline ? -1 : a.deadline > b.deadline ? 1 : 0))
    .map((item) => ({
      item,
      application: item.where === "tracker" ? findApplication(snapshot.applications, item.applicationId) : rankedApplication(snapshot, item),
    }));
}

/** A ranked item's application: the one its job's posting address belongs to, or null when it has none or no job. */
function rankedApplication(snapshot: Snapshot, item: Closing): Application | null {
  const job = snapshot.jobs.find(({ id }) => id === item.jobId);
  return job ? applicationForJob(job, snapshot.applications) : null;
}

export function daysLeftText(days: number): string {
  return days === 0 ? "Closes today" : `${daysText(days)} left`;
}

/**
 * Where the item comes from: one of my applications (named by its stage), whether the item is the tracker's or a scored
 * match whose posting address is an application's, or a scored match with no application. A tracker item whose
 * application is not in the snapshot says so.
 */
export function closingSourceText(row: ClosingRow): string {
  if (row.application) return applicationStageText(row.application);
  return row.item.where === "ranked" ? "Scored match, not applied" : APPLICATION_MISSING;
}

export function closingHeading(windowDays: number): string {
  return `Closing within ${daysText(windowDays)}`;
}

export function noneClosingText(windowDays: number): string {
  return `Nothing closes within ${daysText(windowDays)} of the snapshot's date.`;
}

/** How many of one kind list no deadline, out of how many there are. */
export interface DeadlineGap {
  missing: number;
  total: number;
}

/**
 * What lists no deadline: the open applications, from the exporter's coverage counts, and the scored matches, counted
 * from snapshot.jobs (isMatch: an added job ruled out or not scored isn't one). The page's snapshot already has hidden jobs taken out (withHidden), so a hidden job is not
 * counted, and the total is the summary line's "N scored".
 */
export function deadlineGaps(snapshot: Snapshot): { applications: DeadlineGap; jobs: DeadlineGap } {
  const { trackerOpen, trackerWithDeadline } = snapshot.closingSoon.coverage;
  const matches = snapshot.jobs.filter(isMatch);
  return {
    applications: { missing: Math.max(0, trackerOpen - trackerWithDeadline), total: trackerOpen },
    jobs: { missing: matches.filter((job) => job.deadline === null).length, total: matches.length },
  };
}

/** The summary line's part for the scored jobs with no deadline ("78 list no deadline"), or null when none lacks one. */
export function noDeadlinePart(missing: number): string | null {
  if (missing === 0) return null;
  return `${missing} ${missing === 1 ? "lists" : "list"} no deadline`;
}

/**
 * The closing-soon section's note on what lists no deadline, naming only the kinds that have some, applications first:
 * "No deadline is listed for 5 of 5 open applications and 78 of 79 scored jobs, so check those postings yourself."
 * Null when every open application and scored job has one.
 */
export function noDeadlineText(snapshot: Snapshot): string | null {
  const { applications, jobs } = deadlineGaps(snapshot);
  const clauses = [
    gapClause(applications, "open application", "open applications"),
    gapClause(jobs, "scored job", "scored jobs"),
  ].filter((clause) => clause !== null);
  if (clauses.length === 0) return null;
  return `No deadline is listed for ${clauses.join(" and ")}, so check those postings yourself.`;
}

function gapClause({ missing, total }: DeadlineGap, one: string, many: string): string | null {
  return missing === 0 ? null : `${missing} of ${total} ${total === 1 ? one : many}`;
}
