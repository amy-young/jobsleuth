import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Snapshot, StaleAfter } from "../shared/snapshot";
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
