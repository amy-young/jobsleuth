// The relay Claude Code starts for a run: `bun permissionRelay.ts hook|prompt <port> <token>`. It knows no format: it
// connects to the run's listener in JobSleuth (permissionPrompt.ts), says which way it came in, and passes standard
// input and output through. If it can't reach JobSleuth, the hook refuses (exit 2) and the prompt tool fails (exit 1),
// so losing JobSleuth never lets anything through.

export {};

const [mode, port, token] = process.argv.slice(2);
const fail = (): never => process.exit(mode === "hook" ? 2 : 1);
if ((mode !== "hook" && mode !== "prompt") || !Number(port) || !token) fail();

const encoder = new TextEncoder();
let pending = new Uint8Array();
let socket: Awaited<ReturnType<typeof Bun.connect>> | null = null;
function flush() {
  if (!socket || !pending.length) return;
  pending = pending.subarray(Math.max(0, socket.write(pending)));
}
function send(bytes: Uint8Array) {
  const queued = new Uint8Array(pending.length + bytes.length);
  queued.set(pending);
  queued.set(bytes, pending.length);
  pending = queued;
  flush();
}

// The hook's input is one request, so it is read whole first. Its answer is one line: `{"stdout": ...}`.
const hookInput = mode === "hook" ? await Bun.stdin.text() : "";
let received = "";
const decoder = new TextDecoder();

try {
  socket = await Bun.connect({
    hostname: "127.0.0.1",
    port: Number(port),
    socket: {
      data(_socket, chunk) {
        if (mode === "prompt") return void process.stdout.write(chunk);
        received += decoder.decode(chunk, { stream: true });
        const newline = received.indexOf("\n");
        if (newline === -1) return;
        let stdout: unknown;
        try {
          stdout = (JSON.parse(received.slice(0, newline)) as { stdout: unknown }).stdout;
        } catch {
          fail();
        }
        if (typeof stdout !== "string") fail();
        if (stdout === "") process.exit(0);
        void Bun.write(Bun.stdout, stdout as string).then(() => process.exit(0), fail);
      },
      drain: flush,
      close: fail,
      error: fail,
      connectError: fail,
    },
  });
} catch {
  fail();
}

send(encoder.encode(`${mode} ${token}\n`));
if (mode === "hook") send(encoder.encode(`${JSON.stringify(hookInput)}\n`));
else {
  for await (const chunk of Bun.stdin.stream()) send(chunk);
  // Claude Code has closed the prompt tool's input: it is done with it.
  process.exit(0);
}
