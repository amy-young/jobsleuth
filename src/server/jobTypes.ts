import { readFileSync, statSync } from "node:fs";
import { cleanLine, type JobType, MAX_FOCUS } from "../shared/run";
import { caseless, locate, SEARCH_QUERIES } from "./runPolicy";

// The owner's job types, which Find jobs' focus box offers by name. Read-only: nothing in this file writes, and it
// reads one file only, SEARCH_QUERIES inside the job-search folder. Changing job types stays in AI Job Search.

/** The largest search-queries.md read; a markdown file of job types is far smaller. */
const MAX_BYTES = 256 * 1024;

/** `### Priority <number>: <name>`, with an optional closing run of `#`. A heading without a number isn't a job type. */
const PRIORITY = /^###\s+Priority\s+(\d+)\s*:\s*(.*?)(?:\s+#+)?\s*$/i;
/** A name setup hasn't filled in yet, such as `[YOUR_PRIMARY_ROLE_TYPE]`. */
const PLACEHOLDER = /^\[[^\]]*\]$/;

/**
 * The job types in search-queries.md's text: the names of the `### Priority <number>:` headings under `## Query
 * Categories`, in the order of their numbers (file order on a tie). Each is cleaned as a typed focus is; an empty name
 * or a placeholder setup hasn't filled in is left out. A name longer than MAX_FOCUS (never cut) or repeating one
 * already sendable is kept, so it is counted, but can't be sent on its own: every focus offered is one POST /api/run
 * accepts.
 */
export function parseJobTypes(text: string): JobType[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const start = lines.findIndex((line) => /^##\s+Query Categories\s*$/i.test(line));
  if (start === -1) return [];
  const found: (JobType & { priority: number })[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,2}\s/.test(line)) break;
    const match = PRIORITY.exec(line);
    if (!match) continue;
    const name = cleanLine(match[2]!);
    if (!name || PLACEHOLDER.test(name)) continue;
    found.push({ priority: Number(match[1]), name, focus: name.length <= MAX_FOCUS });
  }
  // Array.prototype.sort is stable, so a tie keeps file order; then only the first of a name can be sent.
  const sent = new Set<string>();
  return found
    .sort((a, b) => a.priority - b.priority)
    .map(({ name, focus }) => {
      const first = focus && !sent.has(name);
      if (first) sent.add(name);
      return { name, focus: first };
    });
}

/**
 * The owner's job types, read now from SEARCH_QUERIES inside `folder`, the job-search folder; none for demo data
 * (null), a missing or unreadable file, or one that isn't really there (a link or junction on the way).
 */
export function readJobTypes(folder: string | null): JobType[] {
  if (folder === null) return [];
  // The guard is one comparison, as in checkDocument: the part inside the folder `locate` finds equals the path as
  // written only when no link or junction is on the way. Add no string checks beside it.
  const at = locate(SEARCH_QUERIES, folder, folder);
  if (!at || at.rel !== caseless(SEARCH_QUERIES)) return [];
  try {
    const stat = statSync(at.real, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.size > MAX_BYTES) return [];
    return parseJobTypes(readFileSync(at.real, "utf8"));
  } catch (err) {
    // The box then works as it does without job types, so a failed read is logged rather than shown.
    console.error(`JobSleuth couldn't read your job types (${at.real}):`, err);
    return [];
  }
}
