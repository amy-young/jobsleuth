import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { PAY_TARGETS } from "../shared/profile";
import { dataDir } from "./db";
import { APPROVED_CHANGES, readFolderRaw, SEARCH_QUERIES } from "./runPolicy";

// The only function that writes into the job-search folder (engineering.md, "Writing job-search files"). Each form
// save names its file in WRITABLE_FILES and brings its own edit, which owns what in the file it changes (paySave.ts,
// avoidLists.ts), and an approved My profile change brings one for each file it changes (profileChange.ts); none
// writes another way.

/**
 * The files JobSleuth itself may change, each at its place in the job-search folder, as written here: pay, the search
 * rules whose two avoid lists My profile changes, and the files an approved My profile change changes, only inside
 * their places (APPROVED_CHANGES' change: search-queries.md again, 04-job-evaluation.md, CLAUDE.md and the three
 * professional profile files).
 */
export const WRITABLE_FILES: readonly string[] = [...new Set([PAY_TARGETS, SEARCH_QUERIES, ...APPROVED_CHANGES.change])];

/** Where the dated copies go, inside JobSleuth's own data folder. */
export const BACKUPS = "backups";

/** The file changed since the page read it; the form that saves it says what to do next. */
export const STALE = (file: string) => `${file} changed since you opened this page.`;
const NOT_WRITTEN = (file: string) => `JobSleuth couldn't save ${file}. It is as it was.`;
/**
 * Several files, one of which couldn't be saved: those already replaced were put back (`back`), or couldn't be
 * (`lost`, each with its dated copy), and the rest never changed.
 */
const NONE_WRITTEN = (file: string, back: string[], lost: string[]) =>
  [
    `JobSleuth couldn't save ${file}, so it saved none of the files.`,
    back.length > 0 && `${and(back)} ${back.length === 1 ? "was put back as it was" : "were put back as they were"}.`,
    ...lost,
    back.length + lost.length === 0 && "They are as they were.",
  ]
    .filter(Boolean)
    .join(" ");
const NOT_PUT_BACK = (file: string, copy: string) => `JobSleuth couldn't put ${file} back as it was: its copy from before is ${copy}.`;
const and = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** The file system calls a write makes, so a test can make one fail. */
export interface WriteIo {
  copyFileSync: typeof copyFileSync;
  writeFileSync: typeof writeFileSync;
  renameSync: typeof renameSync;
}
const FS: WriteIo = { copyFileSync, writeFileSync, renameSync };

/** One file to change: `edit` gets its raw text and gives the whole new text, or why not. */
export interface FolderWrite {
  file: string;
  version: string;
  edit: (raw: string) => string | { problem: string };
}

/** Changes one of WRITABLE_FILES: writeFolderFiles, for one file. */
export function writeFolderFile(folder: string, file: string, version: string, edit: FolderWrite["edit"], io: WriteIo = FS): { written: true } | { problem: string; stale?: true } {
  return writeFolderFiles(folder, [{ file, version, edit }], io);
}

/**
 * Changes some of WRITABLE_FILES in `folder`, all of them or none: each only when it is there, really inside the folder
 * (readFolderRaw's guard), and still its `version`; any that isn't means none is written. Before any change, a dated
 * copy of each file as it was goes to `backups/` in JobSleuth's data folder, named by the time and the file's path with
 * `-` for each `/`. Each new text goes to a temporary file beside its file; all are checked again, then each replaces
 * its file in turn. A file that can't be replaced leaves the files before it put back from the text read at the start,
 * and the rest untouched, and says so. Never creates a file.
 */
export function writeFolderFiles(folder: string, writes: FolderWrite[], io: WriteIo = FS): { written: true } | { problem: string; stale?: true } {
  const files = writes.map(({ file }) => file);
  const read: { real: string; raw: string; version: string }[] = [];
  for (const { file, version } of writes) {
    if (!WRITABLE_FILES.includes(file) || files.indexOf(file) !== files.lastIndexOf(file)) return { problem: `JobSleuth doesn't change ${file}.` };
    const now = readFolderRaw(folder, file);
    if ("problem" in now) return { problem: `JobSleuth couldn't read ${file} as a regular file in your job-search folder.` };
    if (now.version !== version) return { problem: STALE(file), stale: true };
    read.push(now);
  }
  const texts: string[] = [];
  for (const [i, { edit }] of writes.entries()) {
    const next = edit(read[i]!.raw);
    if (typeof next !== "string") return next;
    texts.push(next);
  }
  const temp = (real: string) => join(dirname(real), `.${basename(real)}.jobsleuth-${randomUUID()}.tmp`);
  const temps = read.map(({ real }) => temp(real));
  const clean = () => {
    for (const path of temps) {
      try {
        rmSync(path, { force: true });
      } catch {
        // Left behind; the files themselves are as the answer says.
      }
    }
  };
  const backups = join(dataDir(), BACKUPS);
  // No colons in the name, which Windows doesn't allow, and no folders: the copy is straight inside backups/.
  const stamp = new Date().toISOString().replaceAll(":", "-");
  const copies = files.map((file) => join(backups, `${stamp}-${file.replaceAll("/", "-")}`));
  let at = 0;
  try {
    mkdirSync(backups, { recursive: true });
    for (; at < writes.length; at++) io.copyFileSync(read[at]!.real, copies[at]!);
    for (at = 0; at < writes.length; at++) io.writeFileSync(temps[at]!, texts[at]!, { encoding: "utf8", flag: "wx" });
  } catch (err) {
    console.error(`JobSleuth couldn't save ${read[at]?.real}:`, err);
    clean();
    return { problem: writes.length === 1 ? NOT_WRITTEN(files[0]!) : NONE_WRITTEN(files[at] ?? files[0]!, [], []) };
  }
  // Checked again just before the files are replaced: the same files, as they were.
  for (const [i, { file, version }] of writes.entries()) {
    const now = readFolderRaw(folder, file);
    if ("problem" in now || now.real !== read[i]!.real || now.version !== version) {
      clean();
      return { problem: STALE(file), stale: true };
    }
  }
  for (at = 0; at < writes.length; at++) {
    try {
      io.renameSync(temps[at]!, read[at]!.real);
    } catch (err) {
      console.error(`JobSleuth couldn't save ${read[at]!.real}:`, err);
      clean();
      if (writes.length === 1) return { problem: NOT_WRITTEN(files[0]!) };
      const failed = putBack(read.slice(0, at), io);
      const back = files.slice(0, at).filter((_, i) => !failed.includes(i));
      return { problem: NONE_WRITTEN(files[at]!, back, failed.map((i) => NOT_PUT_BACK(files[i]!, copies[i]!))) };
    }
  }
  return { written: true };
}

/** Puts files back as they were read, each through a temporary file beside it; gives the index of each that couldn't be. */
function putBack(files: { real: string; raw: string }[], io: WriteIo): number[] {
  return files.flatMap(({ real, raw }, i) => {
    const path = join(dirname(real), `.${basename(real)}.jobsleuth-${randomUUID()}.tmp`);
    try {
      io.writeFileSync(path, raw, { encoding: "utf8", flag: "wx" });
      io.renameSync(path, real);
      return [];
    } catch (err) {
      console.error(`JobSleuth couldn't put ${real} back:`, err);
      try {
        rmSync(path, { force: true });
      } catch {
        // Left behind beside the file.
      }
      return [i];
    }
  });
}
