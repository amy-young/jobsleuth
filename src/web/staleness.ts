import { daysBetween, localDate } from "../shared/localDate";
import type { LoadedSnapshot } from "../shared/snapshot";
import { formatSnapshotDate } from "./formatSnapshotDate";

/**
 * Whole local calendar days from the snapshot's `today` (YYYY-MM-DD) to the local date of `now`.
 * Counted as daysBetween does, so daylight saving cannot shift it.
 * NaN when `today` is not a date.
 */
export function snapshotAgeDays(today: string, now: Date): number {
  return daysBetween(today, localDate(now));
}

/** What the page says about the snapshot's age and the threshold the server used. */
export interface SnapshotNoticeFacts {
  /** Present when the snapshot is more than the threshold's days old. */
  stale: { ageDays: number; date: string } | null;
  /** Present when STALE_AFTER_DAYS was invalid: its raw value, and the days used instead. */
  invalid: { raw: string; days: number } | null;
}

export function snapshotNotices({ snapshot, staleAfter }: LoadedSnapshot, now: Date): SnapshotNoticeFacts {
  const ageDays = snapshotAgeDays(snapshot.today, now);
  return {
    stale: ageDays > staleAfter.days ? { ageDays, date: formatSnapshotDate(snapshot.today) } : null,
    invalid: staleAfter.invalid === null ? null : { raw: staleAfter.invalid, days: staleAfter.days },
  };
}
