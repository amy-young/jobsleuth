import type { PastRun, Run } from "../shared/run";
import { postingLink } from "../shared/safeLink";
import { isMatch, type Job } from "../shared/snapshot";
import type { RowTone } from "./runText";

// What an Add a job run came to, and the words for it. AI Job Search's /add-job ends its reply with one Result line;
// that line only picks the words. Which job opens is JobSleuth's own: the jobs the run's export added (its scored
// count, Run.changes), or the snapshot's own jobs matched against the link the owner gave. So a posting that gets Claude
// to print a Result line of its own can change what the panel says, but never open a job the run didn't add or find.

/** Why /add-job couldn't read a posting's page, as its Result line names it. Any other reason is `failed`. */
export const UNREADABLE_REASONS = ["sign_in", "blocked", "closed", "removed", "not_found", "no_posting", "robots", "failed"] as const;
export type UnreadableReason = (typeof UNREADABLE_REASONS)[number];

/** What /add-job's Result line said happened. */
export type AddResult =
  | { kind: "added" }
  | { kind: "notScored" }
  | { kind: "already" }
  | { kind: "unreadable"; reason: UnreadableReason }
  | { kind: "notAdded"; why: string };

/** The Result line's forms, the reply's last line exactly; the part in brackets is /add-job's key, a reason or why. */
const FORMS: [RegExp, (inside: string) => AddResult][] = [
  [/^Result: added \((.+)\)$/, () => ({ kind: "added" })],
  [/^Result: added, not scored \((.+)\)$/, () => ({ kind: "notScored" })],
  [/^Result: already on the list \((.+)\)$/, () => ({ kind: "already" })],
  [/^Result: couldn['’]t read it \((.+)\)$/, (reason) => ({ kind: "unreadable", reason: UNREADABLE_REASONS.find((known) => known === reason) ?? "failed" })],
  [/^Result: not added \((.+)\)$/, (why) => ({ kind: "notAdded", why })],
];

/** What the Result line of Claude's closing summary says, read from its last line that isn't blank alone; null for none. */
export function addResult(summary: string | null): AddResult | null {
  const last = (summary ?? "").split(/\r?\n/).filter((line) => line.trim() !== "").at(-1)?.trim() ?? "";
  for (const [form, result] of FORMS) {
    const found = form.exec(last);
    if (found) return result(found[1]!);
  }
  return null;
}

/** What follows "Couldn't read it: " for each reason, and whether pasting the posting's text can help. */
const UNREADABLE: Record<UnreadableReason, { words: string; paste: boolean }> = {
  sign_in: { words: "the page asks you to sign in first.", paste: true },
  blocked: { words: "the site doesn't let programs read its pages.", paste: true },
  robots: { words: "the site asks programs not to read its pages.", paste: true },
  closed: { words: "the posting has closed. Pasting its text won't reopen it.", paste: false },
  removed: { words: "the posting may have closed or been removed.", paste: true },
  not_found: { words: "there's no page at that link.", paste: true },
  no_posting: { words: "there's no job posting on that page.", paste: true },
  failed: { words: "the page couldn't be loaded.", paste: true },
};

/** Add a job's box: the label of its link box, and the button that starts the run, there and under the paste box. */
export const ADD_LABEL = "Paste the link to a job posting";
export const ADD_START = "Add it";

/** The words over the paste box, under a read that failed. */
export const PASTE_HINT = "If you can see the posting, copy its text and paste it here. JobSleuth sends it through the posting check before anything is saved.";
export const PASTE_LABEL = "Paste the posting text";
export const OPEN_JOB = "Open the job";

/** The line under Start with a posting link on Applications, which starts Add a job: Review fit and draft follows from its result. */
export const APPLY_VIA_ADD = "JobSleuth adds the job to your job matches and scores it first. Then you can review fit and draft it from there.";

/**
 * How an ended Add a job run came out, for the run panel: its heading and words, the job it opens and offers Review fit
 * and draft for (null for none) and whether it offers the paste box or Score jobs. Null when the run didn't finish, or its reply has no Result line, so the
 * panel shows Claude's summary alone. `jobs` are the snapshot's visible jobs now.
 * - added: the job the run's export added (Run.changes, which only the owner's own jobs can be); or, when that count
 *   isn't known, the job whose link is the one given. A scored match: added and scored. One the rules ruled out
 *   (`ruledOut`, which the export still lists; when the count names none, the one with the link given): on the job
 *   matches, marked with the rule, and opened from here. None, in a snapshot its export made and the screens show:
 *   the rules ruled it out of the job matches (an exporter that leaves such jobs out); with no such snapshot (the
 *   refresh failed, or JobSleuth reads another file), it shows once the snapshot refreshes.
 * - added, not scored: Score jobs.
 * - already on the list: the job whose link is the one given; else the one job whose link, company and title all
 *   appear in the reply. None, or more than one: the plain line.
 * - couldn't read it: the reason in plain words, and the paste box, but for a posting that has closed.
 */
export function addOutcome(
  run: Pick<Run, "status" | "focus" | "summary" | "changes" | "refresh">,
  jobs: readonly Job[],
): { heading: string; words: string; job: Job | null; paste: boolean; score: boolean } | null {
  const result = run.status === "finished" ? addResult(run.summary) : null;
  if (result === null) return null;
  const given = jobs.find((job) => {
    const link = postingLink(job.url);
    return "url" in link && link.url === run.focus;
  });
  const none = { job: null, paste: false, score: false };
  switch (result.kind) {
    case "added": {
      const { changes } = run;
      const added = changes?.kind === "scored" ? jobs.find(({ id, addedBy }) => addedBy === "candidate" && changes.jobs.includes(id)) : given;
      if (added && isMatch(added)) return { heading: "Added", words: `Added and scored: ${added.title} at ${added.company}.`, ...none, job: added };
      // A job a rule ruled out may carry a score or not. When it has none, the count can't name it: the one with the link given.
      const ruled = added ?? given;
      if (ruled?.ruledOut !== undefined) return { heading: "Added", words: "Added, but your rules ruled it out. It's on your job matches, marked with the rule.", ...none, job: ruled };
      // Absent from a snapshot the run's export made and the screens show: the rules left it out. Otherwise nothing has shown it yet.
      if (run.refresh?.status === "done") return { heading: "Added", words: "Added, but your rules ruled it out, so it isn't among your job matches.", ...none };
      return { heading: "Added", words: "Added. It shows on your job matches once the snapshot refreshes.", ...none };
    }
    case "notScored":
      return { heading: "Added, not scored", words: "Added, not scored yet.", ...none, score: true };
    case "already": {
      const summary = run.summary ?? "";
      const named = jobs.filter(({ url, company, title }) => [url, company, title].every((part) => !!part && summary.includes(part)));
      const found = given ?? (named.length === 1 ? named[0] : undefined);
      if (!found)
        return {
          heading: "Already on your list",
          words: "It's already on your list, but it isn't among your job matches (it may still wait to be scored, or your rules skipped it), so it can't be drafted from here.",
          ...none,
        };
      return { heading: "Already on your list", words: `It's already on your list: ${found.title} at ${found.company}. Nothing was added twice.`, ...none, job: found };
    }
    case "unreadable": {
      const { words, paste } = UNREADABLE[result.reason];
      return { heading: "Couldn't read it", words: `Couldn't read it: ${words}`, ...none, paste };
    }
    case "notAdded":
      return { heading: "Not added", words: `Not added: ${result.why}`, ...none };
  }
}

const CHIPS: Record<AddResult["kind"], { chip: string; tone: RowTone }> = {
  added: { chip: "Added", tone: "good" },
  notScored: { chip: "Added, not scored", tone: "warn" },
  already: { chip: "Already on your list", tone: "plain" },
  unreadable: { chip: "Couldn't read it", tone: "warn" },
  notAdded: { chip: "Not added", tone: "plain" },
};

/** An Activity row's chip for a finished Add a job run, by its Result line; null when it has none. */
export function addChip(run: Pick<PastRun, "summary">): { chip: string; tone: RowTone } | null {
  const result = addResult(run.summary);
  return result && CHIPS[result.kind];
}
