import { type JobType, MAX_FOCUS } from "../shared/run";
import { careerArea, findPlace, fold, readFolderFile, SEARCH_QUERIES } from "./runPolicy";

// The owner's job types, which Find jobs' focus box and My profile's career areas show by name. Read-only: nothing in
// this file writes, and it reads one file only, SEARCH_QUERIES inside the job-search folder.

/**
 * The job types in search-queries.md's text: the career areas (careerArea: cleaned names, none empty or a placeholder)
 * in their place, the `## Query Categories` section (RULE_PLACES' careerAreas, which a My profile change run may
 * change), in the order of their numbers (file order on a tie); none when that section isn't there once. A name longer
 * than MAX_FOCUS (never cut) or repeating one already sendable is kept, so it is counted, but can't be sent on its own:
 * every focus offered is one POST /api/run accepts.
 */
export function parseJobTypes(text: string): JobType[] {
  const folded = fold(text);
  const section = findPlace(folded, "careerAreas");
  if (!section) return [];
  const found: (JobType & { priority: number })[] = [];
  for (const line of folded.slice(section.bodyStart, section.end).split("\n")) {
    const area = careerArea(line);
    if (area) found.push({ ...area, focus: area.name.length <= MAX_FOCUS });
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
