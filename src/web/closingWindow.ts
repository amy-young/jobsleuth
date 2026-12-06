import type { Application, Closing, Snapshot } from "../shared/snapshot";
import { stageText } from "./applicationText";

// Which of the snapshot's closingSoon items the applications screen lists, in what order, and how it words them.
// The window is the snapshot's thresholds.closingWindowDays and the days left are each item's own `days`,
// counted by the exporter from the snapshot's today; nothing here reads the viewer's clock.

export interface ClosingRow {
  item: Closing;
  /** A tracker item's application, matched by id; null for a ranked item, and for a tracker item whose application is not in the snapshot. */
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
      application:
        item.where === "tracker" ? (snapshot.applications.find((app) => app.id === item.applicationId) ?? null) : null,
    }));
}

export function daysLeftText(days: number): string {
  return days === 0 ? "Closes today" : days === 1 ? "1 day left" : `${days} days left`;
}

/**
 * Where the item comes from: one of my applications (named by its stage), or a ranked match I have not applied to.
 * A tracker item whose application is not in the snapshot says so; a ranked item has no application by design.
 */
export function closingSourceText(row: ClosingRow): string {
  if (row.item.where === "ranked") return "Ranked match, not applied";
  return row.application ? `Your application · ${stageText(row.application)}` : MISSING_APPLICATION;
}

export const MISSING_APPLICATION = "Your application is not in this snapshot";

export function closingHeading(windowDays: number): string {
  return `Closing within ${windowDays} days`;
}

export function noneClosingText(windowDays: number): string {
  return `Nothing closes within ${windowDays} days of the snapshot's date.`;
}
