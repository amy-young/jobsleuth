import { EXPORTER, type ProgramProblem } from "./claudeCommand";
import { capped, type ClaudeTrouble } from "./claudeStream";

// The words for every way a run or its snapshot refresh can fail, and only the words: where each cause is decided is
// named beside it. Each message has one shape: what happened, then what to do, then any text Claude Code or the
// exporter said, quoted and capped. None asks for, or offers to handle, a sign-in or trusting a folder: each says how
// the owner does it.

/** Why a run failed. Anything JobSleuth doesn't recognise is `failed`, never another cause. */
export type Trouble = ClaudeTrouble | "notInstalled" | "folderMissing" | "notJobSearch" | "failed";

/** The most of Claude Code's or the exporter's own text a message quotes. */
export const MAX_QUOTED = 300;

const said = (who: string, quoted = "") => {
  const words = capped(quoted, MAX_QUOTED);
  return words ? ` ${who} said: “${words}”` : "";
};

const TROUBLE: Record<Trouble, (path: string) => string> = {
  // claudeCommand.ts: CLAUDE_PATH, or `claude`, names no program.
  notInstalled: (path) => `Claude Code wasn't found (${path}). Install Claude Code, then start JobSleuth again from a new terminal, or set CLAUDE_PATH to its program and start JobSleuth again.`,
  // claudeStream.ts, from Claude Code's own report.
  signedOut: () => "Claude Code isn't signed in. Open a terminal, run claude, sign in with /login, then try again. JobSleuth never signs in for you.",
  // runs.ts jobSearchFolder.
  folderMissing: (path) => `The job-search folder wasn't found (${path}). Set JOB_SEARCH_DIR to your AI Job Search folder, then start JobSleuth again.`,
  notJobSearch: (path) =>
    `The job-search folder has no ${EXPORTER}, so it isn't an AI Job Search folder (${path}). Set JOB_SEARCH_DIR to the folder where you set up AI Job Search, then start JobSleuth again.`,
  // claudeStream.ts, from Claude Code's own report.
  limit: () => "Your Claude plan's usage limit has been reached. Try again once it resets.",
  failed: () =>
    "Claude Code ended before it finished. Try again. If it fails again, run claude in your job-search folder to see why; it also asks you to trust the folder if Claude Code hasn't been told to.",
};

/** Why a run failed, and what to do, with what Claude Code said last. */
export function troubleMessage(trouble: Trouble, { path = "", quoted = "" }: { path?: string; quoted?: string } = {}): string {
  return TROUBLE[trouble](path) + said("Claude Code", quoted);
}

/** Why Claude Code couldn't be started from what CLAUDE_PATH names. */
export function claudeProblem({ problem, name }: ProgramProblem): string {
  if (problem === "missing") return troubleMessage("notInstalled", { path: name });
  return `JobSleuth can't start Claude Code from a script file (${name}). Set CLAUDE_PATH to its program, then start JobSleuth again.`;
}

const EARLIER = "so the screens still show the earlier data";
const BY_HAND = `run python ${EXPORTER} in your job-search folder, then reload JobSleuth`;

/** Why the exporter's Python couldn't be started from what PYTHON_PATH names. */
export function pythonProblem({ problem, name }: ProgramProblem): string {
  const what = problem === "missing" ? `Python wasn't found (${name})` : `JobSleuth can't start Python from a script file (${name})`;
  return `${what}, ${EARLIER}. Set PYTHON_PATH to the Python that runs AI Job Search and start JobSleuth again, or ${BY_HAND}.`;
}

/** The exporter ended with an error. */
export const exportFailed = (quoted: string) => `Refreshing the snapshot failed, ${EARLIER}. To see why, ${BY_HAND}.${said("The exporter", quoted)}`;

/** The exporter ended well, but the snapshot it wrote can't be loaded, for the reason given. */
export const exportUnusable = (path: string, problem: string) => `The new snapshot can't be used (${path}), ${EARLIER}. To try again, ${BY_HAND}. ${problem}`;

export const EXPORT_STOPPED = "Stopped before the snapshot was refreshed, so the screens show the earlier data.";

/** The snapshot was exported, but JobSleuth reads another file. */
export const exportedElsewhere = (path: string, read: string) =>
  `The snapshot was exported to ${path}, but JobSleuth reads SNAPSHOT_PATH (${read}), so the screens won't show the new results. Unset SNAPSHOT_PATH and start JobSleuth again to read the exported file.`;
