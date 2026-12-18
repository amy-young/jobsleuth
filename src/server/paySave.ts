import { PAY_KEYS, PAY_TARGETS, payProblem, type PaySave } from "../shared/profile";
import { STALE, writeFolderFile } from "./folderWrites";

// Saving pay from My profile into pay_targets.json: the three figures, checked by the one pay rule (payProblem), and
// written by the one writer (writeFolderFile), which changes only their three numbers in the file's own text.

/** Pay as pay_targets.json holds it, in whole thousands. */
export type Pay = Record<(typeof PAY_KEYS)[number], number>;

/** A stale save: the page shows the file's figures now, so the owner types the change again. */
export const PAY_STALE = `${STALE(PAY_TARGETS)} It now holds the figures shown here. Type your change again and press Save pay if you still want it.`;

export const NOT_LAID_OUT = `${PAY_TARGETS} isn't laid out in a way JobSleuth can change safely. Change it with Claude or in a text editor.`;

/** A JSON number literal, as it starts at a value. */
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

/**
 * Where each top-level key's value is in a JSON text: a scan that steps over strings and their escapes and counts
 * depth, so a key inside a nested object, or text inside a string, is never taken for one at the top.
 */
function topLevelValues(raw: string): { key: string; start: number }[] {
  const found: { key: string; start: number }[] = [];
  let depth = 0;
  let lastString: { text: string; depth: number } | null = null;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]!;
    if (c === '"') {
      let j = i + 1;
      while (j < raw.length && raw[j] !== '"') j += raw[j] === "\\" ? 2 : 1;
      lastString = { text: raw.slice(i + 1, j), depth };
      i = j;
      continue;
    }
    if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") depth--;
    else if (c === ":" && lastString?.depth === 1 && depth === 1) {
      let start = i + 1;
      while (/\s/.test(raw[start] ?? "")) start++;
      found.push({ key: lastString.text, start });
    }
    if (!/\s/.test(c)) lastString = null;
  }
  return found;
}

/**
 * pay_targets.json's text with its top-level floor, target and optimum made `pay`: only those three numbers change,
 * every other character stays (other keys, nested ones, spacing, line endings). The file must be one
 * JSON object holding each of the three keys once at its top, each a number; otherwise NOT_LAID_OUT.
 */
export function payText(raw: string, pay: Pay): string | { problem: string } {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return { problem: NOT_LAID_OUT };
  } catch {
    return { problem: NOT_LAID_OUT };
  }
  const values = topLevelValues(raw);
  const spans: { start: number; end: number; to: number }[] = [];
  for (const key of PAY_KEYS) {
    const at = values.filter((value) => value.key === key);
    if (at.length !== 1) return { problem: NOT_LAID_OUT };
    NUMBER.lastIndex = at[0]!.start;
    const number = NUMBER.exec(raw);
    if (!number) return { problem: NOT_LAID_OUT };
    spans.push({ start: at[0]!.start, end: at[0]!.start + number[0].length, to: pay[key] });
  }
  return spans
    .sort((a, b) => b.start - a.start)
    .reduce((text, { start, end, to }) => text.slice(0, start) + String(to) + text.slice(end), raw);
}

/**
 * Saves the page's pay into `folder`'s pay_targets.json, when it is good pay and the file is still the one it read: and
 * the pay it replaced (`before`, read from the text replaced, as the page read it) and the pay saved (`after`).
 */
export function savePay(folder: string, body: PaySave): { written: true; before: Pay; after: Pay } | { problem: string; stale?: true } {
  const fields = PAY_KEYS.map((key) => body[key]);
  const problem = payProblem(fields);
  if (problem !== null) return { problem };
  const [floor, target, optimum] = fields.map(Number) as [number, number, number];
  const after = { floor, target, optimum };
  let before = after;
  const saved = writeFolderFile(folder, PAY_TARGETS, body.version, (raw) => {
    const made = payText(raw, after);
    // Once payText has found the three numbers at the top of one JSON object.
    if (typeof made === "string") before = Object.fromEntries(PAY_KEYS.map((key) => [key, (JSON.parse(raw) as Pay)[key]])) as Pay;
    return made;
  });
  if ("stale" in saved) return { problem: PAY_STALE, stale: true };
  return "written" in saved ? { written: true, before, after } : saved;
}
