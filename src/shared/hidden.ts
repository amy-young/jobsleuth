import type { Job } from "./snapshot";

/**
 * Why a job was hidden from Job matches: the one list of reasons, with the words the Hidden jobs list shows for each,
 * the word it puts before the time ("Hidden Dec 14, 4:30 PM"), whether the owner's page may ask for it, and whether
 * hiding for it asks "What didn't work?" (HideWhy). `posting_closed` is Check for closed jobs' (src/server/closedCheck.ts).
 */
export const HIDE_REASONS = {
  marked_closed: { words: "You marked it closed", when: "Hidden", byOwner: true, asksWhy: false },
  not_for_me: { words: "You marked it Not for me", when: "Hidden", byOwner: true, asksWhy: true },
  posting_closed: { words: "The posting says it has closed", when: "Checked", byOwner: false, asksWhy: false },
} as const;

export type HideReason = keyof typeof HIDE_REASONS;

export const isHideReason = (value: unknown): value is HideReason => typeof value === "string" && Object.hasOwn(HIDE_REASONS, value);

/** The choices "What didn't work?" offers, by key, with their words; the order here is the order shown. */
export const NOT_FOR_ME_WHYS = {
  company: "The company",
  location: "Location or office days",
  pay: "Pay",
  role: "The role",
  other: "Something else",
} as const;

export type WhyChoice = keyof typeof NOT_FOR_ME_WHYS;

export const isWhyChoice = (value: unknown): value is WhyChoice => typeof value === "string" && Object.hasOwn(NOT_FOR_ME_WHYS, value);

/** The most characters the owner's own words on what didn't work may have. */
export const WHY_WORDS_MAX = 1000;

/**
 * What didn't work about a hidden job, as the owner said it: one of the choices, their own words (trimmed), or both;
 * never neither. issue-163-remember-reason reads this, through hiddenRows and HiddenJob.why, to turn it into a rule.
 */
export interface HideWhy {
  choice: WhyChoice | null;
  words: string | null;
}

/** A job hidden from Job matches, why, and when (a toISOString time); `why` only once the owner said what didn't work. */
export interface HiddenJob {
  job: Job;
  reason: HideReason;
  hiddenAt: string;
  why?: HideWhy;
}
