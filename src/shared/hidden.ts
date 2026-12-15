import type { Job } from "./snapshot";

/**
 * Why a job was hidden from Job matches: the one list of reasons, with the words the Hidden jobs list shows for each and
 * whether the owner's page may ask for it. The automatic closed-job check and "Not for me" add their own reasons here.
 */
export const HIDE_REASONS = {
  marked_closed: { words: "You marked it closed", byOwner: true },
} as const;

export type HideReason = keyof typeof HIDE_REASONS;

export const isHideReason = (value: unknown): value is HideReason => typeof value === "string" && Object.hasOwn(HIDE_REASONS, value);

/** A job hidden from Job matches, why, and when (a toISOString time). */
export interface HiddenJob {
  job: Job;
  reason: HideReason;
  hiddenAt: string;
}
