import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Closing, Snapshot, StaleAfter } from "../shared/snapshot";
import { PAY_VERDICTS } from "./pay";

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

/** A fictional tracker item whose applicationId matches no application in the fixtures. */
export const orphan: Closing = {
  deadline: "2026-11-25",
  days: 5,
  where: "tracker",
  applicationId: "a000000000000",
  jobId: null,
  company: "Tidewater Analytics",
  title: "Research Operations Lead",
  url: null,
  status: "Applied",
  score: null,
};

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
