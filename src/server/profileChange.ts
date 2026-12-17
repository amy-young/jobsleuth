import type { ChangeSet } from "../shared/run";
import { type FolderWrite, STALE, type WriteIo, writeFolderFiles } from "./folderWrites";
import { fold, placeEdits } from "./runPolicy";

// Saving a My profile change the owner approved: every edit Claude made in the run, held there and shown, made by
// JobSleuth in every file at once through the one writer (writeFolderFiles), or in none. Each edit is checked again
// against the file as it is now, by the same rule the policy held it by (placeEdits).

/** A file changed after Claude suggested the change: nothing is saved. */
export const CHANGED_SINCE = (file: string) => `${file} changed since Claude suggested this. Nothing was saved. Ask Claude again.`;
/** A held edit that no longer fits its place: nothing is saved. */
export const NO_LONGER_FITS = (file: string) => `Claude's change to ${file} no longer fits where it was. Nothing was saved. Ask Claude again.`;
/** A file with both kinds of line ending, whose other lines JobSleuth couldn't be sure of keeping exactly as they are. */
export const MIXED_ENDINGS = (file: string) => `${file} mixes Windows and other line endings, so JobSleuth can't change it safely. Nothing was saved.`;

/**
 * Makes every edit of an approved change set, each file once with its edits in the order held, against the version
 * each was held against; or why none was made, `stale` when a file changed since. Each file keeps its line endings:
 * all Windows ones, or none.
 */
export function saveChange(folder: string, change: Pick<ChangeSet, "edits">, io?: WriteIo): { written: true } | { problem: string; stale?: true } {
  const files = [...new Set(change.edits.map(({ file }) => file))];
  // A file whose edits were held against different versions changed while Claude worked.
  const moved = files.find((file) => new Set(change.edits.filter((edit) => edit.file === file).map(({ version }) => version)).size > 1);
  if (moved !== undefined) return { problem: CHANGED_SINCE(moved), stale: true };
  const writes: FolderWrite[] = files.map((file) => {
    const edits = change.edits.filter((edit) => edit.file === file);
    return {
      file,
      version: edits[0]!.version,
      edit: (raw) => {
        const crlf = raw.includes("\r\n");
        if (crlf && /(?:^|[^\r])\n/.test(raw)) return { problem: MIXED_ENDINGS(file) };
        const made = placeEdits(fold(raw), edits.map((edit) => ({ place: edit.place, was: fold(edit.old), will: fold(edit.new) })));
        if (made === null) return { problem: NO_LONGER_FITS(file) };
        return crlf ? made.text.replaceAll("\n", "\r\n") : made.text;
      },
    };
  });
  const saved = writeFolderFiles(folder, writes, io);
  if (!("stale" in saved)) return saved;
  const file = files.find((one) => saved.problem === STALE(one)) ?? files[0]!;
  return { problem: CHANGED_SINCE(file), stale: true };
}
