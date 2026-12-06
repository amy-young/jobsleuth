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
