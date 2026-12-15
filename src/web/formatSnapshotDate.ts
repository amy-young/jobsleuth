/**
 * The snapshot's `today` (YYYY-MM-DD) as a short date ("Nov 20, 2026"), or as given when it is not a date.
 * A bare date parses as UTC midnight and is formatted in UTC, so the local zone never shifts the day.
 */
export function formatSnapshotDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  // Built per call, so the zone test in Frame.test.ts sees the local zone it sets.
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" }).format(date);
}

/** The snapshot's `today` without its year ("Nov 20"), read the same way as formatSnapshotDate; as given when it is not a date. */
export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(date);
}

/** When the snapshot was exported (its `generatedAt`), in local time: "Dec 12, 4:30 PM". Null when it is not a time. */
export function formatExportTime(generatedAt: string): string | null {
  const date = new Date(generatedAt);
  if (Number.isNaN(date.getTime())) return null;
  // Built per call, like formatSnapshotDate, so a test that sets the zone sees it.
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}
