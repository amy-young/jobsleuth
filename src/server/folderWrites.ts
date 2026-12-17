import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { PAY_TARGETS } from "../shared/profile";
import { dataDir } from "./db";
import { readFolderRaw, SEARCH_QUERIES } from "./runPolicy";

// The only function that writes into the job-search folder (engineering.md, "Writing job-search files"). Each form
// save names its file in WRITABLE_FILES and brings its own edit, which owns what in the file it changes (paySave.ts,
// avoidLists.ts); none writes another way.

/**
 * The files JobSleuth itself may change, each at its place in the job-search folder, as written here: pay, and the
 * search rules whose two avoid lists My profile changes.
 */
export const WRITABLE_FILES: readonly string[] = [PAY_TARGETS, SEARCH_QUERIES];

/** Where the dated copies go, inside JobSleuth's own data folder. */
export const BACKUPS = "backups";

/** The file changed since the page read it; the form that saves it says what to do next. */
export const STALE = (file: string) => `${file} changed since you opened this page.`;
const NOT_WRITTEN = (file: string) => `JobSleuth couldn't save ${file}. It is as it was.`;

/** The file system calls a write makes, so a test can make one fail. */
export interface WriteIo {
  copyFileSync: typeof copyFileSync;
  writeFileSync: typeof writeFileSync;
  renameSync: typeof renameSync;
}
const FS: WriteIo = { copyFileSync, writeFileSync, renameSync };

/**
 * Changes one of WRITABLE_FILES in `folder`, only when it is there, really inside the folder (readFolderRaw's guard),
 * and still the `version` the page read: `edit` gets its raw text and gives the whole new text, or why not. Before the
 * change, a dated copy of the file as it was goes to `backups/` in JobSleuth's data folder, named by the time and the
 * file's path with `-` for each `/`. The new text goes to a
 * temporary file beside it, which then replaces it, so a failed write leaves the file whole. Never creates a file.
 */
export function writeFolderFile(
  folder: string,
  file: string,
  version: string,
  edit: (raw: string) => string | { problem: string },
  io: WriteIo = FS,
): { written: true } | { problem: string; stale?: true } {
  if (!WRITABLE_FILES.includes(file)) return { problem: `JobSleuth doesn't change ${file}.` };
  const read = readFolderRaw(folder, file);
  if ("problem" in read) return { problem: `JobSleuth couldn't read ${file} as a regular file in your job-search folder.` };
  if (read.version !== version) return { problem: STALE(file), stale: true };
  const next = edit(read.raw);
  if (typeof next !== "string") return next;
  const temp = join(dirname(read.real), `.${basename(read.real)}.jobsleuth-${randomUUID()}.tmp`);
  try {
    const backups = join(dataDir(), BACKUPS);
    mkdirSync(backups, { recursive: true });
    // No colons in the name, which Windows doesn't allow, and no folders: the copy is straight inside backups/.
    io.copyFileSync(read.real, join(backups, `${new Date().toISOString().replaceAll(":", "-")}-${file.replaceAll("/", "-")}`));
    io.writeFileSync(temp, next, { encoding: "utf8", flag: "wx" });
    // Checked again just before the file is replaced: the same file, as it was.
    const now = readFolderRaw(folder, file);
    if ("problem" in now || now.real !== read.real || now.version !== version) {
      rmSync(temp, { force: true });
      return { problem: STALE(file), stale: true };
    }
    io.renameSync(temp, read.real);
    return { written: true };
  } catch (err) {
    console.error(`JobSleuth couldn't save ${read.real}:`, err);
    try {
      rmSync(temp, { force: true });
    } catch {
      // Left behind; the file itself is as it was.
    }
    return { problem: NOT_WRITTEN(file) };
  }
}
