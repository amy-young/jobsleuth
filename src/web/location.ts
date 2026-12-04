import type { Job } from "../shared/snapshot";
import type { ChipTone } from "./pay";

// The one place a location verdict and flag become words and a colour. Every screen that shows location imports it,
// so no PASS/FLAG or category code reaches the screen. The verdict is shown as given, never recalculated.

export const LOCATION_FALLBACK = "Location flagged";

/** A flag's category in words: underscores become spaces, the first letter is capitalised, the rest is kept as given. */
export function locationFlagLabel(category: string | null | undefined): string {
  if (typeof category !== "string") return LOCATION_FALLBACK;
  const words = category.replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (!words || words.toLowerCase() === "unknown") return LOCATION_FALLBACK;
  return words[0]!.toUpperCase() + words.slice(1);
}

/** What a location chip says, and its tone. The verdict decides; the flag only supplies the words. */
export function locationChip(job: Pick<Job, "locationVerdict" | "locationFlag">): { text: string; tone: ChipTone } {
  if (job.locationVerdict === "PASS") return { text: "Location OK", tone: "good" };
  if (job.locationVerdict === "FLAG") return { text: locationFlagLabel(job.locationFlag?.category), tone: "check" };
  return { text: "Location not checked", tone: "none" };
}

/** Why a flagged location was flagged: the reason as given, or the category in words when there is none. Null when not flagged. */
export function locationReason(job: Pick<Job, "locationVerdict" | "locationFlag">): string | null {
  if (job.locationVerdict !== "FLAG") return null;
  const reason = job.locationFlag?.reason;
  return reason?.trim() ? reason : locationFlagLabel(job.locationFlag?.category);
}

/** The job's location as shown on the place line. */
export function placeText(location: string | null): string {
  return location?.trim() ? location : "Location not listed";
}
