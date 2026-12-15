import { join } from "node:path";

// Starting a keeper (runKeeper.ts) and ending it: how the server runs every program it starts in the job-search folder,
// Claude Code and the exporter for a run (runs.ts), and the posting reader (postingReader.ts).

/**
 * JobSleuth's own folder, where a keeper starts. Never the job-search folder: Bun reads .env and bunfig.toml from
 * where it starts, so that folder could hand an API key to the run or have the keeper run code.
 */
const ROOT = join(import.meta.dir, "../..");
const KEEPER = join(import.meta.dir, "runKeeper.ts");

/**
 * Between two programs in a keeper's argument list: the first one's output is the second one's input, as a shell's `|`
 * would make it, without a shell. Only the server writes it.
 */
export const PIPE = "--jobsleuth-pipe--";

/** How long Stop waits for a keeper to end its program before ending the keeper. Stop has 10 seconds in all. */
const STOP_GRACE_MS = 8_000;
/** How long to wait for the last of the output once the keeper has gone. */
export const DRAIN_MS = 1_000;

export type Keeper = ReturnType<typeof startKeeper>;

/**
 * Starts a keeper that starts this program in the folder, with `input` as the first line of its standard input. The
 * program may be two, joined by PIPE.
 */
export function startKeeper(folder: string, program: string[], input: string, env: Record<string, string | undefined>) {
  const keeper = Bun.spawn([process.execPath, KEEPER, folder, ...program], {
    cwd: ROOT,
    env,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    windowsHide: true,
  });
  // Left open: the keeper ends its program when this closes.
  keeper.stdin.write(`${input}\n`);
  keeper.stdin.flush();
  return keeper;
}

/** Has the keeper end its program and everything under it, and ends the keeper itself if it takes too long. */
export function endKeeper(keeper: Keeper): void {
  void Promise.resolve(keeper.stdin.end()).catch(() => {}); // it had already gone
  const overdue = setTimeout(() => keeper.kill("SIGKILL"), STOP_GRACE_MS);
  void keeper.exited.then(() => clearTimeout(overdue));
}

export async function eachLine(stream: ReadableStream<Uint8Array>, onLine: (line: string) => void): Promise<void> {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of stream) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
    rest = lines.pop()!;
    lines.forEach(onLine);
  }
  if (rest) onLine(rest);
}
