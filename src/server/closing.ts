/**
 * The signals that mean JobSleuth is being closed on purpose: Ctrl+C, a request to end, and the terminal or console
 * window closing. On Windows, Bun delivers SIGINT for Ctrl+C and SIGHUP when the console closes; SIGTERM is harmless
 * to listen for there. The server, each keeper (runKeeper.ts) and `bun run dev` (scripts/dev.ts) all listen for these.
 */
export const CLOSING_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/**
 * Closing JobSleuth on purpose stops its run the way Stop does, so the run is saved as stopped; then the process ends.
 * A run waiting at a question has nothing running, so it stays waiting (Runs.close), for the next start to serve.
 * A crash or a kill never gets here, so that run shows as interrupted the next time JobSleuth starts. `close` must
 * stop the run before its first await (Runs.close does), so the run is stopping before the keeper's end is seen.
 * Gives a function that stops listening.
 */
export function closeOnSignals(close: () => Promise<void>, exit: (code: number) => void = process.exit): () => void {
  let closing: Promise<void> | null = null;
  const handler = () => {
    closing ??= close()
      .catch((err) => console.error("JobSleuth couldn't stop its run while closing:", err))
      .finally(() => exit(0));
  };
  for (const signal of CLOSING_SIGNALS) process.on(signal, handler);
  return () => CLOSING_SIGNALS.forEach((signal) => process.off(signal, handler));
}
