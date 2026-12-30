import { DOCUMENT_KINDS, type DocumentKind } from "../shared/documents";
import {
  ALL_JOB_TYPES,
  type Ask,
  type AskKind,
  type ChangeOutcome,
  type ChangeSet,
  cleanLine,
  DECISIONS,
  type DecisionKind,
  isDrafted,
  isGoing,
  isProfileSection,
  type JobType,
  type PastRun,
  type ProfileChange,
  type Question,
  type QuestionItem,
  type Refusal,
  type RefusalReason,
  type Refresh,
  type Run,
  type RunAnswer,
  type RunDocuments,
  type RunType,
  type RulePlace,
  RUN_TYPES,
  SCORES_PER_RUN,
  type Suggestion,
  type SuggestionOutcome,
  TOP_JOB_TYPES,
} from "../shared/run";
import { uncheckedScored, waitsForOwner } from "../shared/attention";
import type { HiddenJob } from "../shared/hidden";
import { postingLink, safeLink } from "../shared/safeLink";
import { type Application, type Job, type Snapshot, uncheckedJobs, waitingToScore } from "../shared/snapshot";
import { addChip } from "./addJobText";
import { draftToReview } from "./applicationText";
import { hiddenName } from "./hiddenText";
import { uncheckedHeading } from "./uncheckedText";
import { card, changePlaceName, declineChoice } from "./profileText";


// The words about a run.

const STATUS_TEXT: Record<Run["status"], string> = {
  running: "Running",
  stopping: "Stopping…",
  waiting: "Waiting for your answer",
  finished: "Finished",
  stopped: "Stopped",
  failed: "Failed",
  interrupted: "Interrupted",
};

export const runName = (run: Pick<Run, "type">) => RUN_TYPES[run.type].name;
/**
 * What follows a run's name in its heading. For Review fit and draft and Add a job, "· <title> at <company>" from the
 * snapshot job whose posting is the run's, else from the application whose source is, else "· <site>" (the posting's host without
 * "www."), so a pasted link shows its site until the export brings the job in. For Remember, "· <company> — <title>" of
 * the job it is about, hidden or put back, by its id (none once the snapshot no longer has it). For Find jobs' focus
 * ALL_JOB_TYPES, "· " and ALL_TYPES_TITLE unquoted, as the other runs' titles read, however the run was started; for any other focus, the focus in quotes; null
 * for none. Links are compared as postingLink writes them, as the server did when it made the focus. Every part is
 * shown as text.
 */
export function runAbout(run: Pick<Run, "type" | "focus">, snapshot: Snapshot | null, hidden: readonly HiddenJob[] = []): string | null {
  const { focus } = run;
  if (focus === null) return null;
  if (run.type === "change") return isProfileSection(focus) ? `· ${card(focus).title}` : null;
  if (run.type === "remember") {
    const job = snapshot?.jobs.find(({ id }) => id === focus) ?? hidden.find(({ job }) => job.id === focus)?.job;
    return job ? `· ${hiddenName(job)}` : null;
  }
  if (run.type !== "apply" && run.type !== "add") return focus === ALL_JOB_TYPES ? `· ${ALL_TYPES_TITLE}` : `“${focus}”`;
  const isRun = (url: string | null) => {
    const link = postingLink(url);
    return "url" in link && link.url === focus;
  };
  const job = snapshot?.jobs.find((j) => isRun(j.url));
  if (job) return `· ${job.title} at ${job.company}`;
  const application = snapshot?.applications.find((a) => isRun(a.source));
  if (application) return `· ${application.role} at ${application.company}`;
  return `· ${URL.canParse(focus) ? new URL(focus).hostname.replace(/^www\./, "") : focus}`;
}

export const statusText = (run: Pick<Run, "status">) => STATUS_TEXT[run.status];

/** How long the run has taken: up to now while it goes, in all once it has ended. "42s", "3m 05s", "1h 02m". */
export function elapsedText(run: Pick<Run, "startedAt" | "endedAt">, now: Date): string {
  const end = run.endedAt === null ? now.getTime() : Date.parse(run.endedAt);
  const seconds = Math.max(0, Math.floor((end - Date.parse(run.startedAt)) / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${two(seconds % 60)}s`;
  return `${Math.floor(seconds / 3600)}h ${two(Math.floor(seconds / 60) % 60)}m`;
}

/** The latest step: Claude's, or the snapshot refreshing once Claude has finished. */
export const stepText = (run: Run) => (run.refresh?.status === "refreshing" ? "Refreshing the snapshot…" : (run.step ?? "Starting Claude Code…"));

/**
 * What became of refreshing the snapshot, once it is over: the new results are on screen, with how many jobs wait to
 * be scored (waitingToScore, from the exported snapshot); or why not, and what to do. Null before then.
 */
export function refreshText(refresh: Refresh | null): string | null {
  if (!refresh || refresh.status === "refreshing") return null;
  if (refresh.status !== "done") return refresh.message;
  const { waiting } = refresh;
  const count = waiting === 0 ? "No jobs are" : waiting === 1 ? "1 job is" : `${waiting} jobs are`;
  return `The screens show the new results. ${count} waiting to be scored.`;
}

/**
 * The Score jobs button's words, by how many jobs wait to be scored (waitingToScore; null without a usable snapshot):
 * its text, which says what one click does; its accessible name, or undefined when its text is its name; and the plain
 * text beside it, or null for none. More waiting than one run scores: "Score next 10", with "18 waiting" beside it and
 * both in its name. 1 to 10: "Score 4 jobs" ("Score 1 job"), nothing beside it. None: the run's name alone, since the run
 * still retires jobs whose deadline has passed.
 */
export function scoreButton(waiting: number | null): { text: string; label: string | undefined; beside: string | null } {
  if (!waiting) return { text: RUN_TYPES.rank.name, label: undefined, beside: null };
  if (waiting <= SCORES_PER_RUN) return { text: waiting === 1 ? "Score 1 job" : `Score ${waiting} jobs`, label: undefined, beside: null };
  const text = `Score next ${SCORES_PER_RUN}`;
  const beside = `${waiting} waiting`;
  return { text, label: `${text}, ${beside}`, beside };
}

/**
 * How many job postings a run says still need the hidden-text check: a finished Score jobs run's, from the
 * snapshot it exported (the scores are /rank's); 0 for every other run. The one place that decides, for the panel and the
 * announcement.
 */
export function uncheckedNews(run: Pick<Run, "type" | "status" | "refresh">): number {
  return run.type === "rank" && !isGoing(run) && run.refresh?.status === "done" ? run.refresh.unchecked : 0;
}

const ASK_TEXT: Record<AskKind, string> = {
  command: "run a command",
  file: "change a file",
  address: "open an address",
  other: "use a tool",
};

/** A card's heading: "Claude wants to run a command". */
export const askHeading = (ask: Ask) => `Claude wants to ${ASK_TEXT[ask.kind]}`;

/** What the Allow and Deny buttons of a card are called, so each says what it answers. */
export const answerLabel = (ask: Ask, allow: boolean) => `${allow ? "Allow" : "Deny"}: ${ASK_TEXT[ask.kind]}`;

const REASON_TEXT: Record<RefusalReason, string> = {
  never: "Never allowed",
  unlisted: "Not on JobSleuth's list",
  phase: "Not allowed yet",
  denied: "You denied this",
  stopped: "Stopped before an answer",
  other: "Refused",
};

/** Why something was refused, on its pill inside the opened list of steps JobSleuth doesn't allow. */
export const reasonText = (reason: RefusalReason) => REASON_TEXT[reason];

/** The steps the quiet block after a run lists: every refusal but one the owner denied on a card, since they know of it. */
export const disallowedSteps = (refused: Refusal[]) => refused.filter(({ reason }) => reason !== "denied");

/** The quiet block's heading: "Claude tried 10 steps that JobSleuth doesn't allow". */
export const disallowedHeading = (count: number) => `Claude tried ${count} ${count === 1 ? "step" : "steps"} that JobSleuth doesn't allow`;

/** What the quiet block says under its heading: that the owner has nothing to do only once Claude finished. */
export function disallowedText(count: number, status: Run["status"]): string {
  const limits = "JobSleuth limits what Claude can do on your computer.";
  return status === "finished" ? `${limits} Claude finished without ${count === 1 ? "this step" : "these steps"}, and you don't need to do anything.` : limits;
}

/** What opens the quiet block's list of steps. */
export const SHOW_STEPS = "Show the steps";

/** What heads the card of Claude's question. */
export const questionHeading = "Claude asks";

/** The label of the box under each of Claude's questions, for an answer of the owner's own. */
export const ownAnswerLabel = "Or type your own answer";

/** What heads the card of one of JobSleuth's decisions in a Review fit and draft run; a rule change's heading is its place's (RULE_WORDS). */
export const DECISION_HEADINGS: Record<Exclude<DecisionKind, "rule">, string> = {
  posting: "The posting check found a problem. Go on with this posting?",
  draft: "The fit check. Draft this application?",
  profile: "Claude wants to add to your profile. Approve this change?",
};

/**
 * What a Remember run's suggestion says, by the place it would change: the question that heads its card, what the
 * lines it adds will do, and the place's name in a sentence.
 */
export const RULE_WORDS: Record<RulePlace, { ask: string; will: string; name: string }> = {
  skip: { ask: "Skip this company from now on?", will: `${RUN_TYPES.scrape.name} and ${RUN_TYPES.rank.name} will leave out:`, name: "Companies to skip" },
  rolesAndPay: { ask: "Leave out jobs like this from now on?", will: `${RUN_TYPES.scrape.name} and ${RUN_TYPES.rank.name} will leave out:`, name: "Roles and pay to avoid" },
  locationFilter: { ask: "Change where Find jobs looks?", will: `${RUN_TYPES.scrape.name} will follow:`, name: "the Location Filter" },
  locationRules: { ask: "Change your location rules?", will: `${RUN_TYPES.rank.name} will follow:`, name: "your location rules" },
  dealBreakers: { ask: "Add a deal-breaker?", will: `${RUN_TYPES.rank.name} will rule out:`, name: "your deal-breakers" },
  // Never a Remember run's places: only a My profile change run reaches these and the ones after them.
  flexibility: { ask: "Change your Flexibility line?", will: `${RUN_TYPES.rank.name} will follow:`, name: "the Flexibility line of your scoring rules" },
  candidateLocation: { ask: "Change the location lines of your main profile?", will: `${RUN_TYPES.rank.name} will follow:`, name: "the location lines of CLAUDE.md" },
  careerAreas: { ask: "Change your career areas?", will: `${RUN_TYPES.scrape.name} will search:`, name: "your career areas" },
  candidateProfile: { ask: "Change your profile?", will: `${RUN_TYPES.rank.name} and applications will use:`, name: "01-candidate-profile.md" },
  behavioralProfile: { ask: "Change your profile?", will: `${RUN_TYPES.rank.name} and applications will use:`, name: "02-behavioral-profile.md" },
  writingStyle: { ask: "Change your writing style?", will: "Applications will use:", name: "03-writing-style.md" },
  payCandidate: { ask: "Change the pay in your main profile?", will: `${RUN_TYPES.rank.name} will use:`, name: "the pay lines of CLAUDE.md" },
  payProfile: { ask: "Change the pay in your profile?", will: `${RUN_TYPES.rank.name} will use:`, name: "the pay lines of 01-candidate-profile.md" },
  payEvaluation: { ask: "Change the pay in your scoring rules?", will: `${RUN_TYPES.rank.name} will use:`, name: "the pay lines of your scoring rules" },
  paySearch: { ask: "Change the pay in your search rules?", will: `${RUN_TYPES.scrape.name} and ${RUN_TYPES.rank.name} will use:`, name: "the pay lines of your search rules" },
};

/** The rest of a suggestion card's words: what it takes out, the disclosure of the exact text, and a change of no lines. */
export const RULE_TEXT = { takesOut: "It takes out:", exact: "Show the exact text", noLines: "The exact text below would change." };

/** What names a Remember run's suggestion, by its number (its place in the run's suggestions, plus one). */
export const suggestionLabel = (n: number) => `Suggestion ${n}`;

/** The heading of a decision's card: a rule change always has its place (decisionFor). */
export const decisionHeading = (decision: DecisionKind, question: Question) =>
  decision === "rule" ? RULE_WORDS[question.proposal!.place!].ask : DECISION_HEADINGS[decision];

/** A list line as a suggestion shows it: trimmed, without its `-`, `*`, `+` or `1.` marker. */
const listLine = (line: string) => line.trim().replace(/^(?:[-*+]|\d+[.)])\s+/, "");

/**
 * The lines a change adds, and the lines it takes out (so a rule it replaces shows), each as listLine shows it: lines
 * compared trimmed, empty ones left out, in the order of the text.
 */
export function ruleLines(change: Pick<ProfileChange, "old" | "new">): { adds: string[]; takesOut: string[] } {
  const linesOf = (text: string) => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const [old, next] = [linesOf(change.old), linesOf(change.new)];
  return { adds: next.filter((line) => !old.includes(line)).map(listLine), takesOut: old.filter((line) => !next.includes(line)).map(listLine) };
}

/** What labels the two passages of a proposed profile change: the text it replaces, and that text with the addition. */
export const PROPOSAL_TEXT = { file: "File", old: "It now reads", new: "After the change" };

/** What a screen reader is told when one of JobSleuth's decisions waits; a rule change's says which suggestion it is. */
const DECISION_NEWS: Record<DecisionKind, (run: Run) => string> = {
  posting: () => "the posting check found a problem.",
  draft: () => "the fit check is ready.",
  profile: () => "Claude wants to add to your profile.",
  rule: (run) => `Claude suggests a change to your search rules: ${suggestionLabel(run.suggestions.length).toLowerCase()}.`,
};

/** What a Remember run's list of what became of its suggestions is headed with, once it has ended. */
export const REMEMBERED_HEADING = "What was remembered";

/** What became of a suggestion, in words, once the run has ended. */
const OUTCOME_TEXT: Record<SuggestionOutcome, string> = {
  saved: "Saved.",
  declined: "Not saved: you chose Not now.",
  unmade: "Not saved: you chose Save this, but the change wasn't made. Your rules are as they were for it.",
  unanswered: "Not saved: the run ended before you chose.",
  // Only in a run cut off between Save this and the end, before JobSleuth heard whether the change was made.
  approved: "You chose Save this, but the run was cut off before JobSleuth could tell whether the change was made.",
  waiting: "Not saved: the run ended before you chose.",
};

/**
 * What an ended Remember run says of its suggestions: a lead line counting those saved, then one line per suggestion,
 * by its number, with what became of it and what it was: for one saved with lines to add, what Find jobs or Score new
 * jobs will now do (its place's `will`); otherwise the place it was in (its `name`). Then the lines it adds, Claude's
 * text, which the page shows through `visible`. With the counts the lead line is made of: how many were saved, of how many.
 */
export function rememberedText(suggestions: Suggestion[]): {
  lead: string;
  saved: number;
  total: number;
  lines: { label: string; outcome: string; about: string; adds: string[] }[];
} {
  const saved = suggestions.filter(({ outcome }) => outcome === "saved").length;
  const lead =
    suggestions.length === 0
      ? "Nothing was saved. Claude suggested no change."
      : `Saved ${saved} of ${suggestions.length} ${suggestions.length === 1 ? "suggestion" : "suggestions"}.`;
  const lines = suggestions.map(({ change, outcome }, i) => {
    const { will, name } = RULE_WORDS[change.place!];
    const { adds } = ruleLines(change);
    const about = outcome === "saved" && adds.length > 0 ? will : `In ${name}${adds.length > 0 ? ":" : "."}`;
    return { label: suggestionLabel(i + 1), outcome: OUTCOME_TEXT[outcome], about, adds };
  });
  return { lead, saved, total: suggestions.length, lines };
}

/** What a My profile change run's record of what became of its change is headed with, once it has ended. */
export const CHANGED_HEADING = "What was changed";

/** What became of a change run's change set, in words, from JobSleuth's own record of it, never Claude's report. */
const CHANGE_OUTCOME_TEXT: Record<ChangeOutcome, (change: ChangeSet) => string> = {
  saved: ({ edits }) => `Saved in ${edits.length === 1 ? "1 place" : `${edits.length} places`}.`,
  declined: ({ section }) => `Not saved: you chose ${declineChoice(section)}.`,
  reworded: () => "Not saved: you chose Change my request.",
  stale: ({ problem }) => problem ?? "Not saved.",
  notSaved: ({ problem }) => problem ?? "Not saved.",
  none: () => "Nothing was saved. Claude suggested no change.",
  waiting: () => "Not saved yet: waiting for your answer on My profile.",
  unanswered: () => "Not saved: the run ended before you answered.",
  suggesting: () => "Not saved: the run ended before you answered.",
};

/**
 * What an ended My profile change run says of its change: a lead line from its outcome (CHANGE_OUTCOME_TEXT), the
 * request it was for, and each place Claude's change would reach (changePlaceName), the places it was saved in once saved.
 */
export function changedText(change: ChangeSet): { lead: string; request: string; places: string[] } {
  return { lead: CHANGE_OUTCOME_TEXT[change.outcome](change), request: change.request, places: change.edits.map(({ place }) => changePlaceName(place)) };
}

/** What sends the answers: one for each of Claude's questions. */
export const sendAnswerText = (items: QuestionItem[]) => (items.length === 1 ? "Send answer" : "Send answers");

/**
 * The choices picked for one question once this one is pressed: it alone, for a question taking one; added or taken
 * away, for one taking several.
 */
export function pick(item: QuestionItem, picked: string[], label: string): string[] {
  if (!item.multiSelect) return [label];
  return picked.includes(label) ? picked.filter((chosen) => chosen !== label) : [...picked, label];
}

/** The answer to one question: what the owner typed, when anything, otherwise the choices picked, in order. */
export const answerText = (picked: string[], typed: string) => typed.trim() || picked.join(", ");

/**
 * What a screen reader is told as a run goes on: a request waiting for an answer, ahead of the step; Claude's question
 * while the run waits for it; then how it ended, how many of a Remember run's suggestions were saved, what a finished Review fit and draft run drafted, what became of the snapshot and, after
 * Score jobs, how many postings still need the hidden-text check. Never the time, which would be read out every second.
 */
export function announcement(run: Run | null): string {
  if (!run) return "";
  if (run.status === "waiting" && run.question?.decision) {
    const { go, decline } = DECISIONS[run.question.decision];
    return `${runName(run)}: ${DECISION_NEWS[run.question.decision](run)} Choose ${go} or ${decline}.`;
  }
  if (run.status === "waiting" && run.question) {
    const [first, ...more] = run.question.items;
    const others = more.length === 0 ? "" : more.length === 1 ? " and 1 more question" : ` and ${more.length} more questions`;
    return `${runName(run)}: ${questionHeading} “${first!.question}”${others}. It is waiting for your answer.`;
  }
  if (run.status === "running") {
    const [first] = run.asks;
    const waiting = first ? `${askHeading(first)} and is waiting for your answer. ` : "";
    return `${runName(run)}: ${waiting}${stepText(run)}`;
  }
  const unchecked = uncheckedNews(run);
  const remembered = run.type === "remember" ? rememberedText(run.suggestions).lead : run.change && changedText(run.change).lead;
  return [`${runName(run)}: ${statusText(run)}.`, run.problem, remembered, run.documents && draftedNews(run.documents), refreshText(run.refresh), unchecked > 0 && `${uncheckedHeading(unchecked)}.`]
    .filter(Boolean)
    .join(" ");
}

/**
 * What heads a finished Review fit and draft run's drafts (DraftResult): JobSleuth never sends one, so the owner never takes a draft
 * for a sent application.
 */
export const NOT_SUBMITTED_SHORT = "Not submitted";
export const NOT_SUBMITTED = {
  title: `${NOT_SUBMITTED_SHORT}.`,
  text: "JobSleuth never sends an application: review the CV and cover letter, then submit it yourself from the posting.",
};

/** What a finished Review fit and draft run says for a kind of document it found no new PDF of. */
export const missingDocumentText = (kind: DocumentKind) => `No ${DOCUMENT_KINDS[kind].label} PDF from this run was found in ${DOCUMENT_KINDS[kind].folder}/.`;

/** What a screen reader is told of a finished Review fit and draft run's drafts: that nothing was submitted, and what opens. */
function draftedNews(documents: RunDocuments): string {
  const ready = (Object.keys(DOCUMENT_KINDS) as DocumentKind[]).filter((kind) => documents[kind] !== null).map((kind) => DOCUMENT_KINDS[kind].label);
  const opens = ready.length === 0 ? "No PDF from this run was found." : `${ready.join(" and ")} ready to open.`;
  return `${NOT_SUBMITTED.title} ${opens}`;
}

/** The label of Find jobs' focus box. */
export const FOCUS_LABEL = "What kind of job should we look for?";

/**
 * What the focus box is for when JobSleuth knows none of the owner's job types, in two short paragraphs: Find jobs
 * searches online, unlike a screen's search box, and what /job-scraper does with its argument. Never `health`, which
 * finds no jobs.
 */
export const focusHint: readonly [string, string] = [
  "Find jobs searches online for new postings. Type a job title or field, such as “market research”, to look for those first.",
  `Leave it blank to search the top ${TOP_JOB_TYPES} job types in your profile. Type “${ALL_JOB_TYPES}” to search all of them.`,
];

/** The hint when the box offers the owner's job types: the choices say the rest. */
export const focusHintWithTypes: readonly [string] = ["Find jobs searches online for new postings."];

/** The focus box's choices' words. */
export const FOCUS_TOP = `My top ${TOP_JOB_TYPES} job types`;
export const FOCUS_ALL = "All my job types";
/** A Find jobs run's title when it searched all of the owner's job types (runAbout's). */
export const ALL_TYPES_TITLE = "all job types";
export const FOCUS_OWN = "Something else";
/** The accessible name of Something else's text box. */
export const FOCUS_OWN_INPUT = "Job title or field";
export const FOCUS_OWN_EMPTY = "Type a job title or field, or choose one of your job types.";

/**
 * One choice in the focus box. `names` are the job types it searches, listed under it (All's and the top choice's);
 * `focus` is what Find jobs gets, or null for what the owner typed.
 */
export interface FocusChoice {
  key: string;
  label: string;
  names: string[] | null;
  focus: string | null;
}

/**
 * The focus box's choices for the owner's job types, first the default (checked when the box opens). With more than
 * TOP_JOB_TYPES types: All, every type named under it, then what /job-scraper searches with no focus, the first
 * TOP_JOB_TYPES named under it. With that many or fewer, no focus already searches them all, so it is the one All,
 * named "All my job types". Then each type that can be sent as a focus, then Something else. Every type is named,
 * sendable or not. None when there are no types, and the box is a text box alone. The one place that decides what
 * each choice sends.
 */
export function focusChoices(types: readonly JobType[]): FocusChoice[] {
  if (types.length === 0) return [];
  const more = types.length > TOP_JOB_TYPES;
  const names = types.map((type) => type.name);
  const top = { key: "top", label: more ? FOCUS_TOP : FOCUS_ALL, names: names.slice(0, TOP_JOB_TYPES), focus: "" };
  return [
    ...(more ? [{ key: "all", label: FOCUS_ALL, names, focus: ALL_JOB_TYPES }, top] : [top]),
    ...types.filter((type) => type.focus).map(({ name }) => ({ key: `type:${name}`, label: name, names: null, focus: name })),
    { key: "own", label: FOCUS_OWN, names: null, focus: null },
  ];
}

/** The choice in effect: the one keyed, or the default when it is no longer offered (a type gone since). */
export function chosenKey(choices: readonly FocusChoice[], key: string): string | undefined {
  return (choices.find((choice) => choice.key === key) ?? choices[0])?.key;
}

/** What Start sends for the choice keyed: its focus, what was typed, or why it can't start (Something else left blank). */
export function chosenFocus(choices: readonly FocusChoice[], key: string, typed: string): { focus: string } | { problem: string } {
  const choice = choices.find((c) => c.key === chosenKey(choices, key));
  if (choice?.focus != null) return { focus: choice.focus };
  if (choice && cleanLine(typed) === "") return { problem: FOCUS_OWN_EMPTY };
  return { focus: typed };
}

/** The button in the focus box that starts Find jobs. */
export const FOCUS_START = "Start";

/** Why a run button is off, or null when it is on. The one place that decides. */
export function runButtonReason(answer: RunAnswer | null): string | null {
  if (!answer) return "Checking…";
  // JobSleuth having closed comes first: a run waiting at a question still shows, but nothing can be done until it's back.
  if (answer.unavailable !== null) return answer.unavailable;
  if (answer.run?.status === "waiting") return `${runName(answer.run)} is waiting for your answer.`;
  if (answer.run && isGoing(answer.run)) return `${runName(answer.run)} is running.`;
  return null;
}

/** Why a match's Review fit and draft button is off, or null when it is on: a run can't start, or the match has no posting link. */
export function applyReason(answer: RunAnswer | null, url: string | null): string | null {
  return runButtonReason(answer) ?? (safeLink(url) ? null : "This match has no posting link.");
}

/** The line under Activity's name, over the runs. */
export const historyHeading = "Newest first";

/** What adds the next page of Activity's runs under the rows. */
export const SHOW_OLDER = "Show older activity";

/**
 * What Activity says under the rows once every run is shown. With All and Any, how far back the history goes, by the
 * oldest run's local day: "That's everything, back to October 3, 2026."; under a choice, which runs these are, since the
 * oldest of them isn't where the history starts: "That's every run that needs your attention.", "That's every Remember
 * run." or "That's every Find jobs run that needs your attention.".
 */
export function endText({ show, type }: { show: "all" | "attention"; type: RunType | "any" }, oldest: string): string {
  if (show === "all" && type === "any") return `That's everything, back to ${new Intl.DateTimeFormat("en-US", { dateStyle: "long" }).format(new Date(oldest))}.`;
  const runs = type === "any" ? "run" : `${RUN_TYPES[type].name} run`;
  return `That's every ${runs}${show === "attention" ? " that needs your attention" : ""}.`;
}

/** What goes back from Activity's Show and Type to every run. */
export const ALL_RUNS = "Show all runs";

/**
 * What Activity says when its Show or Type leaves no run: "Nothing needs your attention.", "No Remember runs yet." or
 * "No Find jobs runs need your attention.". Only for a choice other than All and Any; with neither, historyEmptyText.
 */
export function activityEmptyText({ show, type }: { show: "all" | "attention"; type: RunType | "any" }): string {
  if (type === "any") return "Nothing needs your attention.";
  const name = RUN_TYPES[type].name;
  return show === "attention" ? `No ${name} runs need your attention.` : `No ${name} runs yet.`;
}

export const historyEmptyText = `No runs yet. Runs you start with ${RUN_TYPES.scrape.name}, ${RUN_TYPES.rank.name} or ${RUN_TYPES.apply.name} show here.`;

/** What heads Claude's report in an Activity row's details, and the closed part holding the steps JobSleuth doesn't allow. */
export const REPORT_HEADING = "Claude's report";
export const TECHNICAL_DETAILS = "Technical details";
/** The button on Activity's row for a run waiting for the owner, which takes them to its question in the run panel. */
export const ANSWER = "Answer";
/** The chip of a run going on now that waits for the owner: the run Answer is for. */
export const WAITING_FOR_YOU = "Waiting for you";

/** An Activity chip's colour pair: green for a run that did its job, amber for one incomplete or failed, grey for stopped or nothing to do, the tint pair for a run still going. */
export type RowTone = "good" | "warn" | "plain" | "tint";

/** The chip an Activity row gives a My profile change run's outcome, and its tone. */
const CHANGE_CHIPS: Record<ChangeOutcome, { chip: string; tone: RowTone }> = {
  saved: { chip: "Saved", tone: "good" },
  waiting: { chip: WAITING_FOR_YOU, tone: "tint" },
  declined: { chip: "Declined", tone: "plain" },
  reworded: { chip: "Request changed", tone: "plain" },
  stale: { chip: "Not saved", tone: "warn" },
  notSaved: { chip: "Not saved", tone: "warn" },
  none: { chip: "Nothing saved", tone: "plain" },
  unanswered: { chip: "Not saved", tone: "plain" },
  suggesting: { chip: "Not saved", tone: "plain" },
};

/** "10 jobs", "1 job". */
const jobsText = (n: number) => (n === 1 ? "1 job" : `${n} jobs`);

/**
 * What a finished run that counts what it changed (RunChanges) did, by JobSleuth's own count: for Score jobs, how many
 * jobs it scored and how many of them still need the hidden-text check now (uncheckedJobs over `jobs`, the snapshot's
 * visible jobs, so a check done since takes them off); for Find jobs, how many it found to score. Null for every other
 * run, and when the count isn't known.
 */
function counted(run: PastRun | Run, jobs: readonly Job[]) {
  const { changes } = run;
  if (run.status !== "finished" || changes === null) return null;
  if (changes.kind === "found") return changes;
  return { ...changes, missed: uncheckedScored(run, jobs) };
}

/**
 * How an Activity row says a run went: its chip, the chip's tone, and a few words after it, or null. A run going on now
 * is "Waiting for you" while it waits for the owner (a question, or a request on a card, as announcement counts it),
 * else its status. A finished Review fit and draft run that drafted is "Draft ready" and not submitted, amber when a PDF
 * wasn't found; a finished Remember run whose suggestions are known counts those saved (rememberedText); a finished
 * Add a job run says what its Result line said (addChip). A finished
 * Score jobs run whose count is known says how many it scored ("10 scored", with how many more the owner's rules ruled
 * out), or, while some of them still need the hidden-text check, "10 checks missed" in amber; "No new jobs" when it
 * scored none, saying when nothing was waiting. A finished Find jobs run says how many it found to score ("28 to
 * score"), or "No new jobs". The one place that decides; JobSleuth's own record of the run only, never Claude's report;
 * `jobs` are the snapshot's visible jobs now.
 */
export function runOutcome(run: PastRun | Run, jobs: readonly Job[] = []): { chip: string; tone: RowTone; words: string | null } {
  if (waitsForOwner(run)) return { chip: WAITING_FOR_YOU, tone: "tint", words: null };
  if (isGoing(run)) return { chip: statusText(run), tone: "tint", words: null };
  if (run.status === "failed") return { chip: statusText(run), tone: "warn", words: null };
  if (run.status === "interrupted") return { chip: statusText(run), tone: "warn", words: "Cut off when JobSleuth ended unexpectedly" };
  if (run.status === "stopped") return { chip: statusText(run), tone: "plain", words: null };
  if (run.type === "apply" && run.documents !== null) return { chip: "Draft ready", tone: isDrafted(run) ? "good" : "warn", words: NOT_SUBMITTED_SHORT };
  if (run.type === "remember" && run.suggestions !== null) {
    const { saved, total } = rememberedText(run.suggestions);
    return { chip: total > 0 ? `Saved ${saved} of ${total}` : "Nothing saved", tone: saved > 0 ? "good" : "plain", words: null };
  }
  if (run.type === "change" && run.change !== null) return { ...CHANGE_CHIPS[run.change.outcome], words: null };
  const added = run.type === "add" ? addChip(run) : null;
  if (added) return { ...added, words: null };
  const count = counted(run, jobs);
  if (count?.kind === "found") {
    return count.count > 0 ? { chip: `${count.count} new ${count.count === 1 ? "job" : "jobs"}`, tone: "good", words: null } : { chip: NO_NEW_JOBS, tone: "plain", words: null };
  }
  if (count?.kind === "scored") {
    const n = count.jobs.length;
    if (n === 0) return { chip: NO_NEW_JOBS, tone: "plain", words: count.nothingWaiting ? "Nothing was waiting to be scored" : null };
    const ruledOut = count.ruledOut > 0 ? `${count.ruledOut} ruled out by your rules` : null;
    if (count.missed > 0) return { chip: `${count.missed} ${count.missed === 1 ? "check" : "checks"} missed`, tone: "warn", words: [`${n} scored`, ruledOut].filter(Boolean).join(", ") };
    return { chip: `${n} scored`, tone: "good", words: ruledOut };
  }
  return { chip: statusText(run), tone: "good", words: null };
}

const NO_NEW_JOBS = "No new jobs";

/**
 * An Activity row's one next step, beside its button: Review draft for a draft that is one of the snapshot's
 * applications (draftToReview); Check them now while jobs a Score jobs run scored still need the hidden-text check,
 * checking every visible job that needs it (uncheckedJobs over `jobs`), not only the run's, as on Job matches;
 * else See the N jobs it scored; Score jobs after a Find jobs run that found jobs, while jobs wait to be scored now
 * (waitingToScore, which the button's words count); or none. The one place that decides, from runOutcome's count and
 * the snapshot on screen.
 */
export type NextStep = { kind: "review"; app: Application } | { kind: "checkNow"; jobs: Job[] } | { kind: "seeJobs"; count: number } | { kind: "score"; waiting: number } | null;

export function nextStep(run: PastRun, snapshot: Pick<Snapshot, "jobs" | "applications" | "ranking"> | null): NextStep {
  const jobs = snapshot?.jobs ?? [];
  const app = draftToReview(run, snapshot?.applications ?? []);
  if (app) return { kind: "review", app };
  const count = counted(run, jobs);
  const waiting = snapshot ? waitingToScore(snapshot) : 0;
  if (count?.kind === "found") return count.count > 0 && waiting > 0 ? { kind: "score", waiting } : null;
  if (!count || count.jobs.length === 0) return null;
  return count.missed > 0 ? { kind: "checkNow", jobs: uncheckedJobs(jobs) } : { kind: "seeJobs", count: count.jobs.length };
}

/** What opens Job matches at the jobs a Score jobs run scored: "See the 10 jobs". */
export const seeJobsText = (n: number) => `See the ${jobsText(n)}`;

/** What heads the jobs a Score jobs run scored, in its details. */
export const SCORED_HEADING = "Jobs it scored";

/** A job a run scored, as its details list it: "84 · Title · Company · Location". */
export const scoredJobText = (job: Pick<Job, "score" | "title" | "company" | "location">) =>
  [job.score, job.title, job.company, job.location].filter((part) => part !== null).join(" · ");

/** How many of the jobs a run scored aren't shown, being gone from the snapshot or hidden since. */
export const notListedText = (n: number) => `${n} of them ${n === 1 ? "isn't" : "aren't"} in your job matches now.`;

/** What Job matches says over the jobs a Score jobs run scored: which run they are from. */
export function fromRunText(run: Pick<PastRun, "type" | "startedAt">, n: number): string {
  const time = new Intl.DateTimeFormat("en-US", { timeStyle: "short" }).format(new Date(run.startedAt));
  return `The ${jobsText(n)} scored by ${runName(run)} on ${runDay(run.startedAt)} at ${time}.`;
}

/** What Job matches says when the run a link names isn't in the history. */
export const RUN_GONE = "That run isn't in Activity any more.";

/** What Job matches says when the job a link opens isn't among its jobs. */
export const JOB_GONE = "That job isn't among your job matches now.";

/** What goes back from a run's jobs to all of them. */
export const ALL_JOBS = "Show all jobs";

/** A run's day, in local time, with the full date and year: "Wednesday, October 14, 2026". Built per call, so a test that sets the zone sees it. */
export const runDay = (iso: string) => new Intl.DateTimeFormat("en-US", { dateStyle: "full" }).format(new Date(iso));

/** A length of time, for an Activity row: "26 s", "3 min 27 s", "3 min", "7 h 41 min", "7 h". Seconds only under an hour. */
export function durationText(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  if (seconds < 60) return `${seconds} s`;
  if (minutes < 60) return seconds % 60 === 0 ? `${minutes} min` : `${minutes} min ${seconds % 60} s`;
  return minutes % 60 === 0 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/**
 * When a run started, in local time, and how long it worked, without the time it waited for the owner: "4:18 PM · 14
 * min, plus 7 h 41 min waiting for you", or the first part alone when it didn't wait a second. A run whose waiting time
 * isn't known (one saved before it was kept) gives its whole time, "including time waiting for you" when it is known to
 * have asked. An interrupted run's end is unknown, so it gives the start alone; a run going on now says "Started 4:18
 * PM", since the run panel shows its clock.
 */
export function runTimeText(run: Pick<PastRun, "status" | "startedAt" | "endedAt" | "waited" | "asked"> | Pick<Run, "status" | "startedAt" | "endedAt">): string {
  const started = new Intl.DateTimeFormat("en-US", { timeStyle: "short" }).format(new Date(run.startedAt));
  if (isGoing(run)) return `Started ${started}`;
  if (run.endedAt === null) return started;
  const total = Math.max(0, Date.parse(run.endedAt) - Date.parse(run.startedAt));
  const waited = "asked" in run ? run.waited : null;
  if (waited === null) return `${started} · ${durationText(total)}${"asked" in run && run.asked ? ", including time waiting for you" : ""}`;
  const working = `${started} · ${durationText(total - waited)}`;
  return waited < 1000 ? working : `${working}, plus ${durationText(waited)} waiting for you`;
}

/** Runs next to each other that started on the same local day (runDay), under that day, in the order given. */
export function byDay<T extends { startedAt: string }>(runs: readonly T[]): { day: string; runs: T[] }[] {
  const days: { day: string; runs: T[] }[] = [];
  for (const run of runs) {
    const day = runDay(run.startedAt);
    const last = days.at(-1);
    if (last?.day === day) last.runs.push(run);
    else days.push({ day, runs: [run] });
  }
  return days;
}
