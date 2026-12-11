import { claudeEnv } from "./claudeCommand";
import { adoptTree, endTree } from "./processTree";

// A run's keeper: `bun runKeeper.ts <folder> <program> <args...>`, one process per run, started by runs.ts. It starts
// Claude Code in the folder and ends with everything Claude started when its standard input closes. The server holds
// the other end, and the system closes it however the server goes (Stop, Ctrl+C, a crash, a kill, a reload), so
// closing JobSleuth and pressing Stop are the same event. The first line of that input is the command for Claude.

const [folder, ...command] = process.argv.slice(2);

function refuse(sentence: string): never {
  console.error(sentence);
  process.exit(1);
}

let ending = false;
async function end(code: number) {
  if (ending) return;
  ending = true;
  await endTree();
  process.exit(code);
}

try {
  adoptTree();
} catch {
  refuse("JobSleuth can't make sure that Stop would end everything on this computer, so it didn't start.");
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => void end(1));

let prompt: string | null = null;
let received = "";
const decoder = new TextDecoder();
try {
  for await (const chunk of Bun.stdin.stream()) {
    if (prompt !== null) continue;
    received += decoder.decode(chunk, { stream: true });
    const newline = received.indexOf("\n");
    if (newline === -1) continue;
    prompt = received.slice(0, newline);
    startClaude(prompt);
  }
} catch {
  // A broken pipe is the same news as a closed one: the server has gone.
}
void end(0);

function startClaude(prompt: string) {
  try {
    const claude = Bun.spawn(command, {
      cwd: folder,
      env: claudeEnv(process.env),
      stdin: new Blob([`${prompt}\n`]),
      stdout: "inherit",
      stderr: "inherit",
      windowsHide: true,
    });
    void claude.exited.then(end);
  } catch {
    refuse("Claude Code couldn't be started.");
  }
}
