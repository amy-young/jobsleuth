// `bun run dev`: the API server (restarting on changes) and the Vite dev server together,
// the same way on Windows, macOS and Linux.
import { CLOSING_SIGNALS } from "../src/server/closing";

const procs = [
  Bun.spawn(["bun", "--watch", "src/server/main.ts"], { stdout: "inherit", stderr: "inherit" }),
  Bun.spawn(["bun", "x", "vite"], { stdout: "inherit", stderr: "inherit" }),
];
// The servers get the same signal, so they close as they would on their own, the server saving its run as stopped.
// On Windows a console's Ctrl+C or closing already reaches every process in it, and kill() there would end them
// outright, so nothing is passed on.
if (process.platform !== "win32") {
  for (const signal of CLOSING_SIGNALS) process.on(signal, () => procs.forEach((p) => p.kill(signal)));
}
await Promise.all(procs.map((p) => p.exited));
