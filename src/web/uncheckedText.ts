// The words of the notice that job postings still need the hidden-text check (UncheckedPostings). Plain and calm: it
// names no fault and asks for nothing yet.

/** "1 job posting still needs a check", "10 job postings still need a check". */
export const uncheckedHeading = (count: number) => (count === 1 ? "1 job posting still needs a check" : `${count} job postings still need a check`);

/** Why it matters, and that the scores are probably fine. */
export const uncheckedBody = (count: number) =>
  "Job postings sometimes contain hidden text written to mislead AI tools, which could make a score wrong. JobSleuth normally checks for this, but the check didn't run on " +
  (count === 1 ? "this one. Its score is probably fine." : `these ${count}. Their scores are probably fine.`);
