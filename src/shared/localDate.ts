const DAY_MS = 86_400_000;

/** The local calendar day of a time, as `YYYY-MM-DD`. The one place a timestamp becomes a day. */
export function localDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Whole calendar days from `from` to `to`, both bare `YYYY-MM-DD` dates; negative when `to` is earlier.
 * Date.parse reads a bare date as UTC midnight, so daylight saving cannot shift the count. NaN when either is not a date.
 */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}
