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

/**
 * Every reason "What didn't work?" can hold, by the key saved for it, with its words and whether the form offers it;
 * the offered ones, in the order here, are the checkboxes shown. Keys are stored, so a key never changes or goes.
 */
export const WHY_CHOICES = {
  company: { words: "The company", offered: true },
  office_days: { words: "Too many office days", offered: true },
  location_travel: { words: "Location or travel", offered: true },
  pay_low: { words: "Pay too low", offered: true },
  role_kind: { words: "Wrong kind of role", offered: true },
  seniority: { words: "Too senior or too junior", offered: true },
  other: { words: "Something else", offered: true },
  // Saved before issue-198 made the question check all that apply: read with their own words, never offered again.
  location: { words: "Location or office days", offered: false },
  pay: { words: "Pay", offered: false },
  role: { words: "The role", offered: false },
} as const;

export type WhyChoice = keyof typeof WHY_CHOICES;

export const isWhyChoice = (value: unknown): value is WhyChoice => typeof value === "string" && Object.hasOwn(WHY_CHOICES, value);

/** The choices the form offers, in order; derived from WHY_CHOICES. */
export const OFFERED_WHYS = (Object.keys(WHY_CHOICES) as WhyChoice[]).filter((key) => WHY_CHOICES[key].offered);

export const isOfferedWhy = (value: unknown): value is WhyChoice => isWhyChoice(value) && WHY_CHOICES[value].offered;

/** The most characters the owner's own words on what didn't work may have. */
export const WHY_WORDS_MAX = 1000;

/**
 * What didn't work about a hidden job, as the owner said it: the choices they checked, in order, their own words
 * (trimmed), or both; never neither. issue-163-remember-reason reads this, through hiddenRows and HiddenJob.why, to
 * turn it into a rule.
 */
export interface HideWhy {
  choices: WhyChoice[];
  words: string | null;
}

/** A job hidden from Job matches, why, and when (a toISOString time); `why` only once the owner said what didn't work. */
export interface HiddenJob {
  job: Job;
  reason: HideReason;
  hiddenAt: string;
  why?: HideWhy;
}
