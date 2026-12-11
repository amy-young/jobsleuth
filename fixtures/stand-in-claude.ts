// The stand-in for Claude Code: it reads its command from standard input and answers in Claude Code's streaming JSON,
// without calling anything. CLAUDE_PATH points at it. Environment variables choose what it does:
//   STAND_IN_RUN       a file in fixtures/runs/ (normal, refused, failed, hostile), or hang, crash or leftover
//   STAND_IN_DELAY_MS  the pause before each line (800 by default)
//   STAND_IN_RECORD    a file to write how it was started to, as JSON
//   STAND_IN_PIDS      a file to write the ids of every process it started to, its own included, as JSON
import { spawn } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// No process here outlives this, so a failing test leaves nothing behind for good.
const MAX_LIFE_MS = 120_000;
const env = process.env;
const [role] = process.argv.slice(2);

const startSelf = (role: string, detached: boolean) =>
  spawn(process.execPath, ["--no-env-file", import.meta.path, role], { detached, stdio: ["ignore", "pipe", "ignore"], windowsHide: true });

if (role === "sleep") {
  await Bun.sleep(MAX_LIFE_MS);
} else if (role === "leave-orphan") {
  // Starts a process that has cut its ties, names it and exits, so nothing links that process back to the run.
  const orphan = spawn(process.execPath, ["--no-env-file", import.meta.path, "sleep"], { detached: true, stdio: "ignore", windowsHide: true });
  orphan.unref();
  console.log(orphan.pid);
  process.exit(0);
} else {
  await play();
}

async function play() {
  const stdin = await Bun.stdin.text();
  if (env.STAND_IN_RECORD) {
    // One line per start, so a test can also count them.
    appendFileSync(env.STAND_IN_RECORD, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), stdin, env }) + "\n");
  }

  const run = env.STAND_IN_RUN || "normal";
  if (run === "crash") {
    console.error("The stand-in crashed on purpose.");
    process.exit(1);
  }
  if (run === "hang" || run === "leftover") {
    const orphanPid = Number(await new Response(startSelf("leave-orphan", false).stdout as never).text());
    const pids = [process.pid, orphanPid];
    if (run === "hang") pids.push(startSelf("sleep", false).pid!);
    if (env.STAND_IN_PIDS) writeFileSync(env.STAND_IN_PIDS, JSON.stringify(pids));
    if (run === "hang") {
      console.log(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "Working on it for a long time" }] } }));
      await Bun.sleep(MAX_LIFE_MS);
    }
    console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Done.", permission_denials: [] }));
    process.exit(0);
  }
  for (const line of readFileSync(join(import.meta.dir, "runs", `${run}.jsonl`), "utf8").split(/\r?\n/)) {
    if (!line) continue;
    await Bun.sleep(Number(env.STAND_IN_DELAY_MS ?? 800));
    console.log(line);
  }
}
