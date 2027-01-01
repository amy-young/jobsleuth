import type { Job } from "../shared/snapshot";
import type { ChipTone } from "./pay";

// The one place a location verdict, flag, work arrangement and office days become words and a colour. Every screen that
// shows location imports it, so no PASS/FLAG, category or arrangement code reaches the screen. The verdict is shown as
// given, never recalculated.

/** A job's work arrangement, as AI Job Search exports it. */
export type Arrangement = NonNullable<Job["workArrangement"]>;

/** A job's work arrangement: a job without the field (ranked before AI Job Search exported it) reads as unstated. */
export function arrangementOf(job: Pick<Job, "workArrangement">): Arrangement {
  return job.workArrangement ?? "unstated";
}

/** Each stated arrangement in words, on the chip and in the Work style choice. */
export const ARRANGEMENT_WORDS = { remote: "Remote", hybrid: "Hybrid", onsite: "In office" } as const;

/** Office days in words, for a number of at least one; null otherwise. */
export function officeDaysText(days: number | null | undefined): string | null {
  if (typeof days !== "number" || !Number.isFinite(days) || days < 1) return null;
  return days === 1 ? "1 office day" : `${days} office days`;
}

/** What a passed location says. */
export const LOCATION_PASS = "Fits your location rules";

export const LOCATION_FALLBACK = "Location flagged";

/**
 * A flag's category in words: underscores become spaces, the first letter is capitalised, the rest is kept as given.
 * "Location" alone reads "Check the location".
 */
export function locationFlagLabel(category: string | null | undefined): string {
  if (typeof category !== "string") return LOCATION_FALLBACK;
  const words = category.replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (!words || words.toLowerCase() === "unknown") return LOCATION_FALLBACK;
  if (words.toLowerCase() === "location") return "Check the location";
  return words[0]!.toUpperCase() + words.slice(1);
}

/**
 * What a location chip says, and its tone: the arrangement and office days when stated, then the verdict in words,
 * joined by " · ". The verdict decides the tone; the flag only supplies the words. An added job a location rule ruled
 * out (`ruledOut` "location", its verdict null) reads and looks as a flagged one, by the rule it failed.
 */
export function locationChip(
  job: Pick<Job, "locationVerdict" | "locationFlag" | "workArrangement" | "officeDays" | "ruledOut">,
): { text: string; tone: ChipTone } {
  const arrangement = arrangementOf(job);
  const prefix = [arrangement === "unstated" ? null : ARRANGEMENT_WORDS[arrangement], officeDaysText(job.officeDays)];
  const [verdict, tone]: [string, ChipTone] =
    job.ruledOut === "location" || job.locationVerdict === "FLAG" ? [locationFlagLabel(job.locationFlag?.category), "check"]
    : job.locationVerdict === "PASS" ? [LOCATION_PASS, "good"]
    : ["Location not checked", "none"];
  const parts = prefix.filter((part): part is string => part !== null);
  // After a prefix the verdict reads on in lower case, unless it starts with an acronym ("EU only").
  const rest = parts.length && !/^[A-Z]{2}/.test(verdict) ? verdict[0]!.toLowerCase() + verdict.slice(1) : verdict;
  return { text: [...parts, rest].join(" · "), tone };
}

/**
 * Why a flagged location was flagged, or a location rule ruled an added job out: the reason as given, or the category
 * in words when there is none. Null otherwise.
 */
export function locationReason(job: Pick<Job, "locationVerdict" | "locationFlag" | "ruledOut">): string | null {
  if (job.locationVerdict !== "FLAG" && job.ruledOut !== "location") return null;
  const reason = job.locationFlag?.reason;
  return reason?.trim() ? reason : locationFlagLabel(job.locationFlag?.category);
}

/** The job's location as shown on the place line. */
export function placeText(location: string | null): string {
  return location?.trim() ? location : "Location not listed";
}
