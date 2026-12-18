import type { Database } from "bun:sqlite";
import { PAY_KEYS, type PayBehind, type PayKey, type PayRead } from "../shared/profile";
import type { RulePlace } from "../shared/run";

import { clearPayBehind, latestChange, readPayBehind, writePayBehind } from "./db";
import type { Pay } from "./paySave";
import { payFigures, PROFILE_SECTION_PLACES, readPlace, RULE_PLACES } from "./runPolicy";

// Pay as the rules still write it after a pay save. Score jobs reads pay from CLAUDE.md, 01-candidate-profile.md,
// 04-job-evaluation.md and search-queries.md, not pay_targets.json, so a figure a save replaced can stay behind there.
// JobSleuth keeps the figures each save replaced (pay_behind in db.ts), finds where they are still written, in Pay's
// own places (PROFILE_SECTION_PLACES.pay), and offers a My profile change run for Pay, whose request it writes itself.
// Nothing here writes the owner's files: an approved change is saved as every section's is (profileChange.ts).

type Figures = Partial<Record<PayKey, number | null>>;

/**
 * Each line of Pay's places, in the folder as it is now (readPlace), that holds one of these figures (payFigures):
 * its place, file, 1-based number and text, and which of the keys' figures it holds. The one scan of where old pay is.
 */
export function oldPayIn(folder: string, figures: Figures): { place: RulePlace; file: string; line: number; text: string; keys: PayKey[] }[] {
  return PROFILE_SECTION_PLACES.pay.flatMap((place) => {
    const found = readPlace(folder, place);
    if (!found) return [];
    const all = found.text.split("\n");
    return found.section.lines!.flatMap((line) => {
      const text = all[line - 1]!;
      const keys = PAY_KEYS.filter((key) => figures[key] != null && payFigures(text).includes(figures[key]!));
      return keys.length > 0 ? [{ place, file: RULE_PLACES[place].file, line, text, keys }] : [];
    });
  });
}

/**
 * Notes, once a pay save has written pay_targets.json, the figures the rules may still hold from before it: for each
 * key, the figure kept from an earlier save while the rules still write it, else the one this save replaced; and only
 * while it differs from the pay saved and the rules still write it. So 85 to 90 to 95, with the rules still at 85,
 * notes 85; and going back to 85 notes nothing. A figure Claude has settled (notedNow) is kept no longer. Each save
 * starts the offer again (not quiet); with nothing to note, there is no row.
 */
export function notePayChange(db: Database, folder: string, before: Pay, after: Pay, at = new Date()): void {
  const { row: stored } = notedNow(db);
  const still = (key: PayKey, was: number | null) => was !== null && was !== after[key] && oldPayIn(folder, { [key]: was }).length > 0;
  const kept = Object.fromEntries(PAY_KEYS.map((key) => [key, [stored?.[key] ?? null, before[key]].find((was) => still(key, was)) ?? null])) as Record<PayKey, number | null>;
  if (PAY_KEYS.every((key) => kept[key] === null)) return clearPayBehind(db);
  writePayBehind(db, { ...kept, savedAt: at.toISOString(), quiet: false });
}

/**
 * What the Pay section shows of the pay the rules still write, the one owner of it: each noted figure that differs
 * from pay_targets.json now and is still written in Pay's places, with every line holding one; quiet once the owner
 * chose Not now, there or on Claude's suggested change. Null when nothing is noted, pay isn't read, no figure is left,
 * or Claude has settled it (notedNow).
 */
export function payBehind(db: Database, folder: string, pay: PayRead): PayBehind | null {
  const { row, latest } = notedNow(db);
  if (row === null || pay.problem !== null) return null;
  const noted = PAY_KEYS.flatMap((key) => (row[key] !== null && row[key] !== pay[key] ? [{ key, was: row[key]!, now: pay[key]! }] : []));
  const lines = oldPayIn(folder, Object.fromEntries(noted.map(({ key, was }) => [key, was])));
  const figures = noted.filter(({ key }) => lines.some(({ keys }) => keys.includes(key)));
  if (figures.length === 0) return null;
  return { figures, lines: lines.map(({ keys: _, ...line }) => line), savedAt: row.savedAt, quiet: row.quiet || latest?.outcome === "declined" };
}

/**
 * The figures noted (pay_behind), and the latest Pay change run since their save; none noted once that run was
 * approved and saved, or found nothing to change: Claude has settled it, and a figure left is an example or someone
 * else's pay, never offered again.
 */
function notedNow(db: Database) {
  const row = readPayBehind(db);
  const latest = row && latestChange(db, "pay", row.savedAt);
  return { row: latest?.outcome === "saved" || latest?.outcome === "none" ? null : row, latest };
}

/** What each of pay_targets.json's keys is called in a Pay change run's request. */

const PAY_WORDS: Record<PayKey, string> = { floor: "minimum", target: "target", optimum: "ideal" };

/** A figure in thousands as the rule files write it, such as $90K or $1,200K. */
const figure = (thousands: number) => `$${thousands.toLocaleString("en-US")}K`;

/**
 * A Pay change run's request, JobSleuth's own words from the figures left behind: "My minimum pay is now $90K, not
 * $85K; my ideal pay is now $140K, not $125K." The run's request and what the review shows under "You asked".
 */
export function payRequest(figures: PayBehind["figures"]): string {
  const said = figures.map(({ key, was, now }) => `my ${PAY_WORDS[key]} pay is now ${figure(now)}, not ${figure(was)}`).join("; ");
  return `${said[0]!.toUpperCase()}${said.slice(1)}.`;

}
