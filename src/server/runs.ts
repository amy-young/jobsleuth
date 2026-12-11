import { statSync } from "node:fs";
import { join, resolve } from "node:path";
import { isGoing, type Run, type RunAnswer, type RunType, RUN_TYPES } from "../shared/run";
import { claudeArgs, claudeProgram } from "./claudeCommand";
import { capped, claudeReader } from "./claudeStream";

// The one run: what is going on, starting it and stopping it. It lives here in the server, so the page can be
// reloaded or closed without touching it. Claude Code itself runs under a keeper (runKeeper.ts).

/** The command each run type gives Claude Code. */
const COMMANDS: Record<RunType, string> = { rank: "/rank" };

/**
 * JobSleuth's own folder, where a keeper starts. Never the job-search folder: Bun reads .env and bunfig.toml from
 * where it starts, so that folder could hand an API key to the run or have the keeper run code.
 */
const ROOT = join(import.meta.dir, "../..");
const KEEPER = join(import.meta.dir, "runKeeper.ts");

/** How long Stop waits for a keeper to end its run before ending the keeper. Stop has 10 seconds in all. */
const STOP_GRACE_MS = 8_000;
/** How long to wait for the last of the output once the keeper has gone. */
const DRAIN_MS = 1_000;
const MAX_PROBLEM = 300;

export interface Runs {
  answer(): RunAnswer;
  /** Starts a run; or says why it can't, when one is going already or runs are unavailable. */
  start(type: RunType): string | null;
  /** Asks the run to stop; false when none is going. */
  stop(): boolean;
  /** Stops any run and waits for it to end. */
  close(): Promise<void>;
}

export function createRuns(): Runs {
  let run: Run | null = null;
  let keeper: Keeper | null = null;
  let ended: Promise<void> = Promise.resolve();

  const unavailable = () => (process.env.JOB_SEARCH_DIR ? null : "Set JOB_SEARCH_DIR to your AI Job Search folder to use this.");

  function start(type: RunType): string | null {
    if (run && isGoing(run)) return `${RUN_TYPES[run.type].name} is running.`;
    const reason = unavailable();
    if (reason !== null) return reason;
    // From here on there is a run, so whatever goes wrong shows in the one place a run shows.
    const started: Run = {
      id: crypto.randomUUID(),
      type,
      status: "running",
      startedAt: new Date().toISOString(),
      endedAt: null,
      step: null,
      refused: [],
      summary: null,
      problem: null,
    };
    run = started;
    try {
      keeper = startKeeper(type);
      ended = follow(started, keeper);
    } catch (err) {
      finish(started, "failed", (err as Error).message);
    }
    return null;
  }

  function stop(): boolean {
    if (!run || !isGoing(run)) return false;
    run.status = "stopping";
    const stopping = keeper!;
    closeInput(stopping);
    const overdue = setTimeout(() => stopping.kill("SIGKILL"), STOP_GRACE_MS);
    void stopping.exited.then(() => clearTimeout(overdue));
    return true;
  }

  async function close(): Promise<void> {
    stop();
    await ended;
  }

  return { answer: () => ({ unavailable: unavailable(), run }), start, stop, close };
}

type Keeper = ReturnType<typeof startKeeper>;

/** Starts a keeper with the run's command. Throws an error whose message is fit to show when it can't. */
function startKeeper(type: RunType) {
  const folder = resolve(process.env.JOB_SEARCH_DIR!);
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`The job-search folder wasn't found (${folder}).`);
  const program = claudeProgram(process.env.CLAUDE_PATH);
  if (typeof program === "string") throw new Error(program);
  const keeper = Bun.spawn([process.execPath, KEEPER, folder, ...program, ...claudeArgs(type)], {
    cwd: ROOT,
    env: process.env,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    windowsHide: true,
  });
  // Left open: the keeper ends the run when this closes.
  keeper.stdin.write(`${COMMANDS[type]}\n`);
  keeper.stdin.flush();
  return keeper;
}

function closeInput(keeper: Keeper): void {
  void Promise.resolve(keeper.stdin.end()).catch(() => {}); // it had already gone
}

/** Keeps the run up to date from its keeper's output until the keeper has ended. */
async function follow(run: Run, keeper: Keeper): Promise<void> {
  const read = claudeReader();
  let result: { failed: boolean; text: string } | undefined;
  let lastError = "";

  const output = eachLine(keeper.stdout, (line) => {
    const progress = read(line);
    if (progress.step !== undefined) run.step = progress.step;
    if (progress.refused) run.refused.push(...progress.refused);
    if (progress.result) result = progress.result;
  });
  const errors = eachLine(keeper.stderr, (line) => {
    if (line.trim()) lastError = line;
  });

  await keeper.exited;
  await Promise.race([Promise.all([output, errors]), Bun.sleep(DRAIN_MS)]);

  if (result && !result.failed) run.summary = result.text || null;
  if (run.status === "stopping") {
    // A killed keeper takes its run with it on Windows (see processTree.ts); elsewhere it may have left some behind.
    if (keeper.signalCode === "SIGKILL" && process.platform !== "win32") {
      return finish(run, "failed", "JobSleuth couldn't confirm that everything Claude started has ended.");
    }
    return finish(run, "stopped");
  }
  if (result && !result.failed) return finish(run, "finished");
  finish(run, "failed", `Claude Code ended before it finished. ${capped(result?.text || lastError, MAX_PROBLEM)}`.trim());
}

function finish(run: Run, status: "finished" | "stopped" | "failed", problem: string | null = null): void {
  run.status = status;
  run.problem = problem;
  run.endedAt = new Date().toISOString();
}

async function eachLine(stream: ReadableStream<Uint8Array>, onLine: (line: string) => void): Promise<void> {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of stream) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
    rest = lines.pop()!;
    lines.forEach(onLine);
  }
  if (rest) onLine(rest);
}
