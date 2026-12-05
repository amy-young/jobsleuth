import { localDate } from "../shared/localDate";
import type { LoadedSnapshot } from "../shared/snapshot";
import { formatSnapshotDate } from "./formatSnapshotDate";

const DAY_MS = 86_400_000;

/**
 * Whole local calendar days from the snapshot's `today` (YYYY-MM-DD) to the local date of `now`.
 * Both are bare dates, which Date.parse reads as UTC midnight, so daylight saving cannot shift the count.
 * NaN when `today` is not a date.
 */
export function snapshotAgeDays(today: string, now: Date): number {
  return Math.round((Date.parse(localDate(now)) - Date.parse(today)) / DAY_MS);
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
