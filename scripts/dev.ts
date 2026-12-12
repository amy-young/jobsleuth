// `bun run dev`: the API server (restarting on changes) and the Vite dev server together,
// the same way on Windows, macOS and Linux.
import { CLOSING_SIGNALS } from "../src/server/closing";

/** How long the servers have to close before they are ended: Stop's 10 seconds, so the server can save its run. */
const GRACE_MS = 10_000;

const procs = [
  Bun.spawn(["bun", "--watch", "src/server/main.ts"], { stdout: "inherit", stderr: "inherit" }),
  Bun.spawn(["bun", "x", "vite"], { stdout: "inherit", stderr: "inherit" }),
];
let stopping = false;
function stopAll(signal: (typeof CLOSING_SIGNALS)[number]) {
  if (stopping) return;
  stopping = true;
  // Elsewhere the servers get the same signal, so they close as they would on their own. On Windows a console's
  // Ctrl+C or closing already reaches every process in it, and passing it on would end them outright.
  if (process.platform !== "win32") procs.forEach((p) => p.kill(signal));
  setTimeout(() => procs.forEach((p) => p.kill()), GRACE_MS).unref();
}
for (const signal of CLOSING_SIGNALS) process.on(signal, () => stopAll(signal));
await Promise.all(procs.map((p) => p.exited));
