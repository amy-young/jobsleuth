import { cleanLine, type JobType, MAX_FOCUS } from "../shared/run";
import { readFolderFile, SEARCH_QUERIES } from "./runPolicy";

// The owner's job types, which Find jobs' focus box and My profile's career areas show by name. Read-only: nothing in
// this file writes, and it reads one file only, SEARCH_QUERIES inside the job-search folder.

/** `### Priority <number>: <name>`, with an optional closing run of `#`. A heading without a number isn't a job type. */
const PRIORITY = /^###\s+Priority\s+(\d+)\s*:\s*(.*?)(?:\s+#+)?\s*$/i;
/** The text of the `##` heading the job types are under. */
export const QUERY_CATEGORIES = /^query categories$/i;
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
  const start = lines.findIndex((line) => QUERY_CATEGORIES.test(/^##\s+(.*)$/.exec(line)?.[1]!.trim() ?? ""));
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
  // The box then works as it does without job types, so a file that can't be read gives none (a failed read is logged).
  const read = readFolderFile(folder, SEARCH_QUERIES);
  return "problem" in read ? [] : parseJobTypes(read.text);
}
