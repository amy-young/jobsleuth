import type { Socket } from "bun";
import { join } from "node:path";
import type { ToolRequest } from "./runPolicy";

// How Claude Code asks JobSleuth about a tool call, the only file that knows its formats. Two ways in, both through
// permissionRelay.ts, which Claude Code starts and which connects back here over a local socket:
// - the hook: every tool call, before Claude Code's own rules. It can only refuse; anything else lets Claude Code
//   carry on as it would.
// - the permission prompt tool: a small MCP server, asked about whatever nothing has allowed or denied. Its reply format
//   was confirmed by a trial on Claude Code 2.1.337, but isn't in Anthropic's documentation.
// The rest of JobSleuth sees plain requests and answers.

const SERVER = "jobsleuth";
const TOOL = "permit";
/** The tool's name as Claude Code knows it. */
export const PROMPT_TOOL = `mcp__${SERVER}__${TOOL}`;

const RELAY = join(import.meta.dir, "permissionRelay.ts");
/**
 * How JobSleuth starts Bun in the job-search folder: with no .env and JobSleuth's own bunfig.toml, since Bun reads both
 * from where it starts, and that folder could otherwise hand a run an API key or have Bun run its code.
 */
export const BUN_IN_FOLDER = ["--no-env-file", `--config=${join(import.meta.dir, "../../bunfig.toml")}`];

/** Where a run's relay finds JobSleuth. The token lets a caller ask; answers only ever come from the page. */
export interface Relay {
  port: number;
  token: string;
}

export type Reply = { allow: true } | { allow: false; message: string };
/**
 * JobSleuth's answer to one request. Through the hook, `allow` only means "no objection"; through the prompt it
 * allows. `cancelled` fires when Claude Code gives up on the request.
 */
export type Judge = (request: ToolRequest, via: "hook" | "prompt", cancelled: AbortSignal) => Promise<Reply>;

/** The relay, started without a shell. */
function relayCommand(mode: "hook" | "prompt", relay: Relay) {
  return { command: process.execPath, args: [...BUN_IN_FOLDER, RELAY, mode, String(relay.port), relay.token] };
}

/** The arguments that give Claude Code the prompt tool, and no other MCP server. */
export function promptArgs(relay: Relay): string[] {
  const config = { mcpServers: { [SERVER]: { type: "stdio", ...relayCommand("prompt", relay) } } };
  return ["--mcp-config", JSON.stringify(config), "--permission-prompt-tool", PROMPT_TOOL];
}

/** The hook for a run's settings: every tool, and a hook that fails refuses. */
export function hookSettings(relay: Relay) {
  return { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", ...relayCommand("hook", relay), onFailure: "block" }] }] };
}

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : {});
const text = (value: unknown) => (typeof value === "string" ? value : "");

interface Connection {
  received: string;
  mode: "hook" | "prompt" | null;
  /** What is still to be written once the socket can take it. */
  pending: Uint8Array;
  /** The prompt's requests still waiting for an answer, by their JSON-RPC id. */
  waiting: Map<string, AbortController>;
}

const MAX_LINE = 1_000_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Listens for one run's relays on 127.0.0.1. Close it when the run ends. */
export function openPermissions(judge: Judge): { relay: Relay; close: () => void } {
  const token = crypto.randomUUID();
  /** Where Claude was working at each call, as the hook saw it: the prompt isn't told. */
  const cwdOf = new Map<string, string>();
  const sockets = new Set<Socket<Connection>>();

  const send = (socket: Socket<Connection>, line: string) => {
    const bytes = encoder.encode(`${line}\n`);
    const queued = new Uint8Array(socket.data.pending.length + bytes.length);
    queued.set(socket.data.pending);
    queued.set(bytes, socket.data.pending.length);
    socket.data.pending = queued;
    flush(socket);
  };
  const flush = (socket: Socket<Connection>) => {
    const written = socket.data.pending.length ? socket.write(socket.data.pending) : 0;
    socket.data.pending = socket.data.pending.subarray(Math.max(0, written));
  };

  async function onHook(socket: Socket<Connection>, line: string) {
    let message: Fields = {};
    try {
      message = fields(JSON.parse(text(JSON.parse(line))));
    } catch {
      // Refused below: no tool is named.
    }
    const request = {
      tool: text(message.tool_name),
      input: fields(message.tool_input),
      cwd: text(message.cwd),
      id: text(message.tool_use_id),
      session: text(message.session_id),
    };
    if (request.id && request.cwd) cwdOf.set(request.id, request.cwd);
    const reply: Reply = request.tool ? await judge(request, "hook", new AbortController().signal) : { allow: false, message: "JobSleuth couldn't read this request." };
    const stdout = reply.allow
      ? ""
      : JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reply.message } });
    // One whole line, so the relay can tell an answer, even an empty one, from a dropped connection.
    send(socket, JSON.stringify({ stdout }));
  }

  async function onPrompt(socket: Socket<Connection>, line: string) {
    let message: Fields;
    try {
      message = fields(JSON.parse(line));
    } catch {
      return send(socket, JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Not JSON" } }));
    }
    const { id, method } = message;
    const params = fields(message.params);
    const result = (value: unknown) => send(socket, JSON.stringify({ jsonrpc: "2.0", id, result: value }));
    switch (method) {
      case "initialize":
        return result({
          protocolVersion: text(params.protocolVersion) || "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: SERVER, version: "1" },
        });
      case "ping":
        return result({});
      case "tools/list":
        return result({
          tools: [
            {
              name: TOOL,
              description: "Asks JobSleuth whether Claude may use a tool.",
              inputSchema: {
                type: "object",
                properties: { tool_name: { type: "string" }, input: { type: "object" }, tool_use_id: { type: "string" } },
                required: ["tool_name", "input"],
              },
            },
          ],
        });
      case "notifications/cancelled":
        socket.data.waiting.get(JSON.stringify(params.requestId))?.abort();
        return;
      case "tools/call": {
        const args = fields(params.arguments);
        const key = JSON.stringify(id);
        const cancel = new AbortController();
        socket.data.waiting.set(key, cancel);
        const toolId = text(args.tool_use_id);
        const request = { tool: text(args.tool_name), input: fields(args.input), cwd: cwdOf.get(toolId) ?? "", id: toolId };
        const reply: Reply =
          params.name === TOOL && request.tool ? await judge(request, "prompt", cancel.signal) : { allow: false, message: "JobSleuth couldn't read this request." };
        socket.data.waiting.delete(key);
        if (cancel.signal.aborted) return;
        // Allowing hands back the input unchanged: JobSleuth never edits what Claude asked for.
        const answer = reply.allow ? { behavior: "allow", updatedInput: request.input } : { behavior: "deny", message: reply.message };
        return result({ content: [{ type: "text", text: JSON.stringify(answer) }] });
      }
    }
    if (id !== undefined && typeof method === "string" && !method.startsWith("notifications/")) {
      send(socket, JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown method" } }));
    }
  }

  function onLine(socket: Socket<Connection>, line: string) {
    const { data } = socket;
    if (data.mode === null) {
      const [mode, given] = line.split(" ");
      if ((mode !== "hook" && mode !== "prompt") || given !== token) return void socket.end();
      data.mode = mode;
    } else if (data.mode === "hook") void onHook(socket, line);
    else void onPrompt(socket, line);
  }

  const listener = Bun.listen<Connection>({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      open(socket) {
        socket.data = { received: "", mode: null, pending: new Uint8Array(), waiting: new Map() };
        sockets.add(socket);
      },
      data(socket, chunk) {
        const { data } = socket;
        data.received += decoder.decode(chunk, { stream: true });
        for (let newline = data.received.indexOf("\n"); newline !== -1; newline = data.received.indexOf("\n")) {
          const line = data.received.slice(0, newline).replace(/\r$/, "");
          data.received = data.received.slice(newline + 1);
          onLine(socket, line);
        }
        if (data.received.length > MAX_LINE) socket.end();
      },
      drain: flush,
      close(socket) {
        sockets.delete(socket);
        for (const cancel of socket.data.waiting.values()) cancel.abort();
      },
      error(socket) {
        socket.end();
      },
    },
  });

  return {
    relay: { port: listener.port, token },
    close() {
      listener.stop(true);
      for (const socket of sockets) socket.end();
    },
  };
}
