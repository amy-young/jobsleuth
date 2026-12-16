import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Closing, Snapshot, StaleAfter } from "../shared/snapshot";
import { PAY_VERDICTS } from "./pay";
import { reportFor } from "./reportText";

// Shared by the screen tests only; nothing in the app imports this.

/** The threshold the server answers when STALE_AFTER_DAYS is unset. */
export const staleAfter: StaleAfter = { days: 14, invalid: null };

export const fixture = (name: string) =>
  JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures", name), "utf8")) as Snapshot;

/**
 * A raw verdict code is on screen when it is a whole text node, the label after a pay chip's "·", or anywhere at all
 * when it has an underscore. Plain words such as "floor" may still appear in prose.
 */
export const showsRawCode = (html: string) =>
  [...Object.keys(PAY_VERDICTS), "PASS", "FLAG"].some(
    (code) => html.includes(`>${code}<`) || html.includes(`· ${code}`) || (code.includes("_") && html.includes(code)),
  );

/** The snapshot with these closingSoon items and, when given, this closing window. */
export const withClosing = (
  snapshot: Snapshot,
  items: Closing[],
  closingWindowDays = snapshot.thresholds.closingWindowDays,
): Snapshot => ({
  ...snapshot,
  thresholds: { ...snapshot.thresholds, closingWindowDays },
  closingSoon: { ...snapshot.closingSoon, items },
});

/**
 * A word, opening a research company's name, that is also in a job's and an application's company and opens no
 * report: what the keyword search finds under every kind.
 */
export function sharedWord(s: Snapshot): string {
  const word = s.research
    .map((c) => c.company.split(" ")[0]!.toLowerCase())
    .find(
      (w) =>
        reportFor(w) === null &&
        s.jobs.some((j) => j.company.toLowerCase().includes(w)) &&
        s.applications.some((a) => a.company.toLowerCase().includes(w)),
    );
  if (word === undefined) throw new Error("no research company's first word is also in a job and an application");
  return word;
}

/** A token found nowhere in the snapshot, and so in no report's keywords either. */
export function absentWord(s: Snapshot): string {
  const json = JSON.stringify(s).toLowerCase();
  const word = `zzqx${json.length}`;
  if (json.includes(word) || reportFor(word) !== null) throw new Error(`${word} is in the snapshot`);
  return word;
}

/**
 * The fit verdict AI Job Search gives a score (75, 60, 45 and 30 start Strong, Good, Moderate and Weak Fit), so a test
 * job built from a score reads as a real one does.
 */
export const verdictFor = (score: number | null): string | null =>
  score === null ? null : score >= 75 ? "Strong Fit" : score >= 60 ? "Good Fit" : score >= 45 ? "Moderate Fit" : score >= 30 ? "Weak Fit" : "Poor Fit";
