import type { Database } from "bun:sqlite";
import { NOT_FOR_ME_WHYS } from "../shared/hidden";
import { RULE_PLACE_KEYS } from "../shared/run";
import { hiddenRows } from "./db";
import { readPlace, RULE_PLACES } from "./runPolicy";
import { jobSearchDir, loadSnapshot } from "./snapshot";

// What a Remember run starts with: one line of JobSleuth's own words, then the job the owner marked Not for me, what
// they said didn't work, and the search rules' places as they are now, all as JSON data. Read-only: nothing here writes.

/** The longest of the job's own strings sent; a posting's title or location is far shorter. */
const MAX_JOB_TEXT = 300;

export const SAY_WHY_FIRST = "Say what didn't work first.";

/**
 * The first line a Remember run for this hidden job gives Claude Code, or why there is none: the job must be hidden
 * as Not for me with what didn't work said, and in the snapshot file. JSON.stringify writes line breaks as escapes, so
 * the data stays on the one line the keeper passes on, after words that are never a slash command.
 */
export function rememberInput(db: Database, jobId: string): { input: string } | { problem: string } {
  const row = hiddenRows(db).find((hidden) => hidden.jobId === jobId);
  if (row?.reason !== "not_for_me" || !row.why) return { problem: SAY_WHY_FIRST };
  const folder = jobSearchDir();
  if (folder === null) return { problem: "Set JOB_SEARCH_DIR to your AI Job Search folder to use this." };
  const answer = loadSnapshot();
  if ("problem" in answer) return { problem: answer.problem };
  // The snapshot file still lists a hidden job; only what the page is answered leaves it out.
  const job = answer.snapshot.jobs.find(({ id }) => id === jobId);
  if (!job) return { problem: "That job isn't in the snapshot." };
  const cut = (text: string | null | undefined) => (typeof text === "string" ? text.slice(0, MAX_JOB_TEXT) : null);
  const places = RULE_PLACE_KEYS.map((place) => {
    const { file } = RULE_PLACES[place];
    const found = readPlace(folder, place);
    if (!found) return { place, file, found: false };
    const { text, section } = found;
    return { place, file, found: true, offset: section.firstLine, limit: section.lastLine - section.firstLine + 1, text: text.slice(section.headingStart, section.end) };
  });
  const data = {
    job: { company: cut(job.company), title: cut(job.title), location: cut(job.location), workArrangement: job.workArrangement ?? null, officeDays: job.officeDays ?? null },
    reason: { choice: row.why.choice === null ? null : NOT_FOR_ME_WHYS[row.why.choice], words: row.why.words },
    places,
  };
  return { input: `JobSleuth asks what to remember from a job the owner marked Not for me. Data: ${JSON.stringify(data)}` };
}
