import { claudeEnv } from "./claudeCommand";
import { CLOSING_SIGNALS } from "./closing";
import { adoptTree, endTree } from "./processTree";

// A keeper: `bun runKeeper.ts <folder> <programs>`, one process for each thing JobSleuth starts (Claude Code, the
// exporter, or one posting check's pipe), started by runs.ts. `<programs>` is a JSON list of argument lists, each
// program's output piped into the next one's input, as a shell's `a | b` would be, but with no shell. It starts them in
// the folder and ends with everything they started when its own standard input closes. The server holds the other end,
// and the system closes it however the server goes (Stop, Ctrl+C, a crash, a kill, a reload), so closing JobSleuth and
// pressing Stop are the same event. The first line of that input is the first program's own input: the command for
// Claude, or nothing. Only the last program's output reaches the server; every program's errors do. The keeper ends
// once the last program has, with the code of the rightmost program that failed, as a shell's pipefail gives it.

const [folder, programs] = process.argv.slice(2);
const commands = JSON.parse(programs ?? "[]") as string[][];
/** How long the others in a pipe have to be seen to end once the last program has. */
const PIPE_GRACE_MS = 1_000;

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
for (const signal of CLOSING_SIGNALS) process.on(signal, () => void end(1));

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
    start(prompt);
  }
} catch {
  // A broken pipe is the same news as a closed one: the server has gone.
}
void end(0);

function start(prompt: string) {
  const started: ReturnType<typeof spawn>[] = [];
  for (const [i, command] of commands.entries()) {
    try {
      started.push(spawn(command, i === 0 ? new Blob([`${prompt}\n`]) : (started[i - 1]!.stdout as ReadableStream<Uint8Array>), i === commands.length - 1));
    } catch {
      // Anything earlier in the pipe has started already, so it ends with the keeper.
      console.error(`The program couldn't be started (${command[0]}).`);
      void end(1);
      return;
    }
  }
  void started.at(-1)!.exited.then(async (last) => {
    await Promise.race([Promise.all(started.map(({ exited }) => exited)), Bun.sleep(PIPE_GRACE_MS)]);
    const codes = [...started.slice(0, -1).map(({ exitCode }) => exitCode ?? 0), last];
    await end(codes.reverse().find((code) => code !== 0) ?? 0);
  });
}

/** Starts one program of the pipe in the folder, from its argument list; the last one's output is the keeper's own. */
function spawn(command: string[], input: Blob | ReadableStream<Uint8Array>, last: boolean) {
  return Bun.spawn(command, {
    cwd: folder,
    env: claudeEnv(process.env),
    stdin: input,
    stdout: last ? "inherit" : "pipe",
    stderr: "inherit",
    windowsHide: true,
  });
}
