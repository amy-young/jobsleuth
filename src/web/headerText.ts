import { isMatch, type LoadedSnapshot, type Snapshot } from "../shared/snapshot";
import { daysText } from "./applicationText";
import { closingWithinWindow, deadlineGaps, noDeadlinePart } from "./closingWindow";
import { isNewToday } from "./filterAndSortJobs";
import { formatExportTime, formatShortDate, formatSnapshotDate } from "./formatSnapshotDate";
import type { ScreenKey } from "./screens";
import { snapshotNotices } from "./staleness";

// The words of the header every screen opens with: the snapshot status pill and each screen's summary line. Every
// count comes from the snapshot; whether it is stale is staleness.ts's call, and what closes soon is closingWindow.ts's.

/** The snapshot status pill: its tone (the colour pair), its icon, its words and, after them, the date it is about. */
export interface StatusPill {
  tone: "good" | "warn" | "demo";
  icon: "check" | "clock" | null;
  words: string;
  time: { dateTime: string; text: string } | null;
}

/**
 * The demo says so; otherwise an own snapshot past STALE_AFTER_DAYS says how old it is and its date ("22 days old ·
 * Nov 20"), and one within it says it is up to date and when it was exported ("Up to date · Dec 12, 4:30 PM"). The
 * demo wins over stale: the notice above the screen still says when the demo is old.
 */
export function statusPill(loaded: LoadedSnapshot, now: Date): StatusPill {
  const { today, generatedAt } = loaded.snapshot;
  if (loaded.source === "demo") return { tone: "demo", icon: null, words: "Demo data", time: null };
  const { stale } = snapshotNotices(loaded, now);
  if (stale) return { tone: "warn", icon: "clock", words: `${daysText(stale.ageDays)} old`, time: { dateTime: today, text: formatShortDate(today) } };
  const exported = formatExportTime(generatedAt);
  return {
    tone: "good",
    icon: "check",
    words: "Up to date",
    time: exported === null ? { dateTime: today, text: formatSnapshotDate(today) } : { dateTime: generatedAt, text: exported },
  };
}

/** One part of a summary line; a strong part is the one the eye should land on. */
export interface SummaryPart {
  text: string;
  strong: boolean;
}

/** What goes between a summary's parts. */
export const SUMMARY_SEPARATOR = " · ";

/**
 * The muted line under a screen's name, or null for a screen that has none. Job matches: "84 scored · 13 new today · 3
 * close this week · 78 list no deadline": new today is a job ranked on the snapshot's own day (isNewToday, as the New
 * today button counts), what closes is what the applications screen's closing-soon list shows, worded by its window,
 * and the last part, only when a scored job lists no deadline, is closingWindow.ts's count of them.
 */
export function screenSummary(screen: ScreenKey, snapshot: Snapshot): SummaryPart[] | null {
  if (screen !== "jobs") return null;
  const newToday = snapshot.jobs.filter((job) => isNewToday(job, snapshot.today)).length;
  const closing = closingWithinWindow(snapshot).length;
  const windowDays = snapshot.thresholds.closingWindowDays;
  const when = windowDays === 7 ? "this week" : `within ${daysText(windowDays)}`;
  const noDeadline = noDeadlinePart(deadlineGaps(snapshot).jobs.missing);
  return [
    { text: `${snapshot.jobs.filter(isMatch).length} scored`, strong: false },
    { text: `${newToday} new today`, strong: true },
    { text: `${closing} ${closing === 1 ? "closes" : "close"} ${when}`, strong: false },
    ...(noDeadline === null ? [] : [{ text: noDeadline, strong: false }]),
  ];
}
