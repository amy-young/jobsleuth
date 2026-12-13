import { closeSync, openSync, readSync, statSync } from "node:fs";
import { basename } from "node:path";
import { DOCUMENT_KINDS, type DocumentKind } from "../shared/documents";
import type { Snapshot } from "../shared/snapshot";
import { caseless, locate } from "./runPolicy";

// Which file an application's document is, and whether JobSleuth may open it. The browser names only the application
// and the kind; the path comes from the snapshot, and nothing is opened before it passes the check here. Read-only:
// nothing in this file writes.

export type Found = { ok: true; real: string; name: string } | { ok: false; status: 403 | 404 | 500; problem: string };

/** The longest snapshot path a message quotes. */
const MAX_SHOWN = 200;
const PDF_MAGIC = "%PDF-";

/**
 * The real path of one application's document inside `folder`, the job-search folder, or why it can't be opened: the
 * application or document isn't listed (404), the file isn't there (404), or it isn't a PDF really inside that kind's
 * folder (403).
 */
export function findDocument(snapshot: Snapshot, id: string, kind: DocumentKind, folder: string): Found {
  // The first one: a broken snapshot may repeat an id.
  const application = snapshot.applications.find((app) => app.id === id);
  if (!application) return { ok: false, status: 404, problem: "That application isn't in the snapshot." };
  const { label, folder: kindFolder } = DOCUMENT_KINDS[kind];
  const path = application[kind]?.path;
  if (path === undefined) return { ok: false, status: 404, problem: `This application has no ${label} listed.` };

  const shown = path.length > MAX_SHOWN ? `${path.slice(0, MAX_SHOWN)}…` : path;
  const refused: Found = {
    ok: false,
    status: 403,
    problem: `JobSleuth opens only PDF files inside your job-search folder's cv and cover_letters folders, so it won't open the ${label} this application lists (${shown}).`,
  };

  // The guard is one comparison. `locate` follows the path as the system does, so the part inside the folder it finds
  // equals the path as written only when nothing in it reads differently: no `..`, `.` or empty parts, backslashes, full
  // paths, drives, `\\?\`, `:stream`, trailing dots or spaces, short names, and no link or junction anywhere on the way
  // (even one pointing back inside). Add no string checks beside it; they would drift from what the system does.
  const at = locate(path, folder, folder);
  if (!at || at.rel !== caseless(path) || !at.rel.startsWith(caseless(`${kindFolder}/`)) || !at.rel.endsWith(".pdf")) return refused;

  // `locate` gives the path itself for something that isn't there, so a missing file passed the check above.
  let start: string;
  try {
    const stat = statSync(at.real, { throwIfNoEntry: false });
    if (!stat) return { ok: false, status: 404, problem: `The ${label} this application lists isn't in your job-search folder (${shown}).` };
    if (!stat.isFile()) return refused;
    start = readStart(at.real, PDF_MAGIC.length);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? (err as Error).message;
    return { ok: false, status: 500, problem: `The ${label} this application lists couldn't be read (${code}): ${shown}.` };
  }
  if (start !== PDF_MAGIC) return { ok: false, status: 403, problem: `The ${label} this application lists isn't a PDF, so JobSleuth won't open it (${shown}).` };
  return { ok: true, real: at.real, name: basename(at.real) };
}

/** The first bytes of a file, as Latin-1 text. */
function readStart(path: string, length: number): string {
  const fd = openSync(path, "r");
  try {
    const buffer = Buffer.alloc(length);
    return buffer.toString("latin1", 0, readSync(fd, buffer, 0, length, 0));
  } finally {
    closeSync(fd);
  }
}
