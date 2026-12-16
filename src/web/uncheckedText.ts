// The words of the notice that job postings still need the hidden-text check (UncheckedPostings). Plain and calm: it
// names no fault and asks for nothing yet.

/** "1 job posting still needs a check", "10 job postings still need a check". */
export const uncheckedHeading = (count: number) => (count === 1 ? "1 job posting still needs a check" : `${count} job postings still need a check`);

/** Why it matters, and that the scores are probably fine. */
export const uncheckedBody = (count: number) =>
  "Job postings sometimes contain hidden text written to mislead AI tools, which could make a score wrong. JobSleuth normally checks for this, but the check didn't run on " +
  (count === 1 ? "this one. Its score is probably fine." : `these ${count}. Their scores are probably fine.`);

// Check them now (PostingCheck): JobSleuth's own check of those postings, its progress and how it ended.

export const CHECK_BUTTON = "Check them now";
export const CHECKING_REASON = "JobSleuth is checking job postings.";
export const CHECK_CLOSE = "Close";

/** "Checking 3 of 10…". */
export const checkingText = (at: number, total: number) => `Checking ${at} of ${total}…`;

/** How a check ended, from its counts: "All 10 are clear.", or the clear part, then the flagged and unloaded parts. */
export function endingText({ total, clear, flagged, unloaded }: { total: number; clear: number; flagged: unknown[]; unloaded: unknown[] }): {
  clear: string | null;
  flagged: string | null;
  unloaded: string | null;
} {
  if (clear === total) return { clear: total === 1 ? "It's clear." : `All ${total} are clear.`, flagged: null, unloaded: null };
  return {
    clear: clear === 0 ? null : `${clear} ${clear === 1 ? "is" : "are"} clear.`,
    flagged: flagged.length === 0 ? null : `${flagged.length} ${flagged.length === 1 ? "is" : "are"} worth a closer look:`,
    unloaded:
      unloaded.length === 0
        ? null
        : `${unloaded.length} couldn't be checked because the posting didn't load. Read ${unloaded.length === 1 ? "it" : "them"} yourself before you apply.`,
  };
}

/**
 * What the details of a job the check flagged say first, in plain words that fit any of what the guard looks for:
 * text that reads like instructions to an AI tool, hidden or invisible text, hidden links. Calm, as the notice is.
 */
export const FLAGGED_POSTING =
  "This posting has text that reads like instructions to an AI tool, or text or links hidden from view. Its score could be wrong, so read the posting yourself.";
export const FOUND_HEADING = "What the check found:";

/** A job the check names, as text: "Company — Title". */
export const checkedName = ({ company, title }: { company: string; title: string }) => `${company} — ${title}`;
