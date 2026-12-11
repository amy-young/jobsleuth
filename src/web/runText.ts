import { isGoing, type Run, type RunAnswer, RUN_TYPES } from "../shared/run";

// The words about a run.

const STATUS_TEXT: Record<Run["status"], string> = {
  running: "Running",
  stopping: "Stopping…",
  finished: "Finished",
  stopped: "Stopped",
  failed: "Failed",
};

export const runName = (run: Run) => RUN_TYPES[run.type].name;
export const statusText = (run: Run) => STATUS_TEXT[run.status];

/** How long the run has taken: up to now while it goes, in all once it has ended. "42s", "3m 05s", "1h 02m". */
export function elapsedText(run: Run, now: Date): string {
  const end = run.endedAt === null ? now.getTime() : Date.parse(run.endedAt);
  const seconds = Math.max(0, Math.floor((end - Date.parse(run.startedAt)) / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${two(seconds % 60)}s`;
  return `${Math.floor(seconds / 3600)}h ${two(Math.floor(seconds / 60) % 60)}m`;
}

export const stepText = (run: Run) => run.step ?? "Starting Claude Code…";

/** What a screen reader is told as a run goes on. Never the time, which would be read out every second. */
export function announcement(run: Run | null): string {
  if (!run) return "";
  if (run.status === "running") return `${runName(run)}: ${stepText(run)}`;
  return [`${runName(run)}: ${statusText(run)}`, run.problem].filter(Boolean).join(". ");
}

/** Why a run button is off, or null when it is on. The one place that decides. */
export function runButtonReason(answer: RunAnswer | null, offline: boolean): string | null {
  if (!answer) return offline ? "JobSleuth isn't answering." : "Checking…";
  if (answer.run && isGoing(answer.run)) return `${runName(answer.run)} is running.`;
  return answer.unavailable;
}
