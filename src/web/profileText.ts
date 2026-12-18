import { localDate } from "../shared/localDate";
import { type AvoidList, type DocumentsRead, type FileProblem, type LocationChip, MAX_FILE_BYTES, type PayBehind, type Profile, type ProfileFileRead, type ProfilePart, type UsedFor } from "../shared/profile";
import { type ChangeSet, type HeldEdit, isGoing, type ProfileSection, type RulePlace, type Run as AnyRun, RUN_TYPES } from "../shared/run";
import type { Snapshot } from "../shared/snapshot";
import { formatSnapshotDate } from "./formatSnapshotDate";
import { money } from "./pay";

// The words of My profile, the one place they are written: its cards, its detail sections and every sentence it says
// about the files. Everything else on the screen is the files' own text, shown as written.

export type CardKey = "pay" | "location" | "careerAreas" | "exclusions" | "profile" | "skills" | "sources";
/** The detail sections, one at a time. Skills is a part of the profile, so it opens the profile's section. */
export type SectionKey = Exclude<CardKey, "skills">;

/** The cards, in order: their title, what they affect, the words of the button that opens them and the section it opens. */
export const PROFILE_CARDS: { key: CardKey; title: string; affects: string; open: string; section: SectionKey }[] = [
  { key: "pay", title: "Pay", affects: "pay labels, Top matches and scores", open: "View pay", section: "pay" },
  { key: "location", title: "Location and work style", affects: "searches and scores", open: "Review location rules", section: "location" },
  { key: "careerAreas", title: "Career areas", affects: "searches", open: "Review career areas", section: "careerAreas" },
  { key: "exclusions", title: "Search exclusions", affects: "searches and scores", open: "View exclusions", section: "exclusions" },
  { key: "profile", title: "Professional profile", affects: "scores and applications", open: "View profile", section: "profile" },
  { key: "skills", title: "Skills", affects: "scores and applications", open: "View skills", section: "profile" },
  { key: "sources", title: "Resume and sources", affects: "what Claude knows about you", open: "View sources", section: "sources" },
];

/** The cards on the landing, under its two headings. */
export const CARD_GROUPS: { title: string; cards: CardKey[] }[] = [
  { title: "Job search preferences", cards: ["pay", "location", "careerAreas", "exclusions"] },
  { title: "Professional information", cards: ["profile", "skills", "sources"] },
];

export const card = (key: CardKey) => PROFILE_CARDS.find((c) => c.key === key)!;

/** The detail sections, in the order of their tabs; each shows its card's title and what it affects. */
export const DETAIL_SECTIONS: SectionKey[] = ["pay", "location", "careerAreas", "exclusions", "profile", "sources"];

/** Why a file, a section or documents/ isn't shown. */
export function problemText(problem: FileProblem | "noSection" | "notPay", file: string, heading = ""): string {
  switch (problem) {
    case "missing":
      return `${file} isn't in your job-search folder.`;
    case "notReadable":
      return `JobSleuth couldn't read ${file} as a regular file in your job-search folder.`;
    case "tooLarge":
      return `${file} is larger than JobSleuth reads (${MAX_FILE_BYTES / 1024} KB).`;
    case "noSection":
      return `${file} has no ${heading} section (or has it more than once).`;
    case "notPay":
      return `${file} doesn't hold whole-thousand floor, target and optimum going from lowest to highest.`;
  }
}

/** The Pay section's form: its heading, then each figure's label and hint, in the order the file's keys are saved. */
export const PAY_HEADING = "Base salary, a year";
export const PAY_FIELDS = [
  { key: "floor", label: "Minimum", hint: "The least you'd accept" },
  { key: "target", label: "Target", hint: "What you're aiming for" },
  { key: "optimum", label: "Ideal", hint: "The top of your range" },
] as const;
export const SAVE_PAY = "Save pay";
/**
 * Said once pay is saved. A save doesn't refresh the snapshot, whose targets the pay labels on jobs come from, so it
 * says which runs do.
 */
export const PAY_SAVED = `Saved just now. Pay labels on jobs change when the snapshot is next refreshed: ${RUN_TYPES.scrape.name} or ${RUN_TYPES.rank.name} refreshes it.`;

/** The avoid lists' forms: Add and Remove, each field's example, and what a save says. */
export const ADD_ENTRY = "Add";
export const REMOVE_ENTRY = "Remove";
export const ADD_PLACEHOLDERS: Record<AvoidList, string> = {
  skip: "Company name, and why if you like",
  rolesAndPay: "For example: commission-only roles",
};
/** A list change reaches searches and scores at their next run, which read the file itself (RULE_PLACES). */
const NEXT_RUN = `${RUN_TYPES.scrape.name} and ${RUN_TYPES.rank.name} use the list as it is now from their next run.`;
export const ENTRY_ADDED = `Saved just now. ${NEXT_RUN}`;
export const ENTRY_REMOVED = `Removed. ${NEXT_RUN}`;

export const TEMPLATE_NOTE = "Still holds setup's template text, such as [YOUR_CITY]. Run setup to fill it in.";
export const NONE_LISTED = "None listed";
export const NO_PARTS = "This file has no sections.";
export const AREAS_NOTE = "Find jobs searches all of them unless you pick one.";
/** documents/ as the page names it. */
export const DOCUMENTS_NAME = "documents/";

/** A location line's chip: its words and the `.pill` tone it shows in. */
export const CHIP_WORDS: Record<LocationChip, { text: string; tone: "good" | "plain" | "warn" }> = {
  fits: { text: "Fits", tone: "good" },
  depends: { text: "Depends", tone: "plain" },
  ruledOut: { text: "Ruled out", tone: "warn" },
};

export const USED_FOR_WORDS: Record<UsedFor, string> = {
  scoresAndApplications: "Used for scores and applications",
  applicationsOnly: "Used for applications only",
};

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const andMore = (n: number) => (n > 0 ? `and ${n} more` : null);

/** The part of the profile the Skills card shows and opens: the first whose heading says skills. */
export function skillsPart(files: ProfileFileRead[]): ProfilePart | null {
  return files.flatMap(({ parts }) => parts).find(({ heading }) => /skills/i.test(heading)) ?? null;
}

/** When a document last changed, as a local day: "Nov 9, 2026". */
export const changedText = (modified: string) => `changed ${formatSnapshotDate(localDate(new Date(modified)))}`;

/** What a card says: a big first line when it has one, then its lines as written, then a muted line; or its problem. */
export interface CardSummary {
  problem: string | null;
  template: boolean;
  big: string | null;
  lines: string[];
  muted: string | null;
}

const summary = (more: Partial<CardSummary>): CardSummary => ({ problem: null, template: false, big: null, lines: [], muted: null, ...more });

export function cardSummary(key: CardKey, profile: Profile, targets: Snapshot["targets"]): CardSummary {
  switch (key) {
    case "pay": {
      const { pay } = profile;
      if (pay.problem || pay.floor === null || pay.target === null || pay.optimum === null) return summary({ problem: problemText(pay.problem ?? "notPay", pay.file) });
      return summary({ big: money(pay.target, targets), lines: ["Target base salary, a year"], muted: `Minimum ${money(pay.floor, targets)} · Ideal ${money(pay.optimum, targets)}` });
    }
    case "location": {
      const { location } = profile;
      if (location.problem) return summary({ problem: problemText(location.problem, location.file, location.heading) });
      // List items first, then any other lines, such as an intro sentence.
      const all = [...location.lines.map(({ text }) => text), ...location.notes];
      if (all.length === 0) return summary({ lines: [NONE_LISTED] });
      return summary({ template: location.template, lines: all.slice(0, 2), muted: andMore(all.length - 2) });
    }
    case "careerAreas": {
      const { careerAreas: areas } = profile;
      if (areas.problem) return summary({ problem: problemText(areas.problem, areas.file, "Query Categories") });
      return summary({ template: areas.template, big: count(areas.names.length, "career area", "career areas"), lines: areas.names.slice(0, 2), muted: andMore(areas.names.length - 2) });
    }
    case "exclusions": {
      const { skip, rolesAndPay } = profile;
      const problem = [skip, rolesAndPay].find((read) => read.problem);
      if (problem?.problem) return summary({ problem: problemText(problem.problem, problem.file, problem.heading) });
      return summary({
        template: skip.template || rolesAndPay.template,
        big: count(skip.lines.length, "company", "companies"),
        lines: skip.lines.slice(0, 1).map(({ text }) => text),
        muted: rolesAndPay.lines.length ? count(rolesAndPay.lines.length, "role or pay rule", "role or pay rules") : "No role or pay rules",
      });
    }
    case "profile": {
      const headings = profile.profile.flatMap(({ parts }) => parts.map(({ heading }) => heading));
      return summary({
        template: profile.profile.some(({ parts }) => parts.some(({ template }) => template)),
        lines: headings.length ? [headings.join(", ")] : [],
        problem: profileProblems(profile.profile),
      });
    }
    case "skills": {
      const part = skillsPart(profile.profile);
      if (!part) return summary({ problem: profileProblems(profile.profile), lines: ["Your profile has no Skills section."] });
      const groups = partBlocks(part.text).flatMap(({ heading, text }) => (heading === null ? [] : [text]));
      const first = part.text.split("\n").find((line) => line.trim() !== "")?.trim() ?? NONE_LISTED;
      return summary({ template: part.template, lines: [groups.length ? groups.join(", ") : first] });
    }
    case "sources":
      return documentsSummary(profile.documents);
  }
}

/** Why any of the profile files can't be shown, or null. */
function profileProblems(files: ProfileFileRead[]): string | null {
  const problems = files.flatMap(({ problem, file }) => (problem ? [problemText(problem, file)] : []));
  return problems.length ? problems.join(" ") : null;
}

function documentsSummary(documents: DocumentsRead): CardSummary {
  if (documents.problem) return summary({ problem: problemText(documents.problem, DOCUMENTS_NAME) });
  const newest = [...documents.files].sort((a, b) => (a.modified < b.modified ? 1 : a.modified > b.modified ? -1 : 0)).slice(0, 2);
  return summary({ big: count(documents.files.length, "file", "files"), lines: newest.map(({ name, modified }) => `${name} · ${changedText(modified)}`) });
}

/** A run of a line's text, bold or not. */
export interface Run {
  text: string;
  strong: boolean;
}

/**
 * A line's text in runs, with each `**…**` pair bold (the stars taken off) and nothing else changed: no other Markdown
 * is read, and a `**` without its pair stays as typed. The page builds React elements from these, never HTML.
 */
export function boldRuns(text: string): Run[] {
  const runs: Run[] = [];
  let at = 0;
  for (const match of text.matchAll(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g)) {
    if (match.index > at) runs.push({ text: text.slice(at, match.index), strong: false });
    runs.push({ text: match[1]!, strong: true });
    at = match.index + match[0].length;
  }
  if (at < text.length || runs.length === 0) runs.push({ text: text.slice(at), strong: false });
  return runs;
}

/** A block of a profile part: a `###` to `######` heading line, its level and text, or the text between them as written. */
export type PartBlock = { heading: number; text: string } | { heading: null; text: string };

/** A profile part's text in blocks: each `###` to `######` line a heading, and the lines between them kept as typed. */
export function partBlocks(text: string): PartBlock[] {
  const blocks: PartBlock[] = [];
  for (const line of text.split("\n")) {
    const heading = /^ {0,3}(#{3,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
    const last = blocks.at(-1);
    if (heading) blocks.push({ heading: heading[1]!.length, text: heading[2]! });
    else if (last?.heading === null) last.text += `\n${line}`;
    else blocks.push({ heading: null, text: line });
  }
  return blocks
    .map((block) => (block.heading === null ? { heading: null, text: block.text.replace(/^\n+|\n+$/g, "") } : block))
    .filter((block) => block.text !== "");
}

/** The sections whose change run the owner asks for in their own words: every one but Pay, whose request JobSleuth writes. */
export type RequestSection = Exclude<ProfileSection, "pay">;

/** Each request box, as the design has it: its label and placeholder. */
export const CHANGE_ASK: Record<RequestSection, { label: string; placeholder: string }> = {
  location: { label: "Change a rule or add an exception", placeholder: "For example: I'd consider hybrid roles with 3 office days if the pay is right." },
  careerAreas: { label: "Add, change or reorder career areas", placeholder: "For example: Add customer success roles at AI companies." },
  profile: { label: "Change something in your profile", placeholder: "For example: Add the product management certificate I finished this month." },
};

const NONE_ASKED = "Claude didn't suggest a change. The run panel says why; you can say it another way.";

/**
 * What each section's status line says once a change is saved, what reads the files it changes; and when Claude
 * suggested none.
 */
export const CHANGE_ENDS: Record<ProfileSection, { saved: string; none: string }> = {
  location: { saved: `${RUN_TYPES.scrape.name} and ${RUN_TYPES.rank.name} follow the new rule from now on.`, none: NONE_ASKED },
  careerAreas: { saved: `${RUN_TYPES.scrape.name} searches your career areas as they are now from its next run.`, none: NONE_ASKED },
  profile: { saved: `${RUN_TYPES.rank.name} and applications use your profile as it is now from their next run.`, none: NONE_ASKED },
  pay: {
    saved: `${RUN_TYPES.rank.name} uses your new pay from its next run.`,
    none: "Claude found no line about your own pay to change, so your rules stay as they are. The run panel says why.",
  },
};
/** What every request box says under its label, and its button. */
export const CHANGE_HINT = "Say it in your own words. You see the exact change before anything is saved.";
export const CHANGE_BUTTON = "Ask Claude";

/**
 * The Pay section's offer to update the rules that still write the pay a save replaced: its heading, why it matters,
 * what Claude will do, its two buttons, the words of each figure, and the quiet note after Not now.
 */
export const PAY_BEHIND = {
  heading: "Your rules still use your old pay",
  why: `${RUN_TYPES.rank.name} follows your rules, not this form, so scores keep using the old figures until the rules change.`,
  hint: "Claude suggests the exact lines to change and leaves examples and employers' ranges as they are. You see every change before anything is saved.",
  update: "Update with Claude",
  notNow: "Not now",
};

/** Each figure the rules still write, as "Minimum: $85K, now $90K", in the snapshot's currency and unit. */
export const payBehindFigures = (behind: PayBehind, targets: Snapshot["targets"]): string[] =>
  behind.figures.map(({ key, was, now }) => `${PAY_FIELDS.find((field) => field.key === key)!.label}: ${money(was, targets)}, now ${money(now, targets)}`);

/** The quiet note on Pay after Not now, while the rules still write old pay. */
export const payBehindQuiet = (behind: PayBehind) => `Your rules still use your old pay in ${count(behind.lines.length, "place", "places")}.`;

/** The review card's words: its heading, the owner's request, each place's two passages, and the three choices. */
export const CHANGE_REVIEW = {
  heading: "Review the change",
  asked: "You asked",
  now: "Now",
  becomes: "Would become",
  approve: "Approve",
  reword: "Change my request",
  decline: "Decline",
};

/** The review's choice that saves nothing: Pay's offer says Not now, every other section Decline. */
export const declineChoice = (section: ProfileSection) => (section === "pay" ? PAY_BEHIND.notNow : CHANGE_REVIEW.decline);

/**
 * Each place a change can reach, in plain words
: the kind of file it is in, which part of it, and what the review card
 * says when it isn't there (missing, there twice, or with none of its lines).
 */
const PLACE_WORDS: Record<RulePlace, { where: string; part: string; none: string }> = {
  skip: { where: "search rules", part: "Companies to skip", none: "no Companies to skip section found" },
  rolesAndPay: { where: "search rules", part: "Roles and pay to avoid", none: "no Roles and pay to avoid section found" },
  locationFilter: { where: "search rules", part: "Location Filter", none: "no Location Filter section found" },
  locationRules: { where: "scoring rules", part: "location rules", none: "no location rules section found" },
  dealBreakers: { where: "scoring rules", part: "deal-breakers", none: "no deal-breakers section found" },
  flexibility: { where: "scoring rules", part: "Flexibility", none: "no Flexibility line found under Life situation alignment" },
  candidateLocation: { where: "your main profile file", part: "CLAUDE.md, Candidate Profile", none: "no location lines found in Candidate Profile" },
  careerAreas: { where: "search rules", part: "career areas", none: "no Query Categories section found" },
  candidateProfile: { where: "your profile", part: "01-candidate-profile.md", none: "01-candidate-profile.md wasn't found" },
  behavioralProfile: { where: "your profile", part: "02-behavioral-profile.md", none: "02-behavioral-profile.md wasn't found" },
  writingStyle: { where: "your profile", part: "03-writing-style.md", none: "03-writing-style.md wasn't found" },
  payCandidate: { where: "your main profile file", part: "CLAUDE.md, Candidate Profile", none: "no pay figures found in Candidate Profile" },
  payProfile: { where: "your profile", part: "01-candidate-profile.md", none: "no pay figures found" },
  payEvaluation: { where: "scoring rules", part: "04-job-evaluation.md", none: "no pay figures found" },
  paySearch: { where: "search rules", part: "search-queries.md", none: "no pay figures found" },
};

/** A held edit's place, as its passages are headed: "Search rules (Location Filter)". */
export function changePlaceName(place: RulePlace): string {
  const { where, part } = PLACE_WORDS[place];
  return `${where[0]!.toUpperCase()}${where.slice(1)} (${part})`;
}

const listed = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/**
 * What the review card says under the edits: how many places they change and in which files, then that everything
 * else stays the same; or, when some of the section's places weren't found when the run started, one line for each
 * naming its file, as "CLAUDE.md: no location lines found in Candidate Profile, so it won't change." From the places
 * JobSleuth read, never Claude's summary.
 */
export function changeSummary({ edits, missing }: Pick<ChangeSet, "edits" | "missing">): string[] {
  const where = [...new Set(edits.map(({ place }) => PLACE_WORDS[place].where))];
  const changes = `Changes ${edits.length === 1 ? "1 place" : `${edits.length} places`}: ${listed(where)}.`;
  if (missing.length === 0) return [`${changes} Everything else stays the same.`];
  return [changes, ...missing.map(({ place, file }) => `${file}: ${PLACE_WORDS[place].none}, so it won't change.`)];
}

/** A run of text in a change's lines, marked when it is taken out (of the lines now) or put in (the lines after). */
export type MarkedPart = { text: string; marked: boolean };

/**
 * Two versions of the same lines with the words that differ marked: the lines both start and end with are left
 * unmarked, the lines between are paired in order and the words of each pair compared (wordMarks), and a line with no
 * pair is marked whole. A mark never reaches across a line break. Text only; the page marks the parts.
 */
export function changedParts(before: string, after: string): { was: MarkedPart[]; now: MarkedPart[] } {
  const [was, now] = [before.split("\n"), after.split("\n")];
  let head = 0;
  while (head < was.length && head < now.length && was[head] === now[head]) head++;
  let tail = 0;
  while (tail < was.length - head && tail < now.length - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  const [wasParts, nowParts] = [was, now].map((lines) => lines.map((text) => [{ text, marked: false }]));
  for (let i = head; i < Math.max(was.length, now.length) - tail; i++) {
    const [old, made] = wordMarks(i < was.length - tail ? was[i]! : null, i < now.length - tail ? now[i]! : null);
    if (old) wasParts![i] = old;
    if (made) nowParts![i] = made;
  }
  const join = (lines: MarkedPart[][]) => merge(lines.flatMap((line, i) => (i > 0 ? [{ text: "\n", marked: false }, ...line] : line)));
  return { was: join(wasParts!), now: join(nowParts!) };
}

/**
 * A line as it was and as it became (null for none) split into runs of text: each word and mark of punctuation marked
 * when it isn't among the longest run of them the two lines share in order, and each space between two marked ones
 * marked with them. So a line without a pair is marked whole.
 */
function wordMarks(before: string | null, after: string | null): [MarkedPart[] | null, MarkedPart[] | null] {
  const [x, y] = [tokensOf(before ?? ""), tokensOf(after ?? "")];
  const [a, b] = [x.filter(isWord), y.filter(isWord)];
  // kept[i][j]: how many words a[i…] and b[j…] share, in order, at most.
  const kept = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) kept[i]![j] = a[i] === b[j] ? kept[i + 1]![j + 1]! + 1 : Math.max(kept[i + 1]![j]!, kept[i]![j + 1]!);
  const [gone, added] = [a.map(() => true), b.map(() => true)];
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) gone[i++] = added[j++] = false;
    else if (kept[i + 1]![j]! >= kept[i]![j + 1]!) i++;
    else j++;
  }
  return [before === null ? null : marked(x, gone), after === null ? null : marked(y, added)];
}

const isWord = (token: string) => !/^\s/.test(token);

/** A line's tokens with its words marked as given, in order, and each space marked when the words on both sides are. */
function marked(tokens: string[], words: boolean[]): MarkedPart[] {
  let w = 0;
  const parts = tokens.map((text) => ({ text, marked: isWord(text) && words[w++]! }));
  for (const [i, part] of parts.entries()) if (!isWord(part.text)) part.marked = parts[i - 1]?.marked === true && parts[i + 1]?.marked === true;
  return parts;
}

/** A line's words (letters, digits, `_`, `'` and `-` together), its runs of space, and each other mark on its own. */
const tokensOf = (line: string) => line.match(/[\p{L}\p{N}_'’-]+|\s+|[^\p{L}\p{N}_'’\s-]/gu) ?? [];

/** Runs of text with each two next to each other and marked alike made one, and empty ones left out. */
const merge = (parts: MarkedPart[]) =>
  parts.reduce<MarkedPart[]>((all, part) => {
    const last = all.at(-1);
    if (part.text === "") return all;
    if (last && last.marked === part.marked) last.text += part.text;
    else all.push({ ...part });
    return all;
  }, []);

/**
 * What a section's status line says of the latest change run for it: working, ready to review, or what became of it;
 * null for nothing to say. A save that failed says why, in the server's words.
 */
export function changeStatus(run: Pick<AnyRun, "status"> & { change: ChangeSet }): { tone: "saved" | "err" | null; text: string } | null {
  const { outcome, problem } = run.change;
  if (isGoing(run)) return { tone: null, text: "Claude is working out the exact change. Nothing is saved yet." };
  switch (outcome) {
    case "waiting":
      return { tone: null, text: "Claude's suggested change is ready to review." };
    case "none":
      return { tone: "err", text: CHANGE_ENDS[run.change.section].none };
    case "saved":
      return { tone: "saved", text: `Approved and saved. ${CHANGE_ENDS[run.change.section].saved}` };
    case "declined":
      return { tone: null, text: "Declined. Nothing was changed." };
    case "reworded":
      return { tone: null, text: "Change your request, then ask Claude again." };
    case "stale":
    case "notSaved":
      return { tone: "err", text: problem ?? "Nothing was saved." };
    case "unanswered":
      return { tone: "err", text: "The run ended before you answered. Nothing was changed." };
    case "suggesting":
      return null;
  }
}

/** What the request box holds once the owner has answered a change: their request again for Change my request, else nothing. */
export const boxAfter = (choice: "approve" | "reword" | "decline", request: string) => (choice === "reword" ? request : "");
