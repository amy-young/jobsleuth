import type { Application, Closing, Snapshot } from "../shared/snapshot";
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
