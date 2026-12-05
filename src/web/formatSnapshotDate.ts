/** The snapshot's generatedAt timestamp or today date as a short UTC date ("Nov 20, 2026"), or as given when it is not a date. */
export function formatSnapshotDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  // Built per call, so the zone test in Frame.test.ts sees the local zone it sets.
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" }).format(date);
}
