import { claudeEnv } from "./claudeCommand";
import { CLOSING_SIGNALS } from "./closing";
import { PIPE } from "./keeper";
import { adoptTree, endTree } from "./processTree";

// A keeper: `bun runKeeper.ts <folder> <program> <args...>`, one process for each program the server starts (Claude
// Code, then the exporter, for a run; the posting reader), started through keeper.ts. It starts the program in the
// folder and ends with everything the program started when its standard input closes. The server holds the other end,
// and the system closes it however the server goes (Stop, Ctrl+C, a crash, a kill, a reload), so closing JobSleuth and
// pressing Stop are the same event. The first line of that input is the program's own input: the command for Claude,
// or nothing for the exporter and the reader.
//
// The program may be two joined by PIPE (`<program> <args...> PIPE <program> <args...>`): both start in the folder,
// the first one's output is the second one's input, and the keeper ends once both have. That is how the posting reader
// runs AI Job Search's `cli detail ... | python tools/posting_guard.py ...` without a shell.

const [folder, ...argv] = process.argv.slice(2);
const programs = argv.reduce<string[][]>((split, word) => (word === PIPE ? [...split, []] : (split.at(-1)!.push(word), split)), [[]]);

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
  const started: Bun.Subprocess[] = [];
  try {
    for (const [i, command] of programs.entries()) {
      const before = started[i - 1];
      started.push(
        Bun.spawn(command, {
          cwd: folder,
          env: claudeEnv(process.env),
          stdin: before ? (before.stdout as ReadableStream<Uint8Array>) : new Blob([`${prompt}\n`]),
          stdout: i === programs.length - 1 ? "inherit" : "pipe",
          stderr: "inherit",
          windowsHide: true,
        }),
      );
    }
  } catch {
    // One before it may have started already: it ends with the keeper.
    console.error(`The program couldn't be started (${programs[started.length]![0]}).`);
    void end(1);
    return;
  }
  void Promise.all(started.map((program) => program.exited)).then((codes) => end(codes.at(-1)!));
}
