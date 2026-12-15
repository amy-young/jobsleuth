import type { Job } from "../shared/snapshot";
import type { ChipTone } from "./pay";

// The one place a fit verdict becomes words and a colour on a match card, with the score hint and the Top match tag's
// wording. The verdict decides the label; only an exact, known verdict gets one, so no raw verdict reaches the card.
// The reason line is the first strength or gap as given, never rewritten. A low match is never warn (amber): Stretch
// reads as something to work towards, not a rejection.

/** What the score chip means, shown on hover and focus and read as each card's description. */
export const FIT_HINT = "How well this posting fits your profile. It doesn't predict whether you'll be hired.";

/** The tag on the highest-scored jobs not yet tracked as an application (see RankedJob.top). */
export const TOP_MATCH = "Top match";

/** What opens the reason line of a Stretch label, before the first gap. */
export const GAP_LEAD = "To close the gap: ";

/** Each fit verdict the exporter writes, as the card's label: its words, decorative icon, tone and reason source. */
export const FIT_LABELS: Record<string, { text: string; icon: string; tone: ChipTone; from: "strengths" | "gaps" }> = {
  "Strong Fit": { text: "Strong match", icon: "★", tone: "accent", from: "strengths" },
  "Good Fit": { text: "Good match", icon: "✓", tone: "accent", from: "strengths" },
  "Moderate Fit": { text: "Possible match", icon: "◐", tone: "plain", from: "strengths" },
  "Weak Fit": { text: "Stretch", icon: "↗", tone: "plain", from: "gaps" },
  "Poor Fit": { text: "Stretch", icon: "↗", tone: "plain", from: "gaps" },
};

export interface FitLabel {
  text: string;
  icon: string;
  tone: ChipTone;
  /** The line under the card's title, or null when the verdict's source list has nothing in it. */
  line: string | null;
}

/** A job's fit label and reason line. Null without a score or without a known verdict: then the card shows neither. */
export function fitLabel(job: Pick<Job, "verdict" | "score" | "strengths" | "gaps">): FitLabel | null {
  const verdict = typeof job.verdict === "string" ? job.verdict.trim() : "";
  if (job.score === null || !Object.hasOwn(FIT_LABELS, verdict)) return null;
  const known = FIT_LABELS[verdict]!;
  const first = job[known.from][0];
  const line = typeof first === "string" && first.trim() ? (known.from === "gaps" ? GAP_LEAD + first : first) : null;
  return { text: known.text, icon: known.icon, tone: known.tone, line };
}
