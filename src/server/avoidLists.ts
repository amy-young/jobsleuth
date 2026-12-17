import { AVOID_LISTS, type AvoidList, type AvoidSave, MAX_ENTRY } from "../shared/profile";
import { STALE, type WriteIo, writeFolderFile } from "./folderWrites";
import { entryText, isEntry } from "./profile";
import { findSection, fold, RULE_PLACES, SEARCH_QUERIES } from "./runPolicy";

// Adding and removing an entry of Companies to skip or Roles and pay to avoid from My profile: one line at a time, in
// search-queries.md's own text, written by the one writer (writeFolderFile). Where each section is is RULE_PLACES' and
// findSection's; what an entry is and its text, profile.ts's isEntry and entryText. Every other line stays as it was, its line ending too.

/** The section's name, as the page shows it. */
const NAMES: Record<AvoidList, string> = { skip: "Companies to skip", rolesAndPay: "Roles and pay to avoid" };

export const NOT_A_LIST = "JobSleuth changes only Companies to skip and Roles and pay to avoid.";
export const NO_SECTION = (list: AvoidList) =>
  `${SEARCH_QUERIES} has no ${NAMES[list]} section (or has it more than once), so JobSleuth can't change it safely. Change it with Claude or in a text editor.`;
export const NOT_THERE = "That entry isn't in the list now.";
export const ONE_LINE = `Use one line of plain text, at most ${MAX_ENTRY} characters.`;
export const NO_HEADING = "An entry can't start with #.";

/** A stale save: the page shows the lists as the file holds them now, so the owner makes the change again. */
export const AVOID_STALE = `${STALE(SEARCH_QUERIES)} It now holds the lists shown here. Add or remove again if you still want the change.`;

/** Line breaks, and control and direction characters, none of which an entry may hold. */
const NOT_PLAIN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/**
 * What's wrong with an entry to add, as typed; null when it is good. The one rule of what an entry may be: one line of
 * plain text, at most MAX_ENTRY characters once its spaces at the ends and one list marker are taken off (entryText),
 * that can't start a heading.
 */
export function entryProblem(text: string): string | null {
  const entry = entryText(text);
  if (NOT_PLAIN.test(text.trim()) || entry === "" || entry.length > MAX_ENTRY) return ONE_LINE;
  return entry.startsWith("#") ? NO_HEADING : null;
}

/**
 * search-queries.md's text with one entry added to the end of a list, as `- entry`, or its n-th entry taken out. Only
 * lines of that section change. The first entry goes after the section's other lines (AI Job Search's instruction
 * sentence), one blank line between; taking out the only entry takes that blank line with it, so adding and removing
 * gives back the same text. New lines end as the section's heading line does.
 */
export function listText(raw: string, list: AvoidList, change: { add: string } | { remove: number }): string | { problem: string } {
  const at = findSection(fold(raw), RULE_PLACES[list].heading);
  if (!at) return { problem: NO_SECTION(list) };
  // Each line with its own ending. Folding only drops a `\r` before a `\n`, so line i here is findSection's line i.
  const lines = raw.split(/(?<=\n)/);
  const ending = (line: string) => /\r?\n$/.exec(line)?.[0] ?? "";
  const text = (line: string) => line.slice(0, line.length - ending(line).length);
  const heading = at.firstLine - 1;
  const body = Array.from({ length: at.lastLine - at.firstLine }, (_, i) => at.firstLine + i);
  const entries = body.filter((i) => isEntry(text(lines[i]!)));
  const eol = ending(lines[heading]!) || (raw.includes("\r\n") ? "\r\n" : "\n");
  if ("add" in change) {
    const entry = `- ${entryText(change.add)}${eol}`;
    const last = entries.at(-1) ?? body.filter((i) => text(lines[i]!).trim() !== "").at(-1) ?? heading;
    if (ending(lines[last]!) === "") lines[last] += eol;
    lines.splice(last + 1, 0, ...(entries.length > 0 ? [entry] : [eol, entry]));
  } else {
    const n = change.remove;
    if (!Number.isInteger(n) || n < 0 || n >= entries.length) return { problem: NOT_THERE };
    const i = entries[n]!;
    const blankBefore = entries.length === 1 && i - 1 > heading && text(lines[i - 1]!).trim() === "";
    lines.splice(blankBefore ? i - 1 : i, blankBefore ? 2 : 1);
  }
  return lines.join("");
}

/** Saves one list's change into `folder`'s search-queries.md, when it is a good entry and the file is still the one the page read. */
export function saveAvoidList(folder: string, body: AvoidSave, io?: WriteIo): { written: true } | { problem: string; stale?: true } {
  if (!(AVOID_LISTS as readonly string[]).includes(body.list)) return { problem: NOT_A_LIST };
  const problem = body.add === undefined ? null : entryProblem(body.add);
  if (problem !== null) return { problem };
  const change = body.add === undefined ? { remove: body.remove! } : { add: body.add };
  const saved = writeFolderFile(folder, SEARCH_QUERIES, body.version, (raw) => listText(raw, body.list, change), io);
  return "stale" in saved ? { problem: AVOID_STALE, stale: true } : saved;
}
