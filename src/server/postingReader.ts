import { statSync } from "node:fs";
import type { CheckResult } from "../shared/closedCheck";
import { postingLink } from "../shared/safeLink";
import type { Job } from "../shared/snapshot";
import { pythonProgram } from "./claudeCommand";
import { DRAIN_MS, eachLine, endKeeper, PIPE, startKeeper } from "./keeper";
import { localLink } from "./localLink";
import { BUN_IN_FOLDER } from "./permissionPrompt";
import { locate, READ_POSTING } from "./runPolicy";

// Reading one posting without Claude: AI Job Search's own posting reader, its portal CLI's `detail` piped into its
// posting guard, in exactly the form runPolicy.ts's READ_POSTING lets a run start unasked, started under a keeper
// (keeper.ts) from a list of arguments, never through a shell. Only a job from the snapshot is read, at the link the
// snapshot gives. This is the one reader of the CLI's and the guard's output, as claudeStream.ts is of Claude's.

/** What reading a posting came to. */
export type PostingRead =
  /** The guard's verdict line, its findings and the posting's cleaned text. */
  | { kind: "read"; verdict: string; findings: unknown; text: string }
  /**
   * The CLI's error code and message (`NOT_FOUND`, `DETAIL_FAILED`...), or JobSleuth's own: TIMEOUT, STOPPED, NO_TEXT,
   * and LOCAL for a link to this computer or the home network (localLink.ts), which is never read.
   */
  | { kind: "failed"; code: string; message: string }
  /** The site asked for fewer requests. */
  | { kind: "slowDown" }
  /** Nothing was started: the job has no reader JobSleuth can use, for this reason. */
  | { kind: "noReader"; reason: string };

/** How long one read may take before it is ended. */
const READ_TIMEOUT_MS = 60_000;
/** A site asking to slow down, as the CLI words it once its own retries have run out: "... 429 Too Many Requests". */
const SLOW_DOWN = /\b429\b/;
const TEXT = "--- text ---";
const FINDINGS = "--- findings ---";
/** A portal is the name of one folder under .agents/skills, nothing more. */
const PORTAL = /^[^/\\]+$/;

/** READ_POSTING's two programs, as words, with the portal and link left to fill in. */
const [FETCHING, GUARDING] = READ_POSTING.split(" | ").map((part) => part.split(" ")) as [string[], string[]];

/**
 * The keeper's arguments that read this job's posting in the folder, the command a run would type for the same read,
 * and the link it reads; or why there is none: no portal, no CLI for it in the folder, no posting link, or no Python.
 */
export function readerArgs(folder: string, job: Job): { argv: string[]; command: string; url: string } | { reason: string } {
  const portal = job.portal ?? "";
  if (!PORTAL.test(portal) || portal === "." || portal === "..") return { reason: "This job doesn't say which AI Job Search reader it came from." };
  const posting = postingLink(job.url);
  if ("problem" in posting) return { reason: "This job has no posting link JobSleuth can use." };
  const fill = (word: string) => word.replace("<portal>", portal).replace("<url>", posting.url);
  const cli = fill(FETCHING.find((word) => word.includes("<portal>"))!);
  const place = locate(cli, folder, folder);
  if (!place || !statSync(place.real, { throwIfNoEntry: false })?.isFile()) return { reason: `There is no ${cli} in your AI Job Search folder.` };
  const python = pythonProgram(process.env.PYTHON_PATH);
  if (!Array.isArray(python)) return { reason: `Python wasn't found (${python.name}).` };
  const [, ...fetchArgs] = FETCHING.map(fill);
  const [, ...guardArgs] = GUARDING;
  return {
    argv: [process.execPath, ...BUN_IN_FOLDER, ...fetchArgs, PIPE, ...python, ...guardArgs],
    command: [FETCHING.map((word) => (word === "<url>" ? `'${posting.url}'` : fill(word))), GUARDING].map((words) => words.join(" ")).join(" | "),
    url: posting.url,
  };
}

/**
 * Reads this job's posting in the folder. A timeout, or `signal` aborting, ends the reader and everything it started.
 * Only the CLI's own error lines on standard error count, so nothing else a program prints there is taken as one.
 */
export async function readPosting(folder: string, job: Job, { timeoutMs = READ_TIMEOUT_MS, signal }: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<PostingRead> {
  const args = readerArgs(folder, job);
  if ("reason" in args) return { kind: "noReader", reason: args.reason };
  if (signal?.aborted) return stopped();
  const local = await localLink(args.url);
  if (local !== null) return { kind: "failed", code: "LOCAL", message: local };
  if (signal?.aborted) return stopped();
  const keeper = startKeeper(folder, args.argv, "", process.env);
  const out: string[] = [];
  const errors: { error: string; code: string }[] = [];
  const output = Promise.all([
    eachLine(keeper.stdout, (line) => out.push(line.replace(/\r$/, ""))),
    eachLine(keeper.stderr, (line) => {
      const error = cliError(line);
      if (error) errors.push(error);
    }),
  ]);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    endKeeper(keeper);
  }, timeoutMs);
  const abort = () => endKeeper(keeper);
  signal?.addEventListener("abort", abort, { once: true });
  await keeper.exited;
  clearTimeout(timer);
  signal?.removeEventListener("abort", abort);
  await Promise.race([output, Bun.sleep(DRAIN_MS)]);

  if (signal?.aborted) return stopped();
  if (timedOut) return { kind: "failed", code: "TIMEOUT", message: `The posting didn't load within ${Math.round(timeoutMs / 1000)} seconds.` };
  const error = errors[0];
  if (error) return SLOW_DOWN.test(error.error) ? { kind: "slowDown" } : { kind: "failed", code: error.code, message: error.error };
  return guarded(out) ?? { kind: "failed", code: "NO_TEXT", message: "The posting reader gave no text." };
}

const stopped = (): PostingRead => ({ kind: "failed", code: "STOPPED", message: "Stopped before the posting was read." });

/** The CLI's error, one JSON line `{"error": ..., "code": ...}`, or null for any other line. */
function cliError(line: string): { error: string; code: string } | null {
  try {
    const parsed = JSON.parse(line) as unknown;
    if (typeof parsed !== "object" || parsed === null) return null;
    const { error, code } = parsed as Record<string, unknown>;
    return typeof error === "string" && typeof code === "string" ? { error, code } : null;
  } catch {
    return null;
  }
}

/** The guard's output: its verdict, then `--- findings ---` and JSON, then `--- text ---` and the text. Null without the text. */
function guarded(lines: string[]): PostingRead | null {
  const at = lines.indexOf(TEXT);
  if (at === -1) return null;
  const findingsAt = lines.indexOf(FINDINGS);
  const verdictEnd = findingsAt === -1 || findingsAt > at ? at : findingsAt;
  let findings: unknown = null;
  if (verdictEnd === findingsAt) {
    try {
      findings = JSON.parse(lines.slice(findingsAt + 1, at).join("\n"));
    } catch {
      findings = null;
    }
  }
  return { kind: "read", verdict: lines.slice(0, verdictEnd).join("\n").trim(), findings, text: lines.slice(at + 1).join("\n") };
}

/**
 * The posting reader's own words, on a line by themselves, for a page it found no description on: a sign-in page or
 * an empty one, which a reader can print with a made-up title and `Status: ACTIVE` and exit 0.
 */
const NO_DESCRIPTION = "(no description)";

/**
 * Whether a read is a posting that was read: the guard gave its verdict on the posting's text, and that text has a
 * description, not the reader's NO_DESCRIPTION placeholder. The one place that decides, for both checks: what wasn't
 * read is never open and never clear.
 */
export const postingWasRead = (read: PostingRead): read is Extract<PostingRead, { kind: "read" }> =>
  read.kind === "read" && !read.text.split("\n").some((line) => line.trim() === NO_DESCRIPTION);

/** The posting's state as the CLI's plain text gives it, on its first `Status: ` line; null when it gives none. */
export function postingStatus(text: string): string | null {
  const line = text.split("\n").find((l) => l.startsWith("Status: "));
  return line === undefined ? null : line.slice("Status: ".length).trim();
}

/**
 * What a read means for Check for closed jobs. The one place that does: only a posting that says itself it has closed
 * is closed, even with no description. A missing page, a sign-in page, an error, a timeout or a slow-down never is,
 * and a posting that wasn't read (postingWasRead) is never open or silent. A posting read whole with no
 * Status line is on a site whose reader doesn't say (freehire, company boards): silent, not couldn't be checked.
 */
export function closedOutcome(read: PostingRead): CheckResult {
  if (read.kind !== "read") return "unchecked";
  const status = postingStatus(read.text);
  if (status === "CLOSED / EXPIRED") return "closed"; // LinkedIn's closed banner
  if (!postingWasRead(read)) return "unchecked";
  switch (status) {
    case "ACTIVE":
      return "open";
    case "LIKELY CLOSED (no Apply button)":
      // The owner's decision (#168, 2026-12-15, "banner-only"): a missing Apply button alone doesn't hide a job. It
      // stays on the list and counts as couldn't be checked, so the owner knows to look.
      return "unchecked";
    case null:
      return "silent";
    default:
      // UNKNOWN (no job top card), a sign-in or not-a-posting page; anything else.
      return "unchecked";
  }
}
