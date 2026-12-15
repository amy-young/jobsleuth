import { daysBetween } from "../shared/localDate";
import type { IsoDate } from "../shared/snapshot";
import { daysText } from "./applicationText";

// The cut-offs design-reference/README.md ("Posted line") records: days up to 13, whole weeks from 14 days (so never
// "1 week"), whole 30-day months from 63 days (9 weeks, so never "1 month" right after "8 weeks").
export const WEEKS_FROM_DAYS = 14;
export const MONTHS_FROM_DAYS = 63;

/**
 * How old a posting is, counted from its posted date to the snapshot's `today`, never the viewer's clock, so it
 * matches the rest of the screen. Null, so nothing shows, when the posted date is unknown, not a date, or after today.
 */
export function postedAgeText(postedDate: IsoDate | null, today: IsoDate): string | null {
  if (postedDate === null) return null;
  const days = daysBetween(postedDate, today);
  if (!(days >= 0)) return null;
  if (days === 0) return "Posted today";
  if (days === 1) return "Posted yesterday";
  if (days < WEEKS_FROM_DAYS) return `Posted ${daysText(days)} ago`;
  if (days < MONTHS_FROM_DAYS) return `Posted ${Math.floor(days / 7)} weeks ago`;
  return `Posted ${Math.floor(days / 30)} months ago`;
}
