import type { DocumentKind } from "./documents";
import type { Id } from "./snapshot";

// A run: one AI Job Search command, started from JobSleuth. The shapes GET /api/run answers with.

/**
 * The one list of run types, with what each takes after its command: a focus the owner types, a posting address (Review
 * fit and draft: a match's, which the server looks up by its id), a
 * posting link the owner pasted, with the posting's text after a read of it failed (Add a job: `link`), a hidden job
 * (Remember, which has no command: JobSleuth starts it with its own words and data), or nothing; and
 * whether AI Job Search's exporter refreshes the snapshot once the run has finished; and what JobSleuth counts of what
 * the run changed, by comparing the snapshot before it with the one its export made (RunChanges' kind): the jobs it
 * scored, the jobs it found to score, or nothing. A My profile change run (`change`) takes a section and the owner's
 * request in their own words, and has no command either. The browser names one of these and nothing else; the command each
 * stands for is the server's.
 */
export const RUN_TYPES = {
  rank: { name: "Score jobs", takes: null, exports: true, tally: "scored" },
  scrape: { name: "Find jobs", takes: "focus", exports: true, tally: "found" },
  apply: { name: "Review fit and draft", takes: "posting", exports: true, tally: null },
  remember: { name: "Remember", takes: "hidden", exports: false, tally: null },
  change: { name: "Change my profile", takes: "request", exports: false, tally: null },
  add: { name: "Add a job", takes: "link", exports: true, tally: "scored" },
} as const;
export type RunType = keyof typeof RUN_TYPES;

export function isRunType(value: unknown): value is RunType {
  return typeof value === "string" && Object.hasOwn(RUN_TYPES, value);
}

/** The longest focus, in characters, once cleaned. */
export const MAX_FOCUS = 80;

/** The longest posting text the owner may paste into Add a job, in characters, once cleaned (cleanLine). */
export const MAX_PASTED = 20_000;

/** The focus that makes /job-scraper search every one of the owner's job types. */
export const ALL_JOB_TYPES = "broad";

/** How many of the owner's job types /job-scraper searches, the first in priority order, when given no focus. */
export const TOP_JOB_TYPES = 3;

/** How many jobs one Score jobs run scores: /rank's default limit. */
export const SCORES_PER_RUN = 10;

/**
 * One of the owner's job types, by name. `focus` is whether it can also be sent as a focus on its own: false for a
 * name longer than MAX_FOCUS (never cut) and for a repeat of one already offered. Every type counts toward what
 * /job-scraper searches, so each is listed and counted either way.
 */
export interface JobType {
  name: string;
  focus: boolean;
}

/** What GET /api/job-types answers: the owner's job types in priority order (none when unknown). */
export interface JobTypesAnswer {
  types: JobType[];
}

/** The longest answer to one question, in characters, once cleaned. */
export const MAX_ANSWER = 500;

/**
 * Text the owner sends (a focus or an answer), as it is sent: every run of spaces, line breaks, control, format (such
 * as direction-changing) or separator characters becomes one space, and the ends are trimmed, so it is always one line
 * of plain text.
 */
export function cleanLine(text: string): string {
  return text.replace(/[\s\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim();
}

/**
 * The statuses of a run that has yet to end. Waiting is a run stopped at Claude's question, with no program running,
 * until the owner answers or ends it; it outlasts JobSleuth closing.
 */
export const UNENDED = ["running", "stopping", "waiting"] as const;

/**
 * Interrupted is only ever a saved run's: one cut off without ending (a crash or a kill, never a close), found the next
 * time JobSleuth starts.
 */
export type RunStatus = (typeof UNENDED)[number] | "finished" | "stopped" | "failed" | "interrupted";

/**
 * What a run changed, by JobSleuth's own count, never Claude's report: the snapshot just before the run against the one
 * its export made. `scored`: the ids of the jobs it scored (a score that is new, or whose score or scoring date changed),
 * which the page ranks from the snapshot it shows; how many more jobs the snapshot counts as ruled out by the owner's rules; and whether
 * nothing was waiting to be scored when it started. `found`: how many more jobs wait to be scored than before.
 */
export type RunChanges = { kind: "scored"; jobs: Id[]; ruledOut: number; nothingWaiting: boolean } | { kind: "found"; count: number };

/**
 * The time a run has spent waiting for the owner: `ms`, the waits already over (null when not known: a run left waiting
 * by a JobSleuth from before this was kept), and `since`, when the question it waits at now was asked, or null. Saved
 * with the run, so a wait across JobSleuth closing counts.
 */
export interface Waited {
  ms: number | null;
  since: string | null;
}

export interface Run {
  id: string;
  type: RunType;
  /**
   * What follows the command: what the owner asked the run to look for, cleaned, or for Apply (a match's) and Add a job
   * the posting address (postingLink's; never Add a job's pasted text, which is never kept); for Remember, the hidden
   * job's id; for a My profile change run, its section (PROFILE_SECTIONS); null for none.
   */
  focus: string | null;
  /**
   * Once the owner chose Draft it in this Apply run, which lets it write that draft's files (runPolicy.ts): the draft's
   * files already in the folder then, which stay as they were (the tracker may only gain lines). Null until then, and
   * for every other run.
   */
  drafting: string[] | null;
  status: RunStatus;
  startedAt: string;
  /** Null until it ends. */
  endedAt: string | null;
  /** The latest step in plain English; null until Claude takes one. */
  step: string | null;
  /** What Claude is waiting for the owner to allow or deny, oldest first. */
  asks: Ask[];
  /** What Claude asked to do and was refused, in order. Saved with the run, so the history shows it too. */
  refused: Refusal[];
  /** What Claude asked the owner, while the run waits for the answer; null otherwise. */
  question: Question | null;
  /** Claude's closing summary. */
  summary: string | null;
  /** Why it failed; or, for an Apply run that ended without making the profile change the owner approved, DECISIONS' `unmade`. */
  problem: string | null;
  /** What became of refreshing the snapshot once Claude finished. Null until then, and for a run that didn't finish. */
  refresh: Refresh | null;
  /**
   * The CV and cover letter a finished Apply run drafted, once the owner chose Draft it: null until then, and for every
   * other run. A kind is null when no new PDF of it was found in its folder.
   */
  documents: RunDocuments | null;
  /**
   * What became of each change a Remember run suggested, in the order suggested: a suggestion's number is its place in
   * the list plus one, and one waiting for the owner is always the last. Saved with the run, so a run JobSleuth comes
   * back to keeps them, and the history shows them. Empty for every other run type.
   */
  suggestions: Suggestion[];
  /** A My profile change run's change set: what the owner asked, the edits held for approval and what became of them. Null for every other run. */
  change: ChangeSet | null;
  /** What the run changed (RunChanges): null until a counted run's export has been read, and when either snapshot couldn't be. */
  changes: RunChanges | null;
  waited: Waited;
}

/**
 * What became of one suggestion: on the card (`waiting`); Save this chosen, and the Edit not made yet (`approved`);
 * the approved Edit allowed (`saved`); Not now chosen (`declined`); approved, but the approval ended unused
 * (`unmade`); or the run ended while it waited (`unanswered`).
 */
export const SUGGESTION_OUTCOMES = ["waiting", "approved", "saved", "declined", "unmade", "unanswered"] as const;
export type SuggestionOutcome = (typeof SUGGESTION_OUTCOMES)[number];

/** One change a Remember run suggested, as the owner saw it, and what became of it. */
export interface Suggestion {
  change: ProfileChange;
  outcome: SuggestionOutcome;
}

/**
 * Of each kind, the path inside the job-search folder of the newest PDF that appeared in its folder after Draft it
 * and passed the document guard (src/server/documents.ts), or null for none. Never a path Claude named.
 */
export type RunDocuments = Record<DocumentKind, string | null>;

/** Whether the run drafted an application: both its CV and its cover letter were found. */
export const isDrafted = (run: Pick<Run, "documents">) => run.documents !== null && Object.values(run.documents).every((path) => path !== null);

/**
 * Refreshing the snapshot after a run: under way; done, with how many jobs wait to be scored (waitingToScore, from the
 * exported snapshot) and how many of its visible jobs (withHidden) still need the hidden-text check on their
 * posting (uncheckedPostings); done, but JobSleuth reads another file (SNAPSHOT_PATH); or failed, saying what to do.
 */
export type Refresh =
  | { status: "refreshing" }
  | { status: "done"; waiting: number; unchecked: number }
  | { status: "elsewhere"; message: string }
  | { status: "failed"; message: string };

/** What a request is for: running a command, changing a file, opening an address, or something else. */
export type AskKind = "command" | "file" | "address" | "other";

/** A request waiting for the owner. `what` is the exact command, file, address or tool call, never shortened. */
export interface Ask {
  id: string;
  kind: AskKind;
  what: string;
}

/**
 * One of the questions Claude asks at once (AskUserQuestion): its text, a short label (`header`), the choices it
 * offers, and whether several may be chosen. Every string is Claude's, shown as text.
 */
export interface QuestionItem {
  question: string;
  header: string | null;
  options: { label: string; description: string | null }[];
  multiSelect: boolean;
}

/**
 * What a waiting run asks the owner. The id names this question, so an answer meant for another one is refused. A
 * `decision` is one of JobSleuth's own (DECISIONS): its one item offers only JobSleuth's two choices, and JobSleuth
 * acts on the answer itself.
 */
export interface Question {
  id: string;
  items: QuestionItem[];
  decision?: DecisionKind;
  /** The change a profile or rule decision is about: present exactly when `decision` is decisionFor(proposal). */
  proposal?: ProfileChange;
}

/**
 * The places in AI Job Search's files a run may read and change: the Companies to skip list, the Roles and pay to avoid
 * list, the Location Filter and the career areas (Query Categories) in search-queries.md, the location rules, the
 * deal-breakers and the Flexibility line in 04-job-evaluation.md, the location lines of CLAUDE.md's Candidate Profile
 * section, the three professional profile files, each whole, and the lines holding a pay figure in CLAUDE.md's Candidate
 * Profile, 01-candidate-profile.md, 04-job-evaluation.md and search-queries.md. Where each is, is runPolicy.ts's
 * RULE_PLACES; which run may reach which, its REMEMBER_PLACES and PROFILE_SECTION_PLACES.
 */
export const RULE_PLACE_KEYS = [
  "skip",
  "rolesAndPay",
  "locationFilter",
  "locationRules",
  "dealBreakers",
  "flexibility",
  "candidateLocation",
  "careerAreas",
  "candidateProfile",
  "behavioralProfile",
  "writingStyle",
  "payCandidate",
  "payProfile",
  "payEvaluation",
  "paySearch",
] as const;
export type RulePlace = (typeof RULE_PLACE_KEYS)[number];
export const isRulePlace = (value: unknown): value is RulePlace => typeof value === "string" && (RULE_PLACE_KEYS as readonly string[]).includes(value);

/**
 * A change Claude proposes, as its Edit would make it: to one of the profile files in an Apply run, or to one of the
 * rule places in a Remember run (`place`). `file` is JobSleuth's own name for the file (one of runPolicy.ts's
 * PROFILE_FILES, or RULE_PLACES[place].file), never Claude's path; `old` and `new` are Claude's old_string and
 * new_string exactly as given, so what the owner approves is matched exactly. The page shows them through `visible`.
 */
export interface ProfileChange {
  file: string;
  place?: RulePlace;
  old: string;
  new: string;
}

/**
 * The My profile sections the owner can ask Claude to change, each with its own places (PROFILE_SECTION_PLACES): by
 * their CardKey, so the page and the run panel name them by the card's title. Pay's request is JobSleuth's own, from the
 * figures a pay save left behind in the rules (payRules.ts); the others' is the owner's.
 */
export const PROFILE_SECTIONS = ["location", "careerAreas", "profile", "pay"] as const;
export type ProfileSection = (typeof PROFILE_SECTIONS)[number];
export const isProfileSection = (value: unknown): value is ProfileSection => typeof value === "string" && (PROFILE_SECTIONS as readonly string[]).includes(value);

/** The longest request the owner may make of a change run, in characters, once cleaned (cleanLine). */
export const MAX_REQUEST = 1_000;

/**
 * What became of a change run's change set: Claude still working (`suggesting`); edits held and shown for approval
 * (`waiting`); Claude finished holding none (`none`); Approve, and every edit saved (`saved`); Decline (`declined`);
 * Change my request (`reworded`); Approve, but a file changed since the edits were held, so nothing was saved
 * (`stale`); Approve, but a file couldn't be saved, so none was (`notSaved`); or the run ended another way, or JobSleuth
 * closed before an answer (`unanswered`). Only `waiting` can be answered, once.
 */
export const CHANGE_OUTCOMES = ["suggesting", "waiting", "none", "saved", "declined", "reworded", "stale", "notSaved", "unanswered"] as const;
export type ChangeOutcome = (typeof CHANGE_OUTCOMES)[number];

/** The owner's answer to a waiting change set. */
export const CHANGE_CHOICES = ["approve", "reword", "decline"] as const;
export type ChangeChoice = (typeof CHANGE_CHOICES)[number];

/**
 * One Edit Claude made in a change run, held and never made: its place, JobSleuth's name for its file, Claude's
 * old_string and new_string exactly as given, the version (readFolderRaw's) of the file it was judged against, and
 * the whole lines it touches, from that file's text, as they are and as they would become (what the owner is shown).
 */
export interface HeldEdit {
  place: RulePlace;
  file: string;
  old: string;
  new: string;
  version: string;
  lines: { old: string; new: string };
}

/**
 * A change run's change set: the section, the owner's request as sent (cleaned), the section's places JobSleuth didn't
 * find when the run started (missing, there twice, or with no lines of the place), so none of them changes, the edits
 * held in the order Claude made them, what became of them, and, for `stale` and `notSaved`, why, in words fit to show.
 */
export interface ChangeSet {
  section: ProfileSection;
  request: string;
  missing: { place: RulePlace; file: string }[];
  edits: HeldEdit[];
  outcome: ChangeOutcome;
  problem: string | null;
}

/** Which of JobSleuth's decisions a proposed change waits at: a rule decision for a change to a rule place, else a profile one. */
export const decisionFor = (change: ProfileChange): "profile" | "rule" => (change.place === undefined ? "profile" : "rule");

/**
 * The decisions that are JobSleuth's, not Claude's, each offering `go` and `decline`. Three are in an Apply run. Going
 * on after AI Job Search's posting check warns, and drafting once the fit check is shown: Claude asks each with
 * AskUserQuestion under its `header`, JobSleuth ends the run itself on `decline` with `ended` as its summary, and only
 * `go` on the fit check lets the run write. And a change to the profile, which comes from Claude's own Edit of a
 * profile file, held by JobSleuth's policy (no header): `go` lets that one change be made, and `decline` (no `ended`)
 * carries the run on without it; `unmade` is what the run's ending says when the owner chose `go` and the run never
 * made the change. The fourth is each change a Remember run suggests to the search rules, held the same way: `go` (Save
 * this) lets that one change be made, and `decline` (Not now) carries the run on without it, to its next suggestion or
 * its end. What became of each is the run's `suggestions`, not its ending's words.
 */
export const DECISIONS: Record<"posting" | "draft" | "profile" | "rule", { header: string | null; go: string; decline: string; ended: string | null; unmade: string | null }> = {
  posting: { header: "Posting check", go: "Go on", decline: "Stop here", ended: "You chose not to go on after the posting check. Nothing was drafted.", unmade: null },
  draft: { header: "Fit check", go: "Draft it", decline: "Not this one", ended: "You chose Not this one. Nothing was drafted.", unmade: null },
  profile: { header: null, go: "Approve", decline: "Decline", ended: null, unmade: "The addition you approved wasn't made to your profile." },
  rule: { header: null, go: "Save this", decline: "Not now", ended: null, unmade: null },
};
export type DecisionKind = keyof typeof DECISIONS;

/** Control and direction-changing characters, shown as escapes so Claude's text can't hide or reorder what it says. */
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
/** Claude's text with each hidden character written as its code (`\u{202e}`); line breaks and tabs stay. */
export const visible = (value: string) => value.replace(HIDDEN, (c) => `\\u{${c.codePointAt(0)!.toString(16).padStart(4, "0")}}`);

/**
 * Why something was refused: never allowed (the PRD's "never" row), a shell program not on JobSleuth's list
 * (`unlisted`), not allowed yet (Phase 1), the owner denied it, a card still waiting when the owner pressed Stop
 * (`stopped`), or a refusal JobSleuth only heard about from Claude Code.
 */
export const REFUSAL_REASONS = ["never", "unlisted", "phase", "denied", "stopped", "other"] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

export interface Refusal {
  what: string;
  reason: RefusalReason;
}

/** A run as it is saved, once it has ended: GET /api/run/history answers with these, newest first. */
export interface PastRun extends Pick<Run, "id" | "type" | "focus" | "startedAt" | "summary" | "problem" | "documents" | "refused" | "change"> {
  /** As the run's, or null when they aren't known: a run saved before they were recorded, or one saved unreadably. */
  suggestions: Suggestion[] | null;
  status: Exclude<RunStatus, (typeof UNENDED)[number]>;
  /** Null only for an interrupted run, whose end is unknown. */
  endedAt: string | null;
  /** As the run's: null when not known, as for every run saved before they were counted. */
  changes: RunChanges | null;
  /** How long, in ms, the run waited for the owner; null when not known, as for a run saved before it was kept. */
  waited: number | null;
  /** Whether the run is known to have waited for the owner: what `waited` says, or for an older run, what it saved. */
  asked: boolean;
}

/** How many runs one read of the history gives, at most: Activity's first page, and each Show older activity. */
export const HISTORY_LENGTH = 20;

/**
 * A read of the history: the runs of one type, or of any, all of them or only those that need attention
 * (src/shared/attention.ts), after the run `before` names in the history's order, or from the newest.
 */
export interface HistoryQuery {
  type: RunType | "any";
  show: "all" | "attention";
  before: string | null;
}

/**
 * What GET /api/run/history answers: up to HISTORY_LENGTH runs, newest first; whether there are more after them; how
 * many saved runs of the query's type there are in all and how many of those need attention, over every saved run, not
 * only these; and when the latest finished run of each type started (lastFinishedOf), so the page judges attention as
 * the server did.
 */
export interface HistoryAnswer {
  runs: PastRun[];
  more: boolean;
  counts: { all: number; attention: number };
  lastFinished: Partial<Record<RunType, string>>;
}

export interface RunAnswer {
  /** Why no run can start at all, or null when one can. */
  unavailable: string | null;
  /** The run going on now, or the last one to end since the server started. */
  run: Run | null;
}

/** Whether the run has yet to end. */
export function isGoing(run: Pick<Run, "status">): boolean {
  return (UNENDED as readonly string[]).includes(run.status);
}
